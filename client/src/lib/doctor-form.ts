import type {
  Doctor,
  DoctorClinicAssignment,
  DoctorCreateInput,
  DoctorPatch,
  DoctorQualification,
} from "./admin-api";

export type DoctorFormQualification = {
  degree: string;
  institution: string;
  year: string;
  documentUrl: string;
};

export type DoctorFormAssignment = {
  key: string;
  clinicId: string;
  departmentIds: string[];
  primary: boolean;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string;
};

export type DoctorFormState = {
  targetUserId: string;
  licenseNumber: string;
  licenseCountry: string;
  consultationFeeMinor: string;
  consultationFeeCurrency: string;
  slotDurationMinutes: string;
  yearsOfExperience: string;
  bio: string;
  qualifications: DoctorFormQualification[];
  clinicAssignments: DoctorFormAssignment[];
  isActive: boolean;
};

export type DoctorFormErrors = Record<string, string>;

export type CatalogEntry = {
  id: string;
  name: string;
  isActive: boolean;
};

export type AssignmentCatalogLookup = {
  clinics: Map<string, CatalogEntry>;
  departmentsByClinic: Map<string, CatalogEntry[]>;
};

export const EMPTY_DOCTOR_FORM: DoctorFormState = {
  targetUserId: "",
  licenseNumber: "",
  licenseCountry: "",
  consultationFeeMinor: "",
  consultationFeeCurrency: "",
  slotDurationMinutes: "30",
  yearsOfExperience: "",
  bio: "",
  qualifications: [],
  clinicAssignments: [],
  isActive: true,
};

let assignmentKeyCounter = 0;

export function createAssignmentKey(): string {
  assignmentKeyCounter += 1;
  return `assignment-${assignmentKeyCounter}`;
}

export function normalize(value: string): string {
  return value.trim();
}

export function isValidObjectId(value: string): boolean {
  return /^[a-fA-F0-9]{24}$/.test(value);
}

export function isValidCountryCode(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}

export function isValidCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}

export function isValidHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export function parseNonNegativeInteger(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export type LocalDateTimeResult = { ok: true; iso: string | null } | { ok: false };

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Converts an HTML datetime-local value (browser local time) to an ISO 8601 UTC string.
 * Empty input yields { ok: true, iso: null }; invalid calendar/local times yield { ok: false }.
 */
export function localDateTimeToIso(value: string): LocalDateTimeResult {
  const text = normalize(value);
  if (!text) return { ok: true, iso: null };

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(text);
  if (!match) return { ok: false };

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const millisecond = match[7] ? Number(match[7].padEnd(3, "0")) : 0;

  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return { ok: false };
  }
  if (hour > 23 || minute > 59 || second > 59) return { ok: false };

  const date = new Date(year, month - 1, day, hour, minute, second, millisecond);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second ||
    date.getMilliseconds() !== millisecond
  ) {
    // Local time does not exist (e.g. DST spring-forward gap).
    return { ok: false };
  }

  return { ok: true, iso: date.toISOString() };
}

/** Formats an ISO 8601 UTC string for an HTML datetime-local input in browser local time. */
export function isoToLocalDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const pad = (n: number, length = 2) => String(n).padStart(length, "0");
  const base = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.getSeconds() === 0 && date.getMilliseconds() === 0) return base;
  const seconds = `${base}:${pad(date.getSeconds())}`;
  return date.getMilliseconds() === 0 ? seconds : `${seconds}.${pad(date.getMilliseconds(), 3)}`;
}

export function formatConsultationFee(minor: number, currency: string): string {
  try {
    const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency });
    const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(minor / 10 ** digits);
  } catch {
    return `${minor} ${currency} (minor units)`;
  }
}

export function toDoctorFormState(doctor: Doctor): DoctorFormState {
  return {
    targetUserId: doctor.userId,
    licenseNumber: doctor.licenseNumber,
    licenseCountry: doctor.licenseCountry,
    consultationFeeMinor: String(doctor.consultationFee.minor),
    consultationFeeCurrency: doctor.consultationFee.currency,
    slotDurationMinutes: String(doctor.slotDurationMinutes),
    yearsOfExperience: doctor.yearsOfExperience === null ? "" : String(doctor.yearsOfExperience),
    bio: doctor.bio ?? "",
    qualifications: doctor.qualifications.map((q) => ({
      degree: q.degree,
      institution: q.institution,
      year: String(q.year),
      documentUrl: q.documentUrl ?? "",
    })),
    clinicAssignments: doctor.clinicAssignments.map((assignment) => ({
      key: createAssignmentKey(),
      clinicId: assignment.clinicId,
      departmentIds: [...assignment.departmentIds],
      primary: assignment.primary,
      isActive: assignment.isActive,
      effectiveFrom: isoToLocalDateTime(assignment.effectiveFrom),
      effectiveTo: isoToLocalDateTime(assignment.effectiveTo),
    })),
    isActive: doctor.isActive,
  };
}

