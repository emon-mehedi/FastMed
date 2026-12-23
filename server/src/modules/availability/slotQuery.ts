import type { ClientSession } from "mongoose";
import {
  AppointmentModel,
  SLOT_OCCUPYING_APPOINTMENT_STATUSES,
} from "../../models/appointment.model";
import { DoctorAvailabilityModel } from "../../models/doctorAvailability.model";
import { DoctorModel } from "../../models/doctor.model";
import type { ClinicDocument } from "../../models/clinic.model";
import type { DoctorDocument } from "../../models/doctor.model";
import { HttpError } from "../../utils/httpError";
import type { DoctorAvailability } from "../../models/doctorAvailability.model";
import type { GeneratedSlot, SlotRuleInput } from "./slotGeneration";
import { generateCandidateSlots } from "./slotGeneration";
import { resolveActiveDoctorAssignment } from "./doctorAssignment";

export interface SlotQueryInput {
  doctorId: string;
  clinicId: string;
  departmentId?: string;
  fromDate: string;
  toDate: string;
  now?: Date;
  session?: ClientSession;
  requireActiveDoctor?: boolean;
  requireCanonicalDoctorRole?: boolean;
}

export interface SlotQueryResult {
  doctorId: string;
  clinicId: string;
  slots: GeneratedSlot[];
}

interface AppointmentOccupancy {
  slotKey: string;
  status: string;
  holdExpiresAt?: Date | null;
}

function isSlotOccupyingStatus(status: string): boolean {
  return (SLOT_OCCUPYING_APPOINTMENT_STATUSES as readonly string[]).includes(status);
}

function toSlotRuleInput(rule: DoctorAvailability): SlotRuleInput {
  if (rule.ruleType === "recurring") {
    return {
      ruleType: "recurring",
      isActive: rule.isActive,
      dayOfWeek: rule.dayOfWeek as number,
      startTime: rule.startTime as string,
      endTime: rule.endTime as string,
      slotDurationMinutes: rule.slotDurationMinutes as number,
      ...(rule.validFrom ? { validFrom: rule.validFrom } : {}),
      ...(rule.validUntil ? { validUntil: rule.validUntil } : {}),
    };
  }

  return {
    ruleType: "exception",
    isActive: rule.isActive,
    date: rule.date as string,
    ...(rule.exceptionType ? { exceptionType: rule.exceptionType } : {}),
    ...(rule.startTime ? { startTime: rule.startTime } : {}),
    ...(rule.endTime ? { endTime: rule.endTime } : {}),
    ...(rule.slotDurationMinutes ? { slotDurationMinutes: rule.slotDurationMinutes } : {}),
  };
}

async function loadAuthorizedDoctor(
  input: SlotQueryInput,
  now: Date,
): Promise<{ doctor: DoctorDocument; clinic: ClinicDocument }> {
  const query = DoctorModel.findById(input.doctorId);
  if (input.session) query.session(input.session);
  const doctor = (await query.exec()) as DoctorDocument | null;
  if (!doctor) {
    throw new HttpError(404, "Doctor not found.");
  }

  const { clinic } = await resolveActiveDoctorAssignment({
    doctor,
    clinicId: input.clinicId,
    departmentId: input.departmentId,
    now,
    requireActiveDoctor: input.requireActiveDoctor,
    requireCanonicalDoctorRole: input.requireCanonicalDoctorRole,
    session: input.session,
  });

  return { doctor, clinic };
}

/**
 * Regenerates the bookable slots for a doctor at a clinic over a local date
 * window, then removes slots occupied by slot-occupying appointments. The
 * doctor, clinic, department, and effective clinic assignment are validated
 * server-side. Pending appointments whose hold has already expired are treated
 * as not occupying the slot (the hold-expiry job cancels them, freeing the slot).
 */
export async function queryGeneratedSlots(
  input: SlotQueryInput,
): Promise<SlotQueryResult> {
  if (!input.doctorId || !input.clinicId || !input.fromDate || !input.toDate) {
    throw new HttpError(400, "doctorId, clinicId, from, and to are required.");
  }

  const now = input.now ?? new Date();
  const { clinic } = await loadAuthorizedDoctor(input, now);

  const rulesQuery = DoctorAvailabilityModel.find({
    doctorId: input.doctorId,
    clinicId: input.clinicId,
  });
  if (input.session) rulesQuery.session(input.session);
  const rules = await rulesQuery.exec();

  const holidays = (clinic.holidays ?? [])
    .filter((holiday) => holiday.isActive)
    .map((holiday) => ({ date: holiday.date, isActive: holiday.isActive }));

  const candidateSlots = generateCandidateSlots({
    doctorId: input.doctorId,
    timezone: clinic.timezone,
    fromDate: input.fromDate,
    toDate: input.toDate,
    now,
    holidays,
    rules: rules.map(toSlotRuleInput),
  });

  const nowMs = now.getTime();
  const occupiedSlotKeys = new Set<string>();
  if (candidateSlots.length > 0) {
    const slotKeys = candidateSlots.map((slot) => slot.slotKey);
    const appointmentsQuery = AppointmentModel.find({
      slotKey: { $in: slotKeys },
    }).select({ slotKey: 1, status: 1, holdExpiresAt: 1 });
    if (input.session) appointmentsQuery.session(input.session);
    const appointments = (await appointmentsQuery.exec()) as unknown as AppointmentOccupancy[];

    for (const appointment of appointments) {
      if (!isSlotOccupyingStatus(appointment.status)) continue;
      if (
        appointment.status === "pending" &&
        appointment.holdExpiresAt &&
        appointment.holdExpiresAt.getTime() <= nowMs
      ) {
        // Expired hold: the slot is free again.
        continue;
      }
      occupiedSlotKeys.add(appointment.slotKey);
    }
  }

  const slots = candidateSlots.filter((slot) => !occupiedSlotKeys.has(slot.slotKey));
  return { doctorId: input.doctorId, clinicId: input.clinicId, slots };
}

/**
 * Finds the generated slot whose UTC start instant equals the given instant.
 */
export function findSlotByStartAt(
  slots: GeneratedSlot[],
  startAt: Date,
): GeneratedSlot | undefined {
  return slots.find((slot) => slot.startAt.getTime() === startAt.getTime());
}
