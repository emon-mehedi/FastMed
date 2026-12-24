import { Types } from "mongoose";
import { ClinicModel } from "../../models/clinic.model";
import { DepartmentModel } from "../../models/department.model";
import { DoctorModel, type Doctor } from "../../models/doctor.model";
import { HttpError } from "../../utils/httpError";
import {
  isMongooseValidationError,
  parseObjectIdParam,
  parsePagination,
  type PaginationQuery,
} from "../../utils/requestValidation";
import { isAssignmentEffective } from "../availability/doctorAssignment";

const DISCOVERY_QUERY_FIELDS = new Set(["clinicId", "departmentId", "page", "limit"]);

export interface DiscoveryQuery {
  clinicId?: string;
  departmentId?: string;
  pagination: PaginationQuery;
}

export interface PublicDoctorAssignment {
  clinicId: string;
  departmentIds: string[];
  primary: boolean;
}

export interface PublicDoctor {
  id: string;
  bio: string | null;
  yearsOfExperience: number | null;
  consultationFee: { minor: number; currency: string };
  slotDurationMinutes: number;
  clinicAssignments: PublicDoctorAssignment[];
}

export interface PublicDoctorListResponse {
  doctors: PublicDoctor[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export function parseDoctorDiscoveryQuery(query: Record<string, unknown>): DiscoveryQuery {
  for (const key of Object.keys(query)) {
    if (!DISCOVERY_QUERY_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  return {
    pagination: parsePagination(query),
    ...(query.clinicId === undefined
      ? {}
      : { clinicId: parseObjectIdParam(query.clinicId, "clinicId") }),
    ...(query.departmentId === undefined
      ? {}
      : { departmentId: parseObjectIdParam(query.departmentId, "departmentId") }),
  };
}

/**
 * Read-only, authenticated provider directory for booking discovery.
 * Excludes admin-only identifiers/credentials and exposes only active,
 * currently effective assignments in active clinics/departments.
 */
export async function discoverActiveDoctors(query: DiscoveryQuery): Promise<PublicDoctorListResponse> {
  const now = new Date();
  try {
    const clinics = await ClinicModel.find({
      isActive: true,
      ...(query.clinicId ? { _id: new Types.ObjectId(query.clinicId) } : {}),
    })
      .select("_id")
      .lean();
    const activeClinicIds = new Set(clinics.map((clinic) => clinic._id.toString()));
    if (activeClinicIds.size === 0) {
      return {
        doctors: [],
        pagination: {
          page: query.pagination.page,
          limit: query.pagination.limit,
          total: 0,
          totalPages: 0,
        },
      };
    }

    const departments = await DepartmentModel.find({
      isActive: true,
      clinicId: { $in: [...activeClinicIds].map((id) => new Types.ObjectId(id)) },
      ...(query.departmentId ? { _id: new Types.ObjectId(query.departmentId) } : {}),
    })
      .select("_id clinicId")
      .lean();
    const activeDepartmentsByClinic = new Map<string, Set<string>>();
    for (const department of departments) {
      const clinicKey = department.clinicId.toString();
      const departmentIds = activeDepartmentsByClinic.get(clinicKey) ?? new Set<string>();
      departmentIds.add(department._id.toString());
      activeDepartmentsByClinic.set(clinicKey, departmentIds);
    }

    const allActiveDoctors = await DoctorModel.find({ isActive: true })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    const discoverable = allActiveDoctors
      .map((doctor: Doctor & { _id: Types.ObjectId }) =>
        toPublicDoctor(doctor, now, activeClinicIds, activeDepartmentsByClinic, query),
      )
      .filter((doctor): doctor is PublicDoctor => doctor !== null);
    const total = discoverable.length;
    const pageDoctors = discoverable.slice(
      query.pagination.skip,
      query.pagination.skip + query.pagination.limit,
    );

    return {
      doctors: pageDoctors,
      pagination: {
        page: query.pagination.page,
        limit: query.pagination.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.pagination.limit),
      },
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (isMongooseValidationError(error)) {
      throw new HttpError(400, "Invalid discovery query.");
    }
    throw error;
  }
}

function toPublicDoctor(
  doctor: Doctor & { _id: Types.ObjectId },
  now: Date,
  activeClinicIds: Set<string>,
  activeDepartmentsByClinic: Map<string, Set<string>>,
  query: DiscoveryQuery,
): PublicDoctor | null {
  const assignments: PublicDoctorAssignment[] = [];
  for (const assignment of doctor.clinicAssignments) {
    if (!assignment.isActive || !isAssignmentEffective(assignment, now)) continue;
    const clinicId = assignment.clinicId.toString();
    if (!activeClinicIds.has(clinicId)) continue;
    if (query.clinicId && clinicId !== query.clinicId) continue;
    const activeDepartments = activeDepartmentsByClinic.get(clinicId);
    if (!activeDepartments) continue;
    const departmentIds = assignment.departmentIds
      .map((id) => id.toString())
      .filter((id) => activeDepartments.has(id) && (!query.departmentId || id === query.departmentId));
    if (departmentIds.length === 0) continue;
    assignments.push({ clinicId, departmentIds, primary: assignment.primary });
  }
  if (assignments.length === 0) return null;

  return {
    id: doctor._id.toString(),
    bio: doctor.bio ?? null,
    yearsOfExperience: doctor.yearsOfExperience ?? null,
    consultationFee: {
      minor: doctor.consultationFee.minor,
      currency: doctor.consultationFee.currency,
    },
    slotDurationMinutes: doctor.slotDurationMinutes,
    clinicAssignments: assignments,
  };
}