export type DoctorFormValidationOptions = {
  mode: "create" | "edit";
  catalog?: AssignmentCatalogLookup;
  todayYear?: number;
};

export function validateDoctorForm(
  form: DoctorFormState,
  options: DoctorFormValidationOptions,
): DoctorFormErrors {
  const errors: DoctorFormErrors = {};
  const currentYear = options.todayYear ?? new Date().getUTCFullYear();

  if (options.mode === "create") {
    const targetUserId = normalize(form.targetUserId);
    if (!targetUserId) errors.targetUserId = "Existing Better Auth user ID is required.";
    else if (targetUserId.length > 256) errors.targetUserId = "User ID must be 256 characters or fewer.";
  }

  const licenseNumber = normalize(form.licenseNumber);
  if (!licenseNumber) errors.licenseNumber = "License number is required.";
  else if (licenseNumber.length > 64) errors.licenseNumber = "License number must be 64 characters or fewer.";

  const licenseCountry = normalize(form.licenseCountry).toUpperCase();
  if (!licenseCountry) errors.licenseCountry = "License country is required.";
  else if (!isValidCountryCode(licenseCountry)) {
    errors.licenseCountry = "License country must be a 2-letter ISO 3166-1 alpha-2 code (e.g. US).";
  }

  const minor = parseNonNegativeInteger(form.consultationFeeMinor);
  if (minor === null) errors["consultationFee.minor"] = "Consultation fee must be a non-negative integer in minor units.";

  const currency = normalize(form.consultationFeeCurrency).toUpperCase();
  if (!currency) errors["consultationFee.currency"] = "Currency is required.";
  else if (!isValidCurrencyCode(currency)) {
    errors["consultationFee.currency"] = "Currency must be a 3-letter ISO 4217 alpha-3 code (e.g. USD).";
  }

  const slotDuration = parseNonNegativeInteger(form.slotDurationMinutes);
  if (slotDuration === null || slotDuration < 1 || slotDuration > 480) {
    errors.slotDurationMinutes = "Slot duration must be an integer between 1 and 480 minutes.";
  }

  const experienceText = normalize(form.yearsOfExperience);
  if (experienceText && parseNonNegativeInteger(experienceText) === null) {
    errors.yearsOfExperience = "Years of experience must be a non-negative integer.";
  }

  if (normalize(form.bio).length > 2000) {
    errors.bio = "Bio must be 2000 characters or fewer.";
  }

  form.qualifications.forEach((qualification, index) => {
    const prefix = `qualifications.${index}`;
    const degree = normalize(qualification.degree);
    const institution = normalize(qualification.institution);
    const yearText = normalize(qualification.year);
    const year = parseNonNegativeInteger(yearText);
    const documentUrl = normalize(qualification.documentUrl);

    if (!degree) errors[`${prefix}.degree`] = "Degree is required.";
    else if (degree.length > 200) errors[`${prefix}.degree`] = "Degree must be 200 characters or fewer.";
    if (!institution) errors[`${prefix}.institution`] = "Institution is required.";
    else if (institution.length > 200) errors[`${prefix}.institution`] = "Institution must be 200 characters or fewer.";
    if (year === null || year < 1000 || year > currentYear) {
      errors[`${prefix}.year`] = `Year must be a 4-digit integer between 1000 and ${currentYear}.`;
    }
    if (documentUrl && !isValidHttpsUrl(documentUrl)) {
      errors[`${prefix}.documentUrl`] = "Document URL must be a valid HTTPS URL.";
    }
  });

  validateAssignments(form.clinicAssignments, errors, options.catalog);
  return errors;
}

