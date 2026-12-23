import {
  isValidCountryCode,
  isValidCurrencyCode,
  isValidHttpsUrl,
} from "../../models/shared";
import { HttpError } from "../../utils/httpError";
import { expectNonEmptyStringField, expectStringField, isPlainObject } from "../../utils/requestValidation";

export interface MoneyInput {
  minor: number;
  currency: string;
}

export interface QualificationInput {
  degree: string;
  institution: string;
  year: number;
  documentUrl?: string;
}

export interface ClinicAssignmentInput {
  clinicId: string;
  departmentIds: string[];
  primary: boolean;
  isActive: boolean;
  effectiveFrom?: Date;
  effectiveTo?: Date;
}

export interface DoctorCreateInput {
  targetUserId: string;
  licenseNumber: string;
  licenseCountry: string;
  clinicAssignments: ClinicAssignmentInput[];
  qualifications?: QualificationInput[];
  bio?: string;
  yearsOfExperience?: number;
  consultationFee: MoneyInput;
  slotDurationMinutes: number;
  isActive?: boolean;
}

export interface DoctorPatchInput {
  licenseNumber?: string;
  licenseCountry?: string;
  clinicAssignments?: ClinicAssignmentInput[];
  qualifications?: QualificationInput[];
  bio?: string | null;
  yearsOfExperience?: number | null;
  consultationFee?: MoneyInput;
  slotDurationMinutes?: number;
  isActive?: boolean;
}

const CREATE_FIELDS = new Set([
  "targetUserId",
  "licenseNumber",
  "licenseCountry",
  "clinicAssignments",
  "qualifications",
  "bio",
  "yearsOfExperience",
  "consultationFee",
  "slotDurationMinutes",
  "isActive",
]);

const PATCH_FIELDS = new Set([
  "licenseNumber",
  "licenseCountry",
  "clinicAssignments",
  "qualifications",
  "bio",
  "yearsOfExperience",
  "consultationFee",
  "slotDurationMinutes",
  "isActive",
]);

const ASSIGNMENT_FIELDS = new Set([
  "clinicId",
  "departmentIds",
  "primary",
  "isActive",
  "effectiveFrom",
  "effectiveTo",
]);

const QUALIFICATION_FIELDS = new Set(["degree", "institution", "year", "documentUrl"]);
const MONEY_FIELDS = new Set(["minor", "currency"]);

function parseBooleanField(field: string, value: unknown): boolean {
  if (typeof value !== "boolean") {
    throw new HttpError(400, `${field} must be a boolean.`);
  }
  return value;
}

function parseOptionalBooleanField(field: string, value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  return parseBooleanField(field, value);
}

