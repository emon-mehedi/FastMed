import { Types } from "mongoose";
import type { AppRole } from "../../types/auth";
import { DoctorAvailabilityModel } from "../../models/doctorAvailability.model";
import type { DoctorAvailabilityDocument } from "../../models/doctorAvailability.model";
import { DoctorModel, type DoctorDocument } from "../../models/doctor.model";
import { HttpError } from "../../utils/httpError";
import {
  isDuplicateKeyError,
  isMongooseValidationError,
  type PaginationQuery,
} from "../../utils/requestValidation";
import {
  getCanonicalAuthUserRole,
  requireActiveDoctorProfileByUserId,
} from "../doctors/doctor.service";
import type {
  AvailabilityCreateInput,
  AvailabilityPatchInput,
  SlotQueryInput as ParsedSlotQueryInput,
} from "./availability.validation";
import { assertMergedAvailabilityRule } from "./availability.validation";
import { resolveActiveDoctorAssignment } from "./doctorAssignment";
import { queryGeneratedSlots, type SlotQueryResult } from "./slotQuery";
import type { SlotRuleInput } from "./slotGeneration";

export interface AvailabilityActor {
  id: string;
  role: AppRole;
}

export interface AvailabilityRuleResponse {
  id: string;
  doctorId: string;
  clinicId: string;
  timezone: string;
  ruleType: "recurring" | "exception";
  isActive: boolean;
  dayOfWeek: number | null;
  startTime: string | null;
  endTime: string | null;
  slotDurationMinutes: number | null;
  validFrom: string | null;
  validUntil: string | null;
  date: string | null;
  exceptionType: "leave" | "blocked_slots" | "additional_slots" | null;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AvailabilityListResponse {
  rules: AvailabilityRuleResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

type MergedRule = SlotRuleInput & {
  date?: string;
  reason?: string;
};

function toRuleResponse(rule: DoctorAvailabilityDocument): AvailabilityRuleResponse {
  return {
    id: rule._id.toString(),
    doctorId: rule.doctorId.toString(),
    clinicId: rule.clinicId.toString(),
    timezone: rule.timezone,
    ruleType: rule.ruleType,
    isActive: rule.isActive,
    dayOfWeek: rule.dayOfWeek ?? null,
    startTime: rule.startTime ?? null,
    endTime: rule.endTime ?? null,
    slotDurationMinutes: rule.slotDurationMinutes ?? null,
    validFrom: rule.validFrom ? rule.validFrom.toISOString() : null,
    validUntil: rule.validUntil ? rule.validUntil.toISOString() : null,
    date: rule.date ?? null,
    exceptionType: rule.exceptionType ?? null,
    reason: rule.reason ?? null,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

function toMergedRule(rule: DoctorAvailabilityDocument): MergedRule {
  return {
    ruleType: rule.ruleType,
    isActive: rule.isActive,
    ...(rule.dayOfWeek !== undefined ? { dayOfWeek: rule.dayOfWeek } : {}),
    ...(rule.startTime !== undefined ? { startTime: rule.startTime } : {}),
    ...(rule.endTime !== undefined ? { endTime: rule.endTime } : {}),
    ...(rule.slotDurationMinutes !== undefined
      ? { slotDurationMinutes: rule.slotDurationMinutes }
      : {}),
    ...(rule.validFrom ? { validFrom: rule.validFrom } : {}),
    ...(rule.validUntil ? { validUntil: rule.validUntil } : {}),
    ...(rule.date !== undefined ? { date: rule.date } : {}),
    ...(rule.exceptionType !== undefined ? { exceptionType: rule.exceptionType } : {}),
    ...(rule.reason !== undefined ? { reason: rule.reason } : {}),
  };
}

function localTimeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

async function assertRecurringRulesDoNotOverlap(
  merged: MergedRule,
  doctorId: string,
  clinicId: string,
  excludeRuleId?: string,
): Promise<void> {
  if (
    merged.ruleType !== "recurring" ||
    !merged.isActive ||
    merged.dayOfWeek === undefined ||
    !merged.startTime ||
    !merged.endTime
  ) {
    return;
  }

  const candidateStart = localTimeToMinutes(merged.startTime);
  const candidateEnd = localTimeToMinutes(merged.endTime);
  const existing = await DoctorAvailabilityModel.find({
    doctorId: new Types.ObjectId(doctorId),
    clinicId: new Types.ObjectId(clinicId),
    ruleType: "recurring",
    isActive: true,
    dayOfWeek: merged.dayOfWeek,
    ...(excludeRuleId ? { _id: { $ne: new Types.ObjectId(excludeRuleId) } } : {}),
  })
    .select({ startTime: 1, endTime: 1 })
    .lean();

  for (const rule of existing) {
    if (!rule.startTime || !rule.endTime) continue;
    const start = localTimeToMinutes(rule.startTime);
    const end = localTimeToMinutes(rule.endTime);
    if (candidateStart < end && candidateEnd > start) {
      throw new HttpError(
        409,
        "Active recurring availability windows overlap on the same day of week.",
      );
    }
  }
}

function handleRuleWriteError(error: unknown): never {
  if (isDuplicateKeyError(error)) {
    throw new HttpError(409, "Availability rule conflicts with an existing active rule.");
  }
  if (isMongooseValidationError(error)) {
    throw new HttpError(400, "Availability rule data is invalid.");
  }
  throw error;
}

async function resolveTargetDoctor(
  actor: AvailabilityActor,
  requestedDoctorId?: string,
): Promise<DoctorDocument> {
  if (actor.role === "doctor") {
    const ownDoctor = await requireActiveDoctorProfileByUserId(actor.id);
    if (requestedDoctorId && requestedDoctorId !== ownDoctor._id.toString()) {
      throw new HttpError(403, "You do not have permission to manage this doctor's availability.");
    }
    return ownDoctor;
  }

  const doctorId = requestedDoctorId ?? actor.id;
  if (!Types.ObjectId.isValid(doctorId)) {
    throw new HttpError(400, "doctorId must be a valid identifier.");
  }
  const doctor = (await DoctorModel.findById(doctorId).exec()) as DoctorDocument | null;
  if (!doctor) {
    throw new HttpError(404, "Doctor not found.");
  }
  const role = await getCanonicalAuthUserRole(doctor.userId);
  if (role !== "doctor") {
    throw new HttpError(409, "Doctor role is no longer active.");
  }
  return doctor;
}

async function assertRuleOwnership(
  actor: AvailabilityActor,
  rule: DoctorAvailabilityDocument,
): Promise<void> {
  if (actor.role !== "doctor") return;

  const ownDoctor = await requireActiveDoctorProfileByUserId(actor.id);
  if (rule.doctorId.toString() !== ownDoctor._id.toString()) {
    throw new HttpError(404, "Availability rule not found.");
  }
}

function buildRuleUpdate(
  existing: DoctorAvailabilityDocument,
  patch: AvailabilityPatchInput,
  clinicTimezone: string,
): { set: Record<string, unknown>; unset: Record<string, unknown>; merged: MergedRule } {
  const base = toMergedRule(existing);
  const merged: MergedRule = {
    ...base,
    ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    ...(patch.ruleType !== undefined ? { ruleType: patch.ruleType } : {}),
    ...(patch.exceptionType !== undefined ? { exceptionType: patch.exceptionType } : {}),
    ...(patch.dayOfWeek !== undefined ? { dayOfWeek: patch.dayOfWeek } : {}),
    ...(patch.startTime !== undefined ? { startTime: patch.startTime } : {}),
    ...(patch.endTime !== undefined ? { endTime: patch.endTime } : {}),
    ...(patch.slotDurationMinutes !== undefined
      ? { slotDurationMinutes: patch.slotDurationMinutes }
      : {}),
    ...(patch.validFrom !== undefined
      ? patch.validFrom === null
        ? { validFrom: undefined }
        : { validFrom: patch.validFrom }
      : {}),
    ...(patch.validUntil !== undefined
      ? patch.validUntil === null
        ? { validUntil: undefined }
        : { validUntil: patch.validUntil }
      : {}),
    ...(patch.date !== undefined ? { date: patch.date } : {}),
    ...(patch.reason !== undefined
      ? patch.reason === null
        ? { reason: undefined }
        : { reason: patch.reason }
      : {}),
  };

  assertMergedAvailabilityRule(merged);

  const set: Record<string, unknown> = { timezone: clinicTimezone };
  const unset: Record<string, Record<string, never>> = {};

  const allRuleFields = [
    "dayOfWeek",
    "startTime",
    "endTime",
    "slotDurationMinutes",
    "validFrom",
    "validUntil",
    "date",
    "exceptionType",
    "reason",
  ] as const;

  let allowedFields: readonly string[];
  if (merged.ruleType === "recurring") {
    allowedFields = [
      "dayOfWeek",
      "startTime",
      "endTime",
      "slotDurationMinutes",
      "validFrom",
      "validUntil",
    ];
  } else if (merged.exceptionType === "leave") {
    allowedFields = ["date", "exceptionType", "reason"];
  } else if (merged.exceptionType === "blocked_slots") {
    allowedFields = ["date", "exceptionType", "startTime", "endTime", "reason"];
  } else {
    allowedFields = [
      "date",
      "exceptionType",
      "startTime",
      "endTime",
      "slotDurationMinutes",
      "reason",
    ];
  }

  for (const field of allRuleFields) {
    const value = (merged as unknown as Record<string, unknown>)[field];
    if (!allowedFields.includes(field) || value === undefined) {
      unset[field] = {};
    } else {
      set[field] = value;
    }
  }

  if (patch.clinicId !== undefined) {
    set.clinicId = new Types.ObjectId(patch.clinicId);
  }
  if (patch.isActive !== undefined) {
    set.isActive = patch.isActive;
  }
  set.ruleType = merged.ruleType;

  return { set, unset, merged };
}

export async function listAvailabilityRules(
  actor: AvailabilityActor,
  options: {
    doctorId?: string;
    clinicId?: string;
    includeInactive?: boolean;
    pagination: PaginationQuery;
  },
): Promise<AvailabilityListResponse> {
  let doctorId = options.doctorId;
  if (actor.role === "doctor") {
    const ownDoctor = await requireActiveDoctorProfileByUserId(actor.id);
    if (doctorId && doctorId !== ownDoctor._id.toString()) {
      throw new HttpError(403, "You do not have permission to view this doctor's availability.");
    }
    doctorId = ownDoctor._id.toString();
  } else if (doctorId && !Types.ObjectId.isValid(doctorId)) {
    throw new HttpError(400, "doctorId must be a valid identifier.");
  }

  const filter: Record<string, unknown> = {
    ...(doctorId ? { doctorId: new Types.ObjectId(doctorId) } : {}),
    ...(options.clinicId ? { clinicId: new Types.ObjectId(options.clinicId) } : {}),
    ...(options.includeInactive ? {} : { isActive: true }),
  };

  const [total, docs] = await Promise.all([
    DoctorAvailabilityModel.countDocuments(filter).exec(),
    DoctorAvailabilityModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(options.pagination.skip)
      .limit(options.pagination.limit)
      .exec(),
  ]);

  return {
    rules: docs.map(toRuleResponse),
    pagination: {
      page: options.pagination.page,
      limit: options.pagination.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / options.pagination.limit)),
    },
  };
}

export async function getAvailabilityRule(
  actor: AvailabilityActor,
  ruleId: string,
): Promise<{ rule: AvailabilityRuleResponse }> {
  const rule = (await DoctorAvailabilityModel.findById(ruleId).exec()) as DoctorAvailabilityDocument | null;
  if (!rule) {
    throw new HttpError(404, "Availability rule not found.");
  }
  await assertRuleOwnership(actor, rule);
  return { rule: toRuleResponse(rule) };
}

export async function createAvailabilityRule(
  actor: AvailabilityActor,
  input: AvailabilityCreateInput,
  targetDoctorId?: string,
): Promise<{ rule: AvailabilityRuleResponse }> {
  const doctor = await resolveTargetDoctor(actor, targetDoctorId);
  const { clinic } = await resolveActiveDoctorAssignment({
    doctor,
    clinicId: input.clinicId,
    now: new Date(),
    requireActiveDoctor: actor.role === "doctor",
    requireCanonicalDoctorRole: true,
  });

  const merged: MergedRule = {
    ruleType: input.ruleType,
    isActive: true,
    ...(input.dayOfWeek !== undefined ? { dayOfWeek: input.dayOfWeek } : {}),
    ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
    ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
    ...(input.slotDurationMinutes !== undefined
      ? { slotDurationMinutes: input.slotDurationMinutes }
      : {}),
    ...(input.validFrom ? { validFrom: input.validFrom } : {}),
    ...(input.validUntil ? { validUntil: input.validUntil } : {}),
    ...(input.date !== undefined ? { date: input.date } : {}),
    ...(input.exceptionType !== undefined ? { exceptionType: input.exceptionType } : {}),
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
  };
  assertMergedAvailabilityRule(merged);
  await assertRecurringRulesDoNotOverlap(merged, doctor._id.toString(), input.clinicId);

  try {
    const created = await DoctorAvailabilityModel.create({
      ...input,
      doctorId: doctor._id,
      clinicId: new Types.ObjectId(input.clinicId),
      timezone: clinic.timezone,
      isActive: true,
    });
    return { rule: toRuleResponse(created) };
  } catch (error) {
    handleRuleWriteError(error);
  }
}

export async function patchAvailabilityRule(
  actor: AvailabilityActor,
  ruleId: string,
  patch: AvailabilityPatchInput,
): Promise<{ rule: AvailabilityRuleResponse }> {
  const rule = (await DoctorAvailabilityModel.findById(ruleId).exec()) as DoctorAvailabilityDocument | null;
  if (!rule) {
    throw new HttpError(404, "Availability rule not found.");
  }
  await assertRuleOwnership(actor, rule);

  const doctor = await resolveTargetDoctor(actor, rule.doctorId.toString());
  const clinicId = patch.clinicId ?? rule.clinicId.toString();
  const { clinic } = await resolveActiveDoctorAssignment({
    doctor,
    clinicId,
    now: new Date(),
    requireActiveDoctor: actor.role === "doctor",
    requireCanonicalDoctorRole: true,
  });

  const { set, unset, merged } = buildRuleUpdate(rule, patch, clinic.timezone);
  await assertRecurringRulesDoNotOverlap(
    merged,
    doctor._id.toString(),
    clinicId,
    rule._id.toString(),
  );

  try {
    const updated = await DoctorAvailabilityModel.findByIdAndUpdate(
      ruleId,
      { $set: set, ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
      { returnDocument: "after", runValidators: true, context: "query" },
    ).exec();
    if (!updated) {
      throw new HttpError(404, "Availability rule not found.");
    }
    return { rule: toRuleResponse(updated as DoctorAvailabilityDocument) };
  } catch (error) {
    handleRuleWriteError(error);
  }
}

export async function deleteAvailabilityRule(
  actor: AvailabilityActor,
  ruleId: string,
): Promise<void> {
  const rule = (await DoctorAvailabilityModel.findById(ruleId).exec()) as DoctorAvailabilityDocument | null;
  if (!rule) {
    throw new HttpError(404, "Availability rule not found.");
  }
  await assertRuleOwnership(actor, rule);
  await DoctorAvailabilityModel.deleteOne({ _id: rule._id }).exec();
}

export async function getAvailableSlots(
  input: ParsedSlotQueryInput,
): Promise<SlotQueryResult> {
  return queryGeneratedSlots(input);
}
