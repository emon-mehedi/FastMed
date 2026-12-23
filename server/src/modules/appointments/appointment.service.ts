import { Types, type ClientSession } from "mongoose";
import { env } from "../../config/env";
import {
  AppointmentModel,
  type AppointmentDocument,
} from "../../models/appointment.model";
import { DoctorModel, type DoctorDocument } from "../../models/doctor.model";
import type { AppRole } from "../../types/auth";
import { HttpError } from "../../utils/httpError";
import {
  isDuplicateKeyError,
  isMongooseValidationError,
} from "../../utils/requestValidation";
import { getSafeErrorMetadata } from "../../utils/safeError";
import { runWithTransaction } from "../../utils/transaction";
import {
  requireActiveDoctorProfileByUserId,
} from "../doctors/doctor.service";
import { isAssignmentEffective, resolveActiveDoctorAssignment } from "../availability/doctorAssignment";
import {
  getLocalDateFromInstant,
  type GeneratedSlot,
} from "../availability/slotGeneration";
import { findSlotByStartAt, queryGeneratedSlots } from "../availability/slotQuery";
import {
  applyAppointmentTransition,
  expireExpiredHolds,
} from "./holdExpiry";
import {
  assertTransitionAllowed,
  resolveTransitionReason,
} from "./appointment.transitions";
import type {
  AppointmentListQuery,
  BookingInput,
  CancelInput,
  RescheduleInput,
  StatusChangeInput,
} from "./appointment.validation";

export interface AppointmentActor {
  id: string;
  role: AppRole;
}

