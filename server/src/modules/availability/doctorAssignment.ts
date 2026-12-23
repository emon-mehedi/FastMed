import type { ClientSession } from "mongoose";
import { ClinicModel, type ClinicDocument } from "../../models/clinic.model";
import { DepartmentModel, type DepartmentDocument } from "../../models/department.model";
import type { ClinicAssignment, DoctorDocument } from "../../models/doctor.model";
import { getCanonicalAuthUserRole } from "../doctors/doctor.service";
import { HttpError } from "../../utils/httpError";

export interface ActiveAssignmentContext {
  clinic: ClinicDocument;
  department?: DepartmentDocument;
  assignment: ClinicAssignment;
}

export interface ActiveAssignmentOptions {
  doctor: DoctorDocument;
  clinicId: string;
  departmentId?: string;
  now?: Date;
  requireActiveDoctor?: boolean;
  requireCanonicalDoctorRole?: boolean;
  session?: ClientSession;
}

export function isAssignmentEffective(
  assignment: ClinicAssignment,
  now: Date,
): boolean {
  const at = now.getTime();
  if (assignment.effectiveFrom && assignment.effectiveFrom.getTime() > at) {
    return false;
  }
  if (assignment.effectiveTo && assignment.effectiveTo.getTime() < at) {
    return false;
  }
  return true;
}

/**
 * Verifies that a doctor is authorized for a clinic (and optional department)
 * through a single active, currently effective clinic assignment. Reused by
 * availability rule management, slot generation, booking, and rescheduling.
 */
export async function resolveActiveDoctorAssignment(
  options: ActiveAssignmentOptions,
): Promise<ActiveAssignmentContext> {
  const {
    doctor,
    clinicId,
    departmentId,
    now = new Date(),
    requireActiveDoctor = true,
    requireCanonicalDoctorRole = true,
    session,
  } = options;

  if (requireActiveDoctor && !doctor.isActive) {
    throw new HttpError(409, "Doctor is not active for scheduling.");
  }

  if (requireCanonicalDoctorRole) {
    const role = await getCanonicalAuthUserRole(doctor.userId);
    if (role !== "doctor") {
      throw new HttpError(409, "Doctor role is no longer active.");
    }
  }

  const clinicQuery = ClinicModel.findById(clinicId);
  if (session) clinicQuery.session(session);
  const clinic = (await clinicQuery.exec()) as ClinicDocument | null;
  if (!clinic || !clinic.isActive) {
    throw new HttpError(404, "Clinic not found or inactive.");
  }

  const assignment = doctor.clinicAssignments.find(
    (candidate) =>
      candidate.isActive &&
      candidate.clinicId.toString() === clinicId &&
      isAssignmentEffective(candidate, now),
  );
  if (!assignment) {
    throw new HttpError(404, "Doctor has no active assignment for this clinic.");
  }

  if (departmentId) {
    const departmentQuery = DepartmentModel.findById(departmentId);
    if (session) departmentQuery.session(session);
    const department = (await departmentQuery.exec()) as DepartmentDocument | null;
    if (
      !department ||
      !department.isActive ||
      department.clinicId.toString() !== clinicId ||
      !assignment.departmentIds.some((id) => id.toString() === departmentId)
    ) {
      throw new HttpError(
        404,
        "Department not found, inactive, or not assigned to this doctor at the clinic.",
      );
    }
    return { clinic, department, assignment };
  }

  return { clinic, assignment };
}