function parseIsoDateField(field: string, value: unknown): Date {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpError(400, `${field} must be an ISO 8601 date-time string.`);
  }
  const normalized = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T/.test(normalized)) {
    throw new HttpError(400, `${field} must be an ISO 8601 date-time string.`);
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${field} must be a valid ISO 8601 date-time string.`);
  }
  return date;
}

function parseObjectIdString(field: string, value: unknown): string {
  const id = expectStringField(field, value);
  if (!/^[a-fA-F0-9]{24}$/.test(id)) {
    throw new HttpError(400, `${field} must be a valid identifier.`);
  }
  return id;
}

function parseMoney(field: string, value: unknown): MoneyInput {
  if (!isPlainObject(value)) {
    throw new HttpError(400, `${field} must be an object.`);
  }
  for (const key of Object.keys(value)) {
    if (!MONEY_FIELDS.has(key)) {
      throw new HttpError(400, `${field}.${key} is not allowed.`);
    }
  }
  if (typeof value.minor !== "number" || !Number.isInteger(value.minor) || value.minor < 0) {
    throw new HttpError(400, `${field}.minor must be a non-negative integer.`);
  }
  const currency = expectStringField(`${field}.currency`, value.currency).toUpperCase();
  if (!isValidCurrencyCode(currency)) {
    throw new HttpError(400, `${field}.currency must be an ISO 4217 alpha-3 code.`);
  }
  return { minor: value.minor, currency };
}

function parseSlotDuration(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 480) {
    throw new HttpError(400, "slotDurationMinutes must be an integer between 1 and 480.");
  }
  return value;
}

function parseYearsOfExperience(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new HttpError(400, "yearsOfExperience must be a non-negative integer.");
  }
  return value;
}

function parseQualifications(value: unknown): QualificationInput[] {
  if (!Array.isArray(value)) {
    throw new HttpError(400, "qualifications must be an array.");
  }
  return value.map((item, index) => {
    const field = `qualifications[${index}]`;
    if (!isPlainObject(item)) {
      throw new HttpError(400, `${field} must be an object.`);
    }
    for (const key of Object.keys(item)) {
      if (!QUALIFICATION_FIELDS.has(key)) {
        throw new HttpError(400, `${field}.${key} is not allowed.`);
      }
    }

    const degree = expectNonEmptyStringField(`${field}.degree`, item.degree, 200);
    const institution = expectNonEmptyStringField(`${field}.institution`, item.institution, 200);
    if (typeof item.year !== "number" || !Number.isInteger(item.year) || item.year < 1000 || item.year > new Date().getUTCFullYear()) {
      throw new HttpError(400, `${field}.year must be a 4-digit integer not in the future.`);
    }

    const result: QualificationInput = { degree, institution, year: item.year };
    if (item.documentUrl !== undefined) {
      const documentUrl = expectStringField(`${field}.documentUrl`, item.documentUrl);
      if (!documentUrl) {
        throw new HttpError(400, `${field}.documentUrl must not be empty.`);
      }
      if (!isValidHttpsUrl(documentUrl)) {
        throw new HttpError(400, `${field}.documentUrl must be an HTTPS URL.`);
      }
      result.documentUrl = documentUrl;
    }
    return result;
  });
}

function parseClinicAssignments(value: unknown): ClinicAssignmentInput[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpError(400, "clinicAssignments must be a non-empty array.");
  }

  const clinicIds = new Set<string>();
  let activePrimaryCount = 0;

  const assignments = value.map((item, index) => {
    const field = `clinicAssignments[${index}]`;
    if (!isPlainObject(item)) {
      throw new HttpError(400, `${field} must be an object.`);
    }
    for (const key of Object.keys(item)) {
      if (!ASSIGNMENT_FIELDS.has(key)) {
        throw new HttpError(400, `${field}.${key} is not allowed.`);
      }
    }

    const clinicId = parseObjectIdString(`${field}.clinicId`, item.clinicId);
    if (clinicIds.has(clinicId)) {
      throw new HttpError(400, "clinicAssignments must not contain duplicate clinicId values.");
    }
    clinicIds.add(clinicId);

    if (!Array.isArray(item.departmentIds) || item.departmentIds.length === 0) {
      throw new HttpError(400, `${field}.departmentIds must be a non-empty array.`);
    }
    const deptIds = new Set<string>();
    const departmentIds = item.departmentIds.map((id, depIndex) => {
      const parsed = parseObjectIdString(`${field}.departmentIds[${depIndex}]`, id);
      if (deptIds.has(parsed)) {
        throw new HttpError(400, `${field}.departmentIds must not contain duplicates.`);
      }
      deptIds.add(parsed);
      return parsed;
    });

    const primary = parseBooleanField(`${field}.primary`, item.primary);
    const isActive = item.isActive === undefined ? true : parseBooleanField(`${field}.isActive`, item.isActive);
    if (primary && isActive) {
      activePrimaryCount += 1;
    }

    const effectiveFrom = item.effectiveFrom === undefined ? undefined : parseIsoDateField(`${field}.effectiveFrom`, item.effectiveFrom);
    const effectiveTo = item.effectiveTo === undefined ? undefined : parseIsoDateField(`${field}.effectiveTo`, item.effectiveTo);
    if (effectiveFrom && effectiveTo && effectiveTo <= effectiveFrom) {
      throw new HttpError(400, `${field}.effectiveTo must be after effectiveFrom.`);
    }

    return {
      clinicId,
      departmentIds,
      primary,
      isActive,
      ...(effectiveFrom ? { effectiveFrom } : {}),
      ...(effectiveTo ? { effectiveTo } : {}),
    };
  });

  if (activePrimaryCount > 1) {
    throw new HttpError(400, "clinicAssignments must contain at most one active primary assignment.");
  }

  return assignments;
}

function parseLicenseCountry(value: unknown): string {
  const licenseCountry = expectStringField("licenseCountry", value).toUpperCase();
  if (!licenseCountry) {
    throw new HttpError(400, "licenseCountry must not be empty.");
  }
  if (!isValidCountryCode(licenseCountry)) {
    throw new HttpError(400, "licenseCountry must be an ISO 3166-1 alpha-2 code.");
  }
  return licenseCountry;
}

export function parseDoctorCreateBody(body: unknown): DoctorCreateInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  for (const key of Object.keys(body)) {
    if (!CREATE_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  const targetUserId = expectNonEmptyStringField("targetUserId", body.targetUserId, 256);
  const licenseNumber = expectNonEmptyStringField("licenseNumber", body.licenseNumber, 64);
  const licenseCountry = parseLicenseCountry(body.licenseCountry);
  const clinicAssignments = parseClinicAssignments(body.clinicAssignments);
  const consultationFee = parseMoney("consultationFee", body.consultationFee);
  const slotDurationMinutes = parseSlotDuration(body.slotDurationMinutes);

  const result: DoctorCreateInput = {
    targetUserId,
    licenseNumber,
    licenseCountry,
    clinicAssignments,
    consultationFee,
    slotDurationMinutes,
  };

  if (body.qualifications !== undefined) result.qualifications = parseQualifications(body.qualifications);
  if (body.bio !== undefined) result.bio = expectNonEmptyStringField("bio", body.bio, 2000);
  if (body.yearsOfExperience !== undefined) result.yearsOfExperience = parseYearsOfExperience(body.yearsOfExperience);
  const isActive = parseOptionalBooleanField("isActive", body.isActive);
  if (isActive !== undefined) result.isActive = isActive;

  return result;
}

export function parseDoctorPatchBody(body: unknown): DoctorPatchInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw new HttpError(400, "Request body must include at least one field.");
  }
  for (const key of keys) {
    if (!PATCH_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  const patch: DoctorPatchInput = {};

  if (body.licenseNumber !== undefined) {
    patch.licenseNumber = expectNonEmptyStringField("licenseNumber", body.licenseNumber, 64);
  }
  if (body.licenseCountry !== undefined) {
    patch.licenseCountry = parseLicenseCountry(body.licenseCountry);
  }
  if (body.clinicAssignments !== undefined) {
    patch.clinicAssignments = parseClinicAssignments(body.clinicAssignments);
  }
  if (body.qualifications !== undefined) {
    patch.qualifications = parseQualifications(body.qualifications);
  }
  if (body.bio !== undefined) {
    if (body.bio === null) {
      patch.bio = null;
    } else {
      patch.bio = expectNonEmptyStringField("bio", body.bio, 2000);
    }
  }
  if (body.yearsOfExperience !== undefined) {
    if (body.yearsOfExperience === null) {
      patch.yearsOfExperience = null;
    } else {
      patch.yearsOfExperience = parseYearsOfExperience(body.yearsOfExperience);
    }
  }
  if (body.consultationFee !== undefined) {
    patch.consultationFee = parseMoney("consultationFee", body.consultationFee);
  }
  if (body.slotDurationMinutes !== undefined) {
    patch.slotDurationMinutes = parseSlotDuration(body.slotDurationMinutes);
  }
  if (body.isActive !== undefined) {
    patch.isActive = parseBooleanField("isActive", body.isActive);
  }

  return patch;
}

export function parseRetryPromotionBody(body: unknown): void {
  if (body === undefined) return;
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  const keys = Object.keys(body);
  if (keys.length > 0) {
    throw new HttpError(400, `${keys[0]} is not allowed.`);
  }
}