function validateAssignments(
  assignments: DoctorFormAssignment[],
  errors: DoctorFormErrors,
  catalog?: AssignmentCatalogLookup,
): void {
  if (assignments.length === 0) {
    errors.clinicAssignments = "At least one clinic assignment is required.";
    return;
  }

  const seenClinics = new Set<string>();
  let activePrimaryCount = 0;

  assignments.forEach((assignment, index) => {
    const prefix = `clinicAssignments.${index}`;
    const clinicId = normalize(assignment.clinicId);
    if (!isValidObjectId(clinicId)) {
      errors[`${prefix}.clinicId`] = "Select a valid clinic.";
    } else if (seenClinics.has(clinicId)) {
      errors[`${prefix}.clinicId`] = "Each clinic may only appear once.";
    } else {
      seenClinics.add(clinicId);
    }

    if (assignment.departmentIds.length === 0) {
      errors[`${prefix}.departmentIds`] = "Select at least one department for this clinic.";
    } else {
      const seenDepartments = new Set<string>();
      assignment.departmentIds.forEach((departmentId) => {
        const normalized = normalize(departmentId);
        if (!isValidObjectId(normalized)) {
          errors[`${prefix}.departmentIds`] = "All department IDs must be valid identifiers.";
        } else if (seenDepartments.has(normalized)) {
          errors[`${prefix}.departmentIds`] = "Duplicate departments are not allowed.";
        } else {
          seenDepartments.add(normalized);
        }
      });
    }

    if (assignment.primary && assignment.isActive) activePrimaryCount += 1;

    const from = localDateTimeToIso(assignment.effectiveFrom);
    const to = localDateTimeToIso(assignment.effectiveTo);
    if (!from.ok) errors[`${prefix}.effectiveFrom`] = "Enter a valid local date and time.";
    if (!to.ok) errors[`${prefix}.effectiveTo`] = "Enter a valid local date and time.";
    if (from.ok && to.ok && from.iso && to.iso && to.iso <= from.iso) {
      errors[`${prefix}.effectiveTo`] = "Effective end must be after effective start.";
    }

    if (assignment.isActive && catalog) {
      const clinic = catalog.clinics.get(clinicId);
      if (clinic && !clinic.isActive) {
        errors[`${prefix}.isActive`] = "Active assignments cannot reference an inactive clinic.";
      }
      const departments = catalog.departmentsByClinic.get(clinicId);
      if (departments) {
        const departmentById = new Map(departments.map((entry) => [entry.id, entry]));
        if (assignment.departmentIds.some((id) => departmentById.get(id)?.isActive === false)) {
          errors[`${prefix}.isActive`] = "Active assignments cannot reference inactive departments.";
        }
      }
    }
  });

  if (activePrimaryCount > 1) {
    errors.clinicAssignments = "At most one active assignment can be marked as primary.";
  }
}

function canonicalQualifications(form: DoctorFormState): DoctorQualification[] {
  return form.qualifications.map((item) => {
    const documentUrl = normalize(item.documentUrl);
    return {
      degree: normalize(item.degree),
      institution: normalize(item.institution),
      year: Number(normalize(item.year)),
      ...(documentUrl ? { documentUrl } : {}),
    };
  });
}

function canonicalAssignments(assignments: DoctorFormAssignment[]): DoctorClinicAssignment[] {
  return assignments.map((assignment) => {
    const from = localDateTimeToIso(assignment.effectiveFrom);
    const to = localDateTimeToIso(assignment.effectiveTo);
    return {
      clinicId: normalize(assignment.clinicId),
      departmentIds: [...new Set(assignment.departmentIds.map((id) => normalize(id)))],
      primary: assignment.primary,
      isActive: assignment.isActive,
      ...(from.ok && from.iso ? { effectiveFrom: from.iso } : {}),
      ...(to.ok && to.iso ? { effectiveTo: to.iso } : {}),
    };
  });
}

function canonicalFee(form: DoctorFormState) {
  return {
    minor: Number(normalize(form.consultationFeeMinor)),
    currency: normalize(form.consultationFeeCurrency).toUpperCase(),
  };
}

