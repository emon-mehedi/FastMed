import { ClinicModel, type ClinicDocument } from "../../models/clinic.model";
import { HttpError } from "../../utils/httpError";
import { getSafeErrorMetadata } from "../../utils/safeError";
import {
  isDuplicateKeyError,
  isMongooseValidationError,
  type PaginationQuery,
} from "../../utils/requestValidation";
import type { AddressInput, ClinicCreateInput, ClinicHolidayInput, ClinicPatchInput } from "./clinic.validation";

export interface ClinicResponse {
  id: string;
  name: string;
  address: AddressInput;
  timezone: string;
  phone: string | null;
  email: string | null;
  holidays: ClinicHolidayInput[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicListResponse {
  clinics: ClinicResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function toAddressResponse(address: ClinicDocument["address"]): AddressInput {
  return {
    line1: address.line1,
    ...(address.line2 ? { line2: address.line2 } : {}),
    city: address.city,
    ...(address.region ? { region: address.region } : {}),
    postalCode: address.postalCode,
    countryCode: address.countryCode,
  };
}

function toClinicResponse(clinic: ClinicDocument): ClinicResponse {
  return {
    id: clinic._id.toString(),
    name: clinic.name,
    address: toAddressResponse(clinic.address),
    timezone: clinic.timezone,
    phone: clinic.phone ?? null,
    email: clinic.email ?? null,
    holidays: (clinic.holidays ?? []).map((holiday) => ({
      date: holiday.date,
      name: holiday.name,
      isActive: holiday.isActive,
    })),
    isActive: clinic.isActive,
    createdAt: clinic.createdAt.toISOString(),
    updatedAt: clinic.updatedAt.toISOString(),
  };
}

function handleWriteError(error: unknown, context: "create" | "update"): never {
  if (isDuplicateKeyError(error)) {
    throw new HttpError(409, "A clinic with the same name, city, and country already exists.");
  }

  if (isMongooseValidationError(error)) {
    throw new HttpError(400, "Clinic data is invalid.");
  }

  console.error(`Clinic ${context} failed.`, {
    event: `clinic.${context}_failed`,
    ...getSafeErrorMetadata(error),
  });
  throw new HttpError(500, "Internal server error.");
}

export async function listClinics(
  pagination: PaginationQuery,
  includeInactive: boolean,
): Promise<ClinicListResponse> {
  const filter = includeInactive ? {} : { isActive: true };

  try {
    const [clinics, total] = await Promise.all([
      ClinicModel.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      ClinicModel.countDocuments(filter),
    ]);

    return {
      clinics: clinics.map(toClinicResponse),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pagination.limit),
      },
    };
  } catch (error) {
    console.error("Clinic list failed.", {
      event: "clinic.list_failed",
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(500, "Internal server error.");
  }
}

export async function getClinicById(
  clinicId: string,
  includeInactive: boolean,
): Promise<{ clinic: ClinicResponse }> {
  try {
    const clinic = await ClinicModel.findById(clinicId);
    if (!clinic || (!includeInactive && !clinic.isActive)) {
      throw new HttpError(404, "Clinic not found.");
    }
    return { clinic: toClinicResponse(clinic) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error("Clinic lookup failed.", {
      event: "clinic.lookup_failed",
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(500, "Internal server error.");
  }
}

export async function createClinic(input: ClinicCreateInput): Promise<{ clinic: ClinicResponse }> {
  try {
    const clinic = await ClinicModel.create({
      name: input.name,
      address: input.address,
      timezone: input.timezone,
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      holidays: input.holidays,
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    return { clinic: toClinicResponse(clinic) };
  } catch (error) {
    handleWriteError(error, "create");
  }
}

export async function patchClinic(
  clinicId: string,
  patch: ClinicPatchInput,
): Promise<{ clinic: ClinicResponse }> {
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};

  for (const [key, value] of Object.entries(patch) as [
    keyof ClinicPatchInput,
    ClinicPatchInput[keyof ClinicPatchInput],
  ][]) {
    if (value === undefined) continue;
    if (value === null) {
      unset[key] = 1;
    } else {
      set[key] = value;
    }
  }

  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    const existing = await ClinicModel.findById(clinicId);
    if (!existing) {
      throw new HttpError(404, "Clinic not found.");
    }
    return { clinic: toClinicResponse(existing) };
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;

  try {
    const updated = await ClinicModel.findByIdAndUpdate(clinicId, update, {
      returnDocument: "after",
      runValidators: true,
      context: "query",
    });

    if (!updated) {
      throw new HttpError(404, "Clinic not found.");
    }

    return { clinic: toClinicResponse(updated) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    handleWriteError(error, "update");
  }
}
