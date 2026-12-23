import { ClinicModel } from "../../models/clinic.model";
import { DepartmentModel, type DepartmentDocument } from "../../models/department.model";
import { HttpError } from "../../utils/httpError";
import { getSafeErrorMetadata } from "../../utils/safeError";
import {
  isDuplicateKeyError,
  isMongooseValidationError,
  type PaginationQuery,
} from "../../utils/requestValidation";
import type { DepartmentCreateInput, DepartmentPatchInput } from "./department.validation";

export interface DepartmentResponse {
  id: string;
  clinicId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentListResponse {
  departments: DepartmentResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function toDepartmentResponse(department: DepartmentDocument): DepartmentResponse {
  return {
    id: department._id.toString(),
    clinicId: department.clinicId.toString(),
    name: department.name,
    description: department.description ?? null,
    isActive: department.isActive,
    createdAt: department.createdAt.toISOString(),
    updatedAt: department.updatedAt.toISOString(),
  };
}

async function assertClinicExists(clinicId: string, includeInactive: boolean): Promise<void> {
  const clinic = await ClinicModel.findById(clinicId).select({ _id: 1, isActive: 1 }).lean();
  if (!clinic || (!includeInactive && !clinic.isActive)) {
    throw new HttpError(404, "Clinic not found.");
  }
}

function handleWriteError(error: unknown, context: "create" | "update"): never {
  if (isDuplicateKeyError(error)) {
    throw new HttpError(409, "A department with this name already exists for the clinic.");
  }

  if (isMongooseValidationError(error)) {
    throw new HttpError(400, "Department data is invalid.");
  }

  console.error(`Department ${context} failed.`, {
    event: `department.${context}_failed`,
    ...getSafeErrorMetadata(error),
  });
  throw new HttpError(500, "Internal server error.");
}

export async function listDepartments(
  clinicId: string,
  pagination: PaginationQuery,
  includeInactive: boolean,
): Promise<DepartmentListResponse> {
  try {
    await assertClinicExists(clinicId, includeInactive);

    const filter: Record<string, unknown> = { clinicId };
    if (!includeInactive) {
      filter.isActive = true;
    }

    const [departments, total] = await Promise.all([
      DepartmentModel.find(filter)
        .sort({ name: 1, _id: 1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      DepartmentModel.countDocuments(filter),
    ]);

    return {
      departments: departments.map(toDepartmentResponse),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pagination.limit),
      },
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error("Department list failed.", {
      event: "department.list_failed",
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(500, "Internal server error.");
  }
}

export async function getDepartmentById(
  clinicId: string,
  departmentId: string,
  includeInactive: boolean,
): Promise<{ department: DepartmentResponse }> {
  try {
    await assertClinicExists(clinicId, includeInactive);

    const department = await DepartmentModel.findOne({ _id: departmentId, clinicId });
    if (!department || (!includeInactive && !department.isActive)) {
      throw new HttpError(404, "Department not found.");
    }

    return { department: toDepartmentResponse(department) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error("Department lookup failed.", {
      event: "department.lookup_failed",
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(500, "Internal server error.");
  }
}

export async function createDepartment(
  clinicId: string,
  input: DepartmentCreateInput,
): Promise<{ department: DepartmentResponse }> {
  try {
    // Admin writes require clinic to exist (including inactive clinic is allowed for management).
    const clinic = await ClinicModel.findById(clinicId).select({ _id: 1 }).lean();
    if (!clinic) {
      throw new HttpError(404, "Clinic not found.");
    }

    const department = await DepartmentModel.create({
      clinicId,
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    return { department: toDepartmentResponse(department) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    handleWriteError(error, "create");
  }
}

export async function patchDepartment(
  clinicId: string,
  departmentId: string,
  patch: DepartmentPatchInput,
): Promise<{ department: DepartmentResponse }> {
  try {
    const clinic = await ClinicModel.findById(clinicId).select({ _id: 1 }).lean();
    if (!clinic) {
      throw new HttpError(404, "Clinic not found.");
    }

    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};

    for (const [key, value] of Object.entries(patch) as [
      keyof DepartmentPatchInput,
      DepartmentPatchInput[keyof DepartmentPatchInput],
    ][]) {
      if (value === undefined) continue;
      if (value === null) {
        unset[key] = 1;
      } else {
        set[key] = value;
      }
    }

    if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
      const existing = await DepartmentModel.findOne({ _id: departmentId, clinicId });
      if (!existing) {
        throw new HttpError(404, "Department not found.");
      }
      return { department: toDepartmentResponse(existing) };
    }

    const update: Record<string, unknown> = {};
    if (Object.keys(set).length > 0) update.$set = set;
    if (Object.keys(unset).length > 0) update.$unset = unset;

    const updated = await DepartmentModel.findOneAndUpdate(
      { _id: departmentId, clinicId },
      update,
      {
        returnDocument: "after",
        runValidators: true,
        context: "query",
      },
    );

    if (!updated) {
      throw new HttpError(404, "Department not found.");
    }

    return { department: toDepartmentResponse(updated) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    handleWriteError(error, "update");
  }
}
