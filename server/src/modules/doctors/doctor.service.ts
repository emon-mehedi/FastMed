import { Types } from "mongoose";
import { getAuth } from "../../config/auth";
import { ClinicModel } from "../../models/clinic.model";
import { DepartmentModel } from "../../models/department.model";
import { DoctorModel, type DoctorDocument } from "../../models/doctor.model";
import type { AppRole } from "../../types/auth";
import { HttpError } from "../../utils/httpError";
import { getSafeErrorMetadata } from "../../utils/safeError";
import {
  isDuplicateKeyError,
  isMongooseValidationError,
  type PaginationQuery,
} from "../../utils/requestValidation";
import type {
  ClinicAssignmentInput,
  DoctorCreateInput,
  DoctorPatchInput,
  MoneyInput,
  QualificationInput,
} from "./doctor.validation";

export interface DoctorResponse {
  id: string;
  userId: string;
  licenseNumber: string;
  licenseCountry: string;
  clinicAssignments: Array<{
    clinicId: string;
    departmentIds: string[];
    primary: boolean;
    isActive: boolean;
    effectiveFrom: string | null;
    effectiveTo: string | null;
  }>;
  qualifications: QualificationInput[];
  bio: string | null;
  yearsOfExperience: number | null;
  consultationFee: MoneyInput;
  slotDurationMinutes: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DoctorListResponse {
  doctors: DoctorResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

type AuthUserRecord = { id: string; role?: unknown };

function logDoctorEvent(
  level: "info" | "error",
  event: string,
  meta: Record<string, unknown>,
): void {
  const payload = { event, ...meta };
  if (level === "error") {
    console.error("Doctor module event.", payload);
  } else {
    console.info("Doctor module event.", payload);
  }
}

function toDoctorResponse(doctor: DoctorDocument): DoctorResponse {
  return {
    id: doctor._id.toString(),
    userId: doctor.userId,
    licenseNumber: doctor.licenseNumber,
    licenseCountry: doctor.licenseCountry,
    clinicAssignments: doctor.clinicAssignments.map((assignment) => ({
      clinicId: assignment.clinicId.toString(),
      departmentIds: assignment.departmentIds.map((id) => id.toString()),
      primary: assignment.primary,
      isActive: assignment.isActive,
      effectiveFrom: assignment.effectiveFrom ? assignment.effectiveFrom.toISOString() : null,
      effectiveTo: assignment.effectiveTo ? assignment.effectiveTo.toISOString() : null,
    })),
    qualifications: (doctor.qualifications ?? []).map((qualification) => ({
      degree: qualification.degree,
      institution: qualification.institution,
      year: qualification.year,
      ...(qualification.documentUrl ? { documentUrl: qualification.documentUrl } : {}),
    })),
    bio: doctor.bio ?? null,
    yearsOfExperience: doctor.yearsOfExperience ?? null,
    consultationFee: {
      minor: doctor.consultationFee.minor,
      currency: doctor.consultationFee.currency,
    },
    slotDurationMinutes: doctor.slotDurationMinutes,
    isActive: doctor.isActive,
    createdAt: doctor.createdAt.toISOString(),
    updatedAt: doctor.updatedAt.toISOString(),
  };
}

async function getAuthUserById(targetUserId: string): Promise<AuthUserRecord | null> {
  try {
    const auth = getAuth();
    const ctx = await auth.$context;
    const user = await ctx.internalAdapter.findUserById(targetUserId);
    if (!user || typeof user !== "object") return null;
    const id = (user as { id?: unknown }).id;
    if (typeof id !== "string" || !id) return null;
    return { id, role: (user as { role?: unknown }).role };
  } catch (error) {
    logDoctorEvent("error", "doctor.auth_user_lookup_failed", {
      targetUserId,
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(503, "Authentication service temporarily unavailable.");
  }
}

async function promoteUserRoleToDoctor(
  targetUserId: string,
  actorUserId: string,
  doctorId: string,
  mode: "create" | "retry",
): Promise<void> {
  logDoctorEvent("info", "doctor.role_promotion_attempted", {
    actorUserId,
    targetUserId,
    doctorId,
    fromRole: "patient",
    toRole: "doctor",
    mode,
  });

  try {
    const auth = getAuth();
    const ctx = await auth.$context;
    await ctx.internalAdapter.updateUser(targetUserId, { role: "doctor" });

    // Verify canonical role after write; do not report success on ambiguous outcome.
    const verified = await getAuthUserById(targetUserId);
    if (!verified || verified.role !== "doctor") {
      logDoctorEvent("error", "doctor.role_promotion_verification_failed", {
        actorUserId,
        targetUserId,
        doctorId,
        mode,
        reason: !verified ? "target_user_missing" : "role_not_doctor",
      });
      throw new HttpError(503, "Unable to confirm doctor role promotion. Please retry.");
    }

    logDoctorEvent("info", "doctor.role_promotion_succeeded", {
      actorUserId,
      targetUserId,
      doctorId,
      fromRole: "patient",
      toRole: "doctor",
      mode,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      // Preserve controlled verification/infra errors; still log promotion failure outcome.
      if (error.statusCode !== 503 || error.message === "Unable to confirm doctor role promotion. Please retry.") {
        // fall through to log below for non-503 HttpErrors only if unexpected
      }
      if (error.statusCode === 503) {
        // Already logged with specific context where available.
        if (error.message !== "Unable to confirm doctor role promotion. Please retry.") {
          logDoctorEvent("error", "doctor.role_promotion_failed", {
            actorUserId,
            targetUserId,
            doctorId,
            fromRole: "patient",
            toRole: "doctor",
            mode,
            ...getSafeErrorMetadata(error),
          });
        } else {
          logDoctorEvent("error", "doctor.role_promotion_failed", {
            actorUserId,
            targetUserId,
            doctorId,
            fromRole: "patient",
            toRole: "doctor",
            mode,
            reason: "verification_failed",
          });
        }
        throw error;
      }
    }

    logDoctorEvent("error", "doctor.role_promotion_failed", {
      actorUserId,
      targetUserId,
      doctorId,
      fromRole: "patient",
      toRole: "doctor",
      mode,
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(503, "Unable to complete doctor role promotion. Please retry.");
  }
}

async function assertAssignmentsValid(assignments: ClinicAssignmentInput[]): Promise<void> {
  const clinicIds = [...new Set(assignments.map((assignment) => assignment.clinicId))];
  const allDepartmentIds = [...new Set(assignments.flatMap((assignment) => assignment.departmentIds))];

  const [clinics, departments] = await Promise.all([
    ClinicModel.find({ _id: { $in: clinicIds } }).select({ _id: 1, isActive: 1 }).lean(),
    DepartmentModel.find({ _id: { $in: allDepartmentIds } })
      .select({ _id: 1, clinicId: 1, isActive: 1 })
      .lean(),
  ]);

  const clinicById = new Map(clinics.map((clinic) => [clinic._id.toString(), clinic]));
  const departmentById = new Map(departments.map((department) => [department._id.toString(), department]));

  for (const assignment of assignments) {
    const clinic = clinicById.get(assignment.clinicId);
    if (!clinic) {
      throw new HttpError(400, `clinicAssignments references a clinic that does not exist: ${assignment.clinicId}.`);
    }
    if (assignment.isActive && !clinic.isActive) {
      throw new HttpError(400, "Active clinic assignments must reference an active clinic.");
    }

    for (const departmentId of assignment.departmentIds) {
      const department = departmentById.get(departmentId);
      if (!department) {
        throw new HttpError(400, `clinicAssignments references a department that does not exist: ${departmentId}.`);
      }
      if (department.clinicId.toString() !== assignment.clinicId) {
        throw new HttpError(400, "Each department must belong to the same clinic as its assignment.");
      }
      if (assignment.isActive && !department.isActive) {
        throw new HttpError(400, "Active clinic assignments must reference active departments.");
      }
    }
  }
}

function buildDoctorCreateDoc(input: DoctorCreateInput) {
  return {
    userId: input.targetUserId,
    licenseNumber: input.licenseNumber,
    licenseCountry: input.licenseCountry,
    clinicAssignments: input.clinicAssignments.map((assignment) => ({
      clinicId: new Types.ObjectId(assignment.clinicId),
      departmentIds: assignment.departmentIds.map((id) => new Types.ObjectId(id)),
      primary: assignment.primary,
      isActive: assignment.isActive,
      ...(assignment.effectiveFrom ? { effectiveFrom: assignment.effectiveFrom } : {}),
      ...(assignment.effectiveTo ? { effectiveTo: assignment.effectiveTo } : {}),
    })),
    ...(input.qualifications ? { qualifications: input.qualifications } : {}),
    ...(input.bio !== undefined ? { bio: input.bio } : {}),
    ...(input.yearsOfExperience !== undefined ? { yearsOfExperience: input.yearsOfExperience } : {}),
    consultationFee: input.consultationFee,
    slotDurationMinutes: input.slotDurationMinutes,
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  };
}

function handleDoctorWriteError(error: unknown, context: "create" | "update" | "list" | "lookup"): never {
  if (isDuplicateKeyError(error)) {
    const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
    if (keyPattern && "userId" in keyPattern) {
      throw new HttpError(409, "A doctor profile already exists for this user.");
    }
    if (keyPattern && ("licenseNumber" in keyPattern || "licenseCountry" in keyPattern)) {
      throw new HttpError(409, "A doctor profile with this license already exists.");
    }
    throw new HttpError(409, "Doctor profile conflicts with an existing record.");
  }

  if (isMongooseValidationError(error)) {
    throw new HttpError(400, "Doctor data is invalid.");
  }

  logDoctorEvent("error", `doctor.${context}_failed`, { ...getSafeErrorMetadata(error) });
  throw new HttpError(500, "Internal server error.");
}

async function ensureDoctorPromotionStateForRetry(
  doctor: DoctorDocument,
  actorUserId: string,
): Promise<{ doctor: DoctorResponse; promoted: boolean }> {
  const targetUser = await getAuthUserById(doctor.userId);
  if (!targetUser) {
    throw new HttpError(404, "Target user not found.");
  }

  const role = targetUser.role;
  if (role === "doctor") {
    logDoctorEvent("info", "doctor.onboarding_retry_requested", {
      actorUserId,
      doctorId: doctor._id.toString(),
      targetUserId: doctor.userId,
      outcome: "already_doctor",
    });
    return { doctor: toDoctorResponse(doctor), promoted: false };
  }

  if (role !== "patient") {
    logDoctorEvent("info", "doctor.onboarding_conflict", {
      actorUserId,
      targetUserId: doctor.userId,
      doctorId: doctor._id.toString(),
      reason: "role_not_promotable",
    });
    throw new HttpError(409, "Target user role cannot be promoted to doctor.");
  }

  await promoteUserRoleToDoctor(doctor.userId, actorUserId, doctor._id.toString(), "retry");

  logDoctorEvent("info", "doctor.onboarding_retry_requested", {
    actorUserId,
    doctorId: doctor._id.toString(),
    targetUserId: doctor.userId,
    outcome: "promoted",
  });

  return { doctor: toDoctorResponse(doctor), promoted: true };
}

export async function createDoctor(
  input: DoctorCreateInput,
  actorUserId: string,
): Promise<{ doctor: DoctorResponse; promoted: boolean }> {
  logDoctorEvent("info", "doctor.onboarding_attempted", {
    actorUserId,
    targetUserId: input.targetUserId,
    outcome: "started",
  });

  const targetUser = await getAuthUserById(input.targetUserId);
  if (!targetUser) {
    throw new HttpError(404, "Target user not found.");
  }

  const targetRole = targetUser.role as AppRole | unknown;
  if (targetRole === "clinic_admin" || targetRole === "admin" || targetRole === "doctor") {
    logDoctorEvent("info", "doctor.onboarding_conflict", {
      actorUserId,
      targetUserId: input.targetUserId,
      reason: "role_not_promotable",
    });
    throw new HttpError(409, "Target user cannot be onboarded as a doctor.");
  }
  if (targetRole !== "patient") {
    logDoctorEvent("info", "doctor.onboarding_conflict", {
      actorUserId,
      targetUserId: input.targetUserId,
      reason: "role_not_promotable",
    });
    throw new HttpError(409, "Target user cannot be onboarded as a doctor.");
  }

  const existingDoctor = await DoctorModel.findOne({ userId: input.targetUserId });
  if (existingDoctor) {
    // Never auto-promote an existing profile. Incomplete state must be repaired explicitly.
    logDoctorEvent("info", "doctor.onboarding_conflict", {
      actorUserId,
      targetUserId: input.targetUserId,
      doctorId: existingDoctor._id.toString(),
      reason: "profile_exists_role_patient",
    });
    throw new HttpError(
      409,
      "Doctor profile already exists for this user but onboarding is incomplete. Use retry promotion.",
    );
  }

  await assertAssignmentsValid(input.clinicAssignments);

  let created: DoctorDocument;
  try {
    created = await DoctorModel.create(buildDoctorCreateDoc(input));
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
      if (keyPattern && "userId" in keyPattern) {
        logDoctorEvent("info", "doctor.onboarding_conflict", {
          actorUserId,
          targetUserId: input.targetUserId,
          reason: "profile_exists_role_patient",
        });
        throw new HttpError(
          409,
          "Doctor profile already exists for this user but onboarding is incomplete. Use retry promotion.",
        );
      }
      if (keyPattern && ("licenseNumber" in keyPattern || "licenseCountry" in keyPattern)) {
        logDoctorEvent("info", "doctor.onboarding_conflict", {
          actorUserId,
          targetUserId: input.targetUserId,
          reason: "license_conflict",
        });
      }
    }
    handleDoctorWriteError(error, "create");
  }

  logDoctorEvent("info", "doctor.onboarding_created", {
    actorUserId,
    targetUserId: input.targetUserId,
    doctorId: created._id.toString(),
  });

  try {
    await promoteUserRoleToDoctor(input.targetUserId, actorUserId, created._id.toString(), "create");
  } catch (error) {
    // Promotion failed or outcome is ambiguous. Re-read canonical role before any cleanup.
    let roleAfterFailure: unknown = undefined;
    let roleReadFailed = false;
    try {
      const targetUserAfterFailure = await getAuthUserById(input.targetUserId);
      roleAfterFailure = targetUserAfterFailure?.role;
    } catch (roleReadError) {
      roleReadFailed = true;
      logDoctorEvent("error", "doctor.onboarding_compensation_role_check_failed", {
        actorUserId,
        targetUserId: input.targetUserId,
        doctorId: created._id.toString(),
        ...getSafeErrorMetadata(roleReadError),
      });
    }

    if (roleReadFailed) {
      // Do not make an unsafe deletion decision when role cannot be verified.
      logDoctorEvent("error", "doctor.onboarding_compensation_skipped", {
        actorUserId,
        targetUserId: input.targetUserId,
        doctorId: created._id.toString(),
        reason: "role_unverified",
      });
      throw new HttpError(503, "Doctor onboarding state is ambiguous. Please retry or inspect the account.");
    }

    if (roleAfterFailure === "doctor") {
      // Role is already doctor (ambiguous/concurrent outcome). Preserve profile; never delete.
      logDoctorEvent("error", "doctor.onboarding_compensation_skipped", {
        actorUserId,
        targetUserId: input.targetUserId,
        doctorId: created._id.toString(),
        reason: "role_already_doctor",
      });
      throw new HttpError(503, "Doctor onboarding state is ambiguous. Please retry or inspect the account.");
    }

    if (roleAfterFailure !== "patient") {
      // Unexpected/non-promotable role state. Preserve profile and fail safely.
      logDoctorEvent("error", "doctor.onboarding_compensation_skipped", {
        actorUserId,
        targetUserId: input.targetUserId,
        doctorId: created._id.toString(),
        reason: "role_not_patient",
      });
      throw new HttpError(503, "Doctor onboarding state is ambiguous. Please retry or inspect the account.");
    }

    // Compensation: role is still patient; remove only the profile created by this request.
    try {
      const deleted = await DoctorModel.deleteOne({ _id: created._id, userId: input.targetUserId });
      if (deleted.deletedCount === 1) {
        logDoctorEvent("info", "doctor.onboarding_compensation_deleted", {
          actorUserId,
          targetUserId: input.targetUserId,
          doctorId: created._id.toString(),
        });
      } else {
        logDoctorEvent("error", "doctor.onboarding_compensation_failed", {
          actorUserId,
          targetUserId: input.targetUserId,
          doctorId: created._id.toString(),
          reason: "not_deleted",
        });
      }
    } catch (cleanupError) {
      logDoctorEvent("error", "doctor.onboarding_compensation_failed", {
        actorUserId,
        targetUserId: input.targetUserId,
        doctorId: created._id.toString(),
        ...getSafeErrorMetadata(cleanupError),
      });
    }
    throw error;
  }

  return { doctor: toDoctorResponse(created), promoted: true };
}

export async function retryDoctorPromotion(
  doctorId: string,
  actorUserId: string,
): Promise<{ doctor: DoctorResponse; promoted: boolean }> {
  const doctor = await DoctorModel.findById(doctorId);
  if (!doctor) {
    throw new HttpError(404, "Doctor profile not found.");
  }
  return ensureDoctorPromotionStateForRetry(doctor, actorUserId);
}

export async function listDoctors(
  pagination: PaginationQuery,
  includeInactive: boolean,
): Promise<DoctorListResponse> {
  const filter = includeInactive ? {} : { isActive: true };
  try {
    const [doctors, total] = await Promise.all([
      DoctorModel.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      DoctorModel.countDocuments(filter),
    ]);

    return {
      doctors: doctors.map(toDoctorResponse),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pagination.limit),
      },
    };
  } catch (error) {
    handleDoctorWriteError(error, "list");
  }
}

export async function getDoctorById(
  doctorId: string,
  includeInactive: boolean,
): Promise<{ doctor: DoctorResponse }> {
  try {
    const doctor = await DoctorModel.findById(doctorId);
    if (!doctor || (!includeInactive && !doctor.isActive)) {
      throw new HttpError(404, "Doctor profile not found.");
    }
    return { doctor: toDoctorResponse(doctor) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    handleDoctorWriteError(error, "lookup");
  }
}

export async function patchDoctor(
  doctorId: string,
  patch: DoctorPatchInput,
  actorUserId: string,
): Promise<{ doctor: DoctorResponse }> {
  const existing = await DoctorModel.findById(doctorId);
  if (!existing) {
    throw new HttpError(404, "Doctor profile not found.");
  }

  if (patch.clinicAssignments !== undefined) {
    await assertAssignmentsValid(patch.clinicAssignments);
  }

  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};

  if (patch.licenseNumber !== undefined) set.licenseNumber = patch.licenseNumber;
  if (patch.licenseCountry !== undefined) set.licenseCountry = patch.licenseCountry;
  if (patch.clinicAssignments !== undefined) {
    set.clinicAssignments = patch.clinicAssignments.map((assignment) => ({
      clinicId: new Types.ObjectId(assignment.clinicId),
      departmentIds: assignment.departmentIds.map((id) => new Types.ObjectId(id)),
      primary: assignment.primary,
      isActive: assignment.isActive,
      ...(assignment.effectiveFrom ? { effectiveFrom: assignment.effectiveFrom } : {}),
      ...(assignment.effectiveTo ? { effectiveTo: assignment.effectiveTo } : {}),
    }));
  }
  if (patch.qualifications !== undefined) set.qualifications = patch.qualifications;
  if (patch.bio !== undefined) {
    if (patch.bio === null) unset.bio = 1;
    else set.bio = patch.bio;
  }
  if (patch.yearsOfExperience !== undefined) {
    if (patch.yearsOfExperience === null) unset.yearsOfExperience = 1;
    else set.yearsOfExperience = patch.yearsOfExperience;
  }
  if (patch.consultationFee !== undefined) set.consultationFee = patch.consultationFee;
  if (patch.slotDurationMinutes !== undefined) set.slotDurationMinutes = patch.slotDurationMinutes;
  if (patch.isActive !== undefined) set.isActive = patch.isActive;

  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    return { doctor: toDoctorResponse(existing) };
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;

  try {
    const updated = await DoctorModel.findByIdAndUpdate(doctorId, update, {
      returnDocument: "after",
      runValidators: true,
      context: "query",
    });
    if (!updated) {
      throw new HttpError(404, "Doctor profile not found.");
    }

    logDoctorEvent("info", updated.isActive ? "doctor.profile_updated" : "doctor.profile_deactivated", {
      actorUserId,
      doctorId,
      changedFields: Object.keys(patch),
      isActive: updated.isActive,
    });

    return { doctor: toDoctorResponse(updated) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    handleDoctorWriteError(error, "update");
  }
}

/**
 * Reads the canonical Better Auth role for a user ID from the trusted server-side
 * adapter. Used by appointment/availability services to confirm that a referenced
 * DoctorModel belongs to a user whose canonical role is still "doctor".
 */
export async function getCanonicalAuthUserRole(targetUserId: string): Promise<unknown> {
  const user = await getAuthUserById(targetUserId);
  return user?.role;
}

// Helper for doctor-only endpoints.
// Contract: userId MUST be the trusted authenticated Better Auth user ID (never client-supplied).
// Authorization requires BOTH canonical Better Auth role === "doctor" (server-side verified)
// AND an active DoctorModel profile for the same user ID.
export async function requireActiveDoctorProfileByUserId(userId: string): Promise<DoctorDocument> {
  const targetUser = await getAuthUserById(userId);
  if (!targetUser || targetUser.role !== "doctor") {
    logDoctorEvent("info", "doctor.authorization_denied", {
      targetUserId: userId,
      reason: "role_not_doctor",
    });
    throw new HttpError(403, "You do not have permission to access this resource.");
  }

  const doctor = await DoctorModel.findOne({ userId, isActive: true });
  if (!doctor) {
    logDoctorEvent("info", "doctor.authorization_denied", {
      targetUserId: userId,
      reason: "missing_or_inactive_profile",
    });
    throw new HttpError(403, "You do not have permission to access this resource.");
  }
  return doctor;
}