/** Builds the exact POST /api/doctors body. Never includes a role field. */
export function buildDoctorCreatePayload(form: DoctorFormState): DoctorCreateInput {
  const qualifications = canonicalQualifications(form);
  const bio = normalize(form.bio);
  const experienceText = normalize(form.yearsOfExperience);

  return {
    targetUserId: normalize(form.targetUserId),
    licenseNumber: normalize(form.licenseNumber),
    licenseCountry: normalize(form.licenseCountry).toUpperCase(),
    clinicAssignments: canonicalAssignments(form.clinicAssignments),
    consultationFee: canonicalFee(form),
    slotDurationMinutes: Number(normalize(form.slotDurationMinutes)),
    isActive: form.isActive,
    ...(qualifications.length > 0 ? { qualifications } : {}),
    ...(bio ? { bio } : {}),
    ...(experienceText ? { yearsOfExperience: Number(experienceText) } : {}),
  };
}

/** Builds a changed-fields-only PATCH /api/doctors/:doctorId body. Never includes a role field. */
export function buildDoctorPatchPayload(form: DoctorFormState, initial: DoctorFormState): DoctorPatch {
  const patch: DoctorPatch = {};

  const licenseNumber = normalize(form.licenseNumber);
  if (licenseNumber !== normalize(initial.licenseNumber)) patch.licenseNumber = licenseNumber;

  const licenseCountry = normalize(form.licenseCountry).toUpperCase();
  if (licenseCountry !== normalize(initial.licenseCountry).toUpperCase()) patch.licenseCountry = licenseCountry;

  const fee = canonicalFee(form);
  const initialFee = canonicalFee(initial);
  if (fee.minor !== initialFee.minor || fee.currency !== initialFee.currency) patch.consultationFee = fee;

  const slotDuration = Number(normalize(form.slotDurationMinutes));
  if (slotDuration !== Number(normalize(initial.slotDurationMinutes))) patch.slotDurationMinutes = slotDuration;

  const bio = normalize(form.bio);
  if (bio !== normalize(initial.bio)) patch.bio = bio || null;

  const experienceText = normalize(form.yearsOfExperience);
  const initialExperienceText = normalize(initial.yearsOfExperience);
  if (experienceText !== initialExperienceText) {
    patch.yearsOfExperience = experienceText ? Number(experienceText) : null;
  }

  const qualifications = canonicalQualifications(form);
  if (JSON.stringify(qualifications) !== JSON.stringify(canonicalQualifications(initial))) {
    patch.qualifications = qualifications;
  }

  const assignments = canonicalAssignments(form.clinicAssignments);
  if (JSON.stringify(assignments) !== JSON.stringify(canonicalAssignments(initial.clinicAssignments))) {
    patch.clinicAssignments = assignments;
  }

  return patch;
}

export type ApiErrorGuidance = {
  headline: string;
  detail: string;
  ambiguous: boolean;
};

/** Maps doctor API status codes to safe admin-facing guidance without auto-retrying. */
export function getDoctorApiErrorGuidance(status: number, message: string): ApiErrorGuidance {
  switch (status) {
    case 400:
      return {
        headline: "Request rejected by validation.",
        detail: `${message} Review the fields and assignment references, then submit again.`,
        ambiguous: false,
      };
    case 401:
      return {
        headline: "Your session has expired.",
        detail: "Sign in again before attempting this operation. No changes were confirmed.",
        ambiguous: false,
      };
    case 403:
      return {
        headline: "Administrator permission is required.",
        detail: "This account cannot perform doctor management actions. No changes were confirmed.",
        ambiguous: false,
      };
    case 404:
      return {
        headline: "Target not found.",
        detail: `${message} Verify the Better Auth user ID or doctor profile identifier.`,
        ambiguous: false,
      };
    case 409:
      if (message.toLowerCase().includes("retry promotion")) {
        return {
          headline: "An incomplete doctor profile already exists for this user.",
          detail:
            "Do not resubmit onboarding. Open the doctor from the list and use the explicit Retry role promotion action on its detail page.",
          ambiguous: false,
        };
      }
      return {
        headline: "This account or license conflicts with an existing record.",
        detail: `${message} Resolve the conflict before trying again.`,
        ambiguous: false,
      };
    case 503:
      return {
        headline: "The outcome could not be confirmed (ambiguous state).",
        detail:
          "Do not automatically retry. Check the doctor list or detail page first to see whether a profile or role change was applied, then use the explicit Retry role promotion action only if needed.",
        ambiguous: true,
      };
    default:
      return {
        headline: "The request could not be completed.",
        detail:
          "The outcome may be uncertain if the connection dropped. Check the doctor list before resubmitting to avoid duplicate onboarding.",
        ambiguous: true,
      };
  }
}