export interface AppointmentResponse {
  id: string;
  slotKey: string;
  patientUserId: string;
  doctorId: string;
  clinicId: string;
  departmentId: string;
  startAt: string;
  endAt: string;
  slotDurationMinutes: number;
  timezone: string;
  status: string;
  reasonForVisit: string | null;
  consultationMode: string | null;
  fee: { minor: number; currency: string };
  paymentId: string | null;
  holdExpiresAt: string | null;
  statusHistory: Array<{
    from?: string;
    to: string;
    changedAt: string;
    changedByUserId?: string;
    reason?: string;
  }>;
  cancellation: {
    cancelledAt: string;
    cancelledByUserId: string;
    reason: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppointmentListResponse {
  appointments: AppointmentResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function toAppointmentResponse(doc: AppointmentDocument): AppointmentResponse {
  return {
    id: doc._id.toString(),
    slotKey: doc.slotKey,
    patientUserId: doc.patientUserId,
    doctorId: doc.doctorId.toString(),
    clinicId: doc.clinicId.toString(),
    departmentId: doc.departmentId.toString(),
    startAt: doc.startAt.toISOString(),
    endAt: doc.endAt.toISOString(),
    slotDurationMinutes: doc.slotDurationMinutes,
    timezone: doc.timezone,
    status: doc.status,
    reasonForVisit: doc.reasonForVisit ?? null,
    consultationMode: doc.consultationMode ?? null,
    fee: { minor: doc.fee.minor, currency: doc.fee.currency },
    paymentId: doc.paymentId ? doc.paymentId.toString() : null,
    holdExpiresAt: doc.holdExpiresAt ? doc.holdExpiresAt.toISOString() : null,
    statusHistory: (doc.statusHistory ?? []).map((entry) => ({
      ...(entry.from ? { from: entry.from } : {}),
      to: entry.to,
      changedAt: entry.changedAt.toISOString(),
      ...(entry.changedByUserId ? { changedByUserId: entry.changedByUserId } : {}),
      ...(entry.reason ? { reason: entry.reason } : {}),
    })),
    cancellation: doc.cancellation
      ? {
          cancelledAt: doc.cancellation.cancelledAt.toISOString(),
          cancelledByUserId: doc.cancellation.cancelledByUserId,
          reason: doc.cancellation.reason,
        }
      : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function handleAppointmentWriteError(error: unknown): never {
  if (isDuplicateKeyError(error)) {
    const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
    if (keyPattern && "slotKey" in keyPattern) {
      throw new HttpError(409, "This appointment slot is no longer available.");
    }
    throw new HttpError(409, "Appointment conflicts with an existing record.");
  }
  if (isMongooseValidationError(error)) {
    throw new HttpError(400, "Appointment data is invalid.");
  }
  console.error("Appointment write failed.", getSafeErrorMetadata(error));
  throw error;
}

async function loadAppointment(
  appointmentId: string,
  session?: ClientSession,
): Promise<AppointmentDocument> {
  const query = AppointmentModel.findById(appointmentId);
  if (session) query.session(session);
  const doc = (await query.exec()) as AppointmentDocument | null;
  if (!doc) {
    throw new HttpError(404, "Appointment not found.");
  }
  return doc;
}

function getDoctorAllowedClinicIds(doctor: DoctorDocument, now: Date): string[] {
  return doctor.clinicAssignments
    .filter((assignment) => assignment.isActive && isAssignmentEffective(assignment, now))
    .map((assignment) => assignment.clinicId.toString());
}

async function assertDoctorCanAccessAppointment(
  appointment: AppointmentDocument,
  actor: AppointmentActor,
  now: Date,
): Promise<void> {
  if (actor.role === "admin") return;

  if (actor.role === "patient") {
    if (appointment.patientUserId !== actor.id) {
      throw new HttpError(404, "Appointment not found.");
    }
    return;
  }

  const ownDoctor = await requireActiveDoctorProfileByUserId(actor.id);
  const clinicId = appointment.clinicId.toString();
  if (
    appointment.doctorId.toString() !== ownDoctor._id.toString() ||
    !getDoctorAllowedClinicIds(ownDoctor, now).includes(clinicId)
  ) {
    throw new HttpError(404, "Appointment not found.");
  }
}

async function assertActiveBookingTarget(
  doctorId: string,
  clinicId: string,
  departmentId: string,
  now: Date,
  session?: ClientSession,
): Promise<{ doctor: DoctorDocument; clinicTimezone: string }> {
  const query = DoctorModel.findById(doctorId);
  if (session) query.session(session);
  const doctor = (await query.exec()) as DoctorDocument | null;
  if (!doctor) {
    throw new HttpError(404, "Doctor not found.");
  }

  const { clinic } = await resolveActiveDoctorAssignment({
    doctor,
    clinicId,
    departmentId,
    now,
    requireActiveDoctor: true,
    requireCanonicalDoctorRole: true,
    session,
  });

  return { doctor, clinicTimezone: clinic.timezone };
}

async function resolveGeneratedSlot(
  input: {
    doctorId: string;
    clinicId: string;
    departmentId: string;
    startAt: Date;
    clinicTimezone: string;
  },
  now: Date,
  session?: ClientSession,
): Promise<GeneratedSlot> {
  const localDate = getLocalDateFromInstant(input.startAt, input.clinicTimezone);
  const { slots } = await queryGeneratedSlots({
    doctorId: input.doctorId,
    clinicId: input.clinicId,
    departmentId: input.departmentId,
    fromDate: localDate,
    toDate: localDate,
    now,
    session,
  });
  const slot = findSlotByStartAt(slots, input.startAt);
  if (!slot) {
    throw new HttpError(409, "The requested time slot is not available.");
  }
  return slot;
}

interface NewAppointmentFields {
  slot: GeneratedSlot;
  doctor: DoctorDocument;
  patientUserId: string;
  clinicId: string;
  departmentId: string;
  now: Date;
  actorUserId: string;
  reasonForVisit?: string;
  consultationMode?: "in_person" | "video";
}

function buildNewAppointment(fields: NewAppointmentFields): AppointmentDocument {
  const {
    slot,
    doctor,
    patientUserId,
    clinicId,
    departmentId,
    now,
    actorUserId,
    reasonForVisit,
    consultationMode,
  } = fields;

  return new AppointmentModel({
    slotKey: slot.slotKey,
    patientUserId,
    doctorId: doctor._id,
    clinicId: new Types.ObjectId(clinicId),
    departmentId: new Types.ObjectId(departmentId),
    startAt: slot.startAt,
    endAt: slot.endAt,
    slotDurationMinutes: slot.slotDurationMinutes,
    timezone: slot.timezone,
    status: "pending",
    ...(reasonForVisit ? { reasonForVisit } : {}),
    ...(consultationMode ? { consultationMode } : {}),
    // Fee is always derived from the trusted Doctor profile snapshot, never the client.
    fee: {
      minor: doctor.consultationFee.minor,
      currency: doctor.consultationFee.currency,
    },
    holdExpiresAt: new Date(now.getTime() + env.appointmentHoldMinutes * 60_000),
    statusHistory: [
      {
        to: "pending",
        changedAt: now,
        changedByUserId: actorUserId,
        reason: "booking_created",
      },
    ],
  });
}

export async function bookAppointment(
  input: BookingInput,
  actor: AppointmentActor,
): Promise<{ appointment: AppointmentResponse }> {
  const now = new Date();
  return runWithTransaction(async (session) => {
    const { doctor, clinicTimezone } = await assertActiveBookingTarget(
      input.doctorId,
      input.clinicId,
      input.departmentId,
      now,
      session,
    );
    const slot = await resolveGeneratedSlot(
      {
        doctorId: input.doctorId,
        clinicId: input.clinicId,
        departmentId: input.departmentId,
        startAt: input.startAt,
        clinicTimezone,
      },
      now,
      session,
    );

    // Regenerated slots treat elapsed holds as free; cancel any expired hold
    // occupying this exact slot before inserting the replacement document.
    await expireExpiredHolds({
      doctorId: input.doctorId,
      slotKey: slot.slotKey,
      now,
      session,
    });

    const created = buildNewAppointment({
      slot,
      doctor,
      patientUserId: actor.id,
      clinicId: input.clinicId,
      departmentId: input.departmentId,
      now,
      actorUserId: actor.id,
      reasonForVisit: input.reasonForVisit,
      consultationMode: input.consultationMode,
    });

    try {
      await created.save(session ? { session } : {});
    } catch (error) {
      handleAppointmentWriteError(error);
    }

    return { appointment: toAppointmentResponse(created) };
  });
}

export async function listAppointments(
  actor: AppointmentActor,
  query: AppointmentListQuery,
): Promise<AppointmentListResponse> {
  const now = new Date();
  const filter: Record<string, unknown> = {};

  if (actor.role === "patient") {
    if (query.patientUserId && query.patientUserId !== actor.id) {
      throw new HttpError(403, "You do not have permission to view other patients' appointments.");
    }
    filter.patientUserId = actor.id;
  } else if (actor.role === "doctor") {
    const ownDoctor = await requireActiveDoctorProfileByUserId(actor.id);
    if (query.doctorId && query.doctorId !== ownDoctor._id.toString()) {
      throw new HttpError(403, "You do not have permission to view other doctors' appointments.");
    }
    const allowedClinicIds = getDoctorAllowedClinicIds(ownDoctor, now);
    if (query.clinicId && !allowedClinicIds.includes(query.clinicId)) {
      throw new HttpError(403, "You do not have permission to view appointments at this clinic.");
    }
    filter.doctorId = ownDoctor._id;
    filter.clinicId = query.clinicId
      ? new Types.ObjectId(query.clinicId)
      : { $in: allowedClinicIds.map((id) => new Types.ObjectId(id)) };
    if (query.patientUserId) filter.patientUserId = query.patientUserId;
  } else {
    if (query.clinicId) filter.clinicId = new Types.ObjectId(query.clinicId);
    if (query.doctorId) filter.doctorId = new Types.ObjectId(query.doctorId);
    if (query.patientUserId) filter.patientUserId = query.patientUserId;
  }

  if (query.status) filter.status = query.status;
  if (query.from || query.to) {
    filter.startAt = {
      ...(query.from ? { $gte: query.from } : {}),
      ...(query.to ? { $lte: query.to } : {}),
    };
  }

  const [total, docs] = await Promise.all([
    AppointmentModel.countDocuments(filter).exec(),
    AppointmentModel.find(filter)
      .sort({ startAt: -1, _id: -1 })
      .skip(query.pagination.skip)
      .limit(query.pagination.limit)
      .exec(),
  ]);

  return {
    appointments: docs.map(toAppointmentResponse),
    pagination: {
      page: query.pagination.page,
      limit: query.pagination.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pagination.limit)),
    },
  };
}

export async function getAppointmentById(
  actor: AppointmentActor,
  appointmentId: string,
): Promise<{ appointment: AppointmentResponse }> {
  const doc = await loadAppointment(appointmentId);
  await assertDoctorCanAccessAppointment(doc, actor, new Date());
  return { appointment: toAppointmentResponse(doc) };
}

export async function cancelAppointment(
  actor: AppointmentActor,
  appointmentId: string,
  input: CancelInput,
): Promise<{ appointment: AppointmentResponse }> {
  return runWithTransaction(async (session) => {
    const doc = await loadAppointment(appointmentId, session);
    await assertDoctorCanAccessAppointment(doc, actor, new Date());
    assertTransitionAllowed(doc.status, "cancelled", actor.role);

    applyAppointmentTransition(doc, {
      to: "cancelled",
      actorUserId: actor.id,
      reason: resolveTransitionReason("cancelled", input.reason, actor.role),
      changedAt: new Date(),
    });
    await doc.save(session ? { session } : {});
    return { appointment: toAppointmentResponse(doc) };
  });
}

export async function changeAppointmentStatus(
  actor: AppointmentActor,
  appointmentId: string,
  input: StatusChangeInput,
): Promise<{ appointment: AppointmentResponse }> {
  return runWithTransaction(async (session) => {
    const doc = await loadAppointment(appointmentId, session);
    await assertDoctorCanAccessAppointment(doc, actor, new Date());
    assertTransitionAllowed(doc.status, input.status, actor.role);

    applyAppointmentTransition(doc, {
      to: input.status,
      actorUserId: actor.id,
      reason: resolveTransitionReason(input.status, input.reason, actor.role),
      changedAt: new Date(),
    });
    await doc.save(session ? { session } : {});
    return { appointment: toAppointmentResponse(doc) };
  });
}

export async function rescheduleAppointment(
  actor: AppointmentActor,
  appointmentId: string,
  input: RescheduleInput,
): Promise<{
  appointment: AppointmentResponse;
  rescheduledFromAppointmentId: string;
}> {
  const now = new Date();
  return runWithTransaction(async (session) => {
    const existing = await loadAppointment(appointmentId, session);
    await assertDoctorCanAccessAppointment(existing, actor, now);

    if (existing.status !== "pending" && existing.status !== "confirmed") {
      throw new HttpError(
        409,
        `Cannot reschedule an appointment in '${existing.status}' status.`,
      );
    }

    const clinicId = existing.clinicId.toString();
    const departmentId = existing.departmentId.toString();
    const { doctor, clinicTimezone } = await assertActiveBookingTarget(
      existing.doctorId.toString(),
      clinicId,
      departmentId,
      now,
      session,
    );
    const slot = await resolveGeneratedSlot(
      {
        doctorId: existing.doctorId.toString(),
        clinicId,
        departmentId,
        startAt: input.startAt,
        clinicTimezone,
      },
      now,
      session,
    );

    // Cancel the original booking and create the replacement in the same
    // transaction: if the new slot conflicts, the entire operation rolls back.
    applyAppointmentTransition(existing, {
      to: "cancelled",
      actorUserId: actor.id,
      reason: input.reason ?? `rescheduled_by_${actor.role}`,
      changedAt: now,
    });
    await existing.save(session ? { session } : {});

    await expireExpiredHolds({
      doctorId: existing.doctorId.toString(),
      slotKey: slot.slotKey,
      now,
      session,
    });

    const created = buildNewAppointment({
      slot,
      doctor,
      patientUserId: existing.patientUserId,
      clinicId,
      departmentId,
      now,
      actorUserId: actor.id,
      reasonForVisit: input.reasonForVisit ?? existing.reasonForVisit,
      consultationMode: input.consultationMode ?? existing.consultationMode,
    });

    try {
      await created.save(session ? { session } : {});
    } catch (error) {
      handleAppointmentWriteError(error);
    }

    return {
      appointment: toAppointmentResponse(created),
      rescheduledFromAppointmentId: appointmentId,
    };
  });
}
