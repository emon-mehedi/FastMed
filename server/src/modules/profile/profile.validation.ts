import { isValidCountryCode, isValidHttpsUrl, isValidLanguageTag, isValidLocalDate, isValidPhone, isValidTimezone } from "../../models/shared";
import { HttpError } from "../../utils/httpError";

export interface AddressInput {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
}

export interface ProfilePatchInput {
  displayName?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  dateOfBirth?: Date | null;
  timezone?: string | null;
  address?: AddressInput | null;
  preferredLanguage?: string | null;
}

const ALLOWED_PATCH_FIELDS = new Set([
  "displayName",
  "phone",
  "avatarUrl",
  "dateOfBirth",
  "timezone",
  "address",
  "preferredLanguage",
]);

const ALLOWED_ADDRESS_FIELDS = new Set([
  "line1",
  "line2",
  "city",
  "region",
  "postalCode",
  "countryCode",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectString(field: string, value: unknown): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be a string.`);
  }
  return value.trim();
}

function expectNonEmptyString(field: string, value: unknown, maxLength: number): string {
  const normalized = expectString(field, value);
  if (!normalized) {
    throw new HttpError(400, `${field} must not be empty.`);
  }
  if (normalized.length > maxLength) {
    throw new HttpError(400, `${field} must be at most ${maxLength} characters.`);
  }
  return normalized;
}

function parseOptionalStringField(
  field: string,
  value: unknown,
  maxLength: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return expectNonEmptyString(field, value, maxLength);
}

function parseDateOfBirth(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new HttpError(400, "dateOfBirth must be a YYYY-MM-DD string.");
  }
  const normalized = value.trim();
  if (!isValidLocalDate(normalized)) {
    throw new HttpError(400, "dateOfBirth must be a valid YYYY-MM-DD date.");
  }
  const date = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, "dateOfBirth must be a valid YYYY-MM-DD date.");
  }
  if (date.getTime() > Date.now()) {
    throw new HttpError(400, "dateOfBirth cannot be in the future.");
  }
  return date;
}

function parseAddress(value: unknown): AddressInput | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isPlainObject(value)) {
    throw new HttpError(400, "address must be an object or null.");
  }

  for (const key of Object.keys(value)) {
    if (!ALLOWED_ADDRESS_FIELDS.has(key)) {
      throw new HttpError(400, `address.${key} is not allowed.`);
    }
  }

  const line1 = expectNonEmptyString("address.line1", value.line1, 120);
  const city = expectNonEmptyString("address.city", value.city, 120);
  const postalCode = expectNonEmptyString("address.postalCode", value.postalCode, 32);

  const countryRaw = expectString("address.countryCode", value.countryCode).toUpperCase();
  if (!isValidCountryCode(countryRaw)) {
    throw new HttpError(400, "address.countryCode must be an ISO 3166-1 alpha-2 code.");
  }

  const result: AddressInput = {
    line1,
    city,
    postalCode,
    countryCode: countryRaw,
  };

  if (value.line2 !== undefined && value.line2 !== null) {
    result.line2 = expectNonEmptyString("address.line2", value.line2, 120);
  }
  if (value.region !== undefined && value.region !== null) {
    result.region = expectNonEmptyString("address.region", value.region, 120);
  }

  return result;
}

export function parseProfilePatchBody(body: unknown): ProfilePatchInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw new HttpError(400, "Request body must include at least one field.");
  }

  for (const key of keys) {
    if (!ALLOWED_PATCH_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  const patch: ProfilePatchInput = {};

  const displayName = parseOptionalStringField("displayName", body.displayName, 80);
  if (displayName !== undefined) patch.displayName = displayName;

  if (body.phone !== undefined) {
    if (body.phone === null) {
      patch.phone = null;
    } else {
      const phone = expectString("phone", body.phone);
      if (!phone) {
        throw new HttpError(400, "phone must not be empty.");
      }
      if (!isValidPhone(phone)) {
        throw new HttpError(400, "phone must be in E.164 format.");
      }
      patch.phone = phone;
    }
  }

  if (body.avatarUrl !== undefined) {
    if (body.avatarUrl === null) {
      patch.avatarUrl = null;
    } else {
      const avatarUrl = expectString("avatarUrl", body.avatarUrl);
      if (!avatarUrl) {
        throw new HttpError(400, "avatarUrl must not be empty.");
      }
      if (!isValidHttpsUrl(avatarUrl)) {
        throw new HttpError(400, "avatarUrl must be an HTTPS URL.");
      }
      patch.avatarUrl = avatarUrl;
    }
  }

  const dateOfBirth = parseDateOfBirth(body.dateOfBirth);
  if (dateOfBirth !== undefined) patch.dateOfBirth = dateOfBirth;

  if (body.timezone !== undefined) {
    if (body.timezone === null) {
      patch.timezone = null;
    } else {
      const timezone = expectString("timezone", body.timezone);
      if (!timezone) {
        throw new HttpError(400, "timezone must not be empty.");
      }
      if (!isValidTimezone(timezone)) {
        throw new HttpError(400, "timezone must be a valid IANA timezone.");
      }
      patch.timezone = timezone;
    }
  }

  const address = parseAddress(body.address);
  if (address !== undefined) patch.address = address;

  if (body.preferredLanguage !== undefined) {
    if (body.preferredLanguage === null) {
      patch.preferredLanguage = null;
    } else {
      const preferredLanguage = expectString("preferredLanguage", body.preferredLanguage);
      if (!preferredLanguage) {
        throw new HttpError(400, "preferredLanguage must not be empty.");
      }
      if (!isValidLanguageTag(preferredLanguage)) {
        throw new HttpError(400, "preferredLanguage must be a BCP-47 language tag.");
      }
      patch.preferredLanguage = preferredLanguage;
    }
  }

  return patch;
}
