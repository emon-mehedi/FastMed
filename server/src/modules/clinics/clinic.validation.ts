import { isValidCountryCode, isValidEmail, isValidLocalDate, isValidPhone, isValidTimezone } from "../../models/shared";
import { HttpError } from "../../utils/httpError";
import { expectNonEmptyStringField, expectStringField, isPlainObject } from "../../utils/requestValidation";

export interface AddressInput {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
}

export interface ClinicHolidayInput {
  date: string;
  name: string;
  isActive: boolean;
}

export interface ClinicCreateInput {
  name: string;
  address: AddressInput;
  timezone: string;
  phone?: string;
  email?: string;
  holidays: ClinicHolidayInput[];
  isActive?: boolean;
}

export interface ClinicPatchInput {
  name?: string;
  address?: AddressInput;
  timezone?: string;
  phone?: string | null;
  email?: string | null;
  holidays?: ClinicHolidayInput[];
  isActive?: boolean;
}

const CREATE_FIELDS = new Set(["name", "address", "timezone", "phone", "email", "holidays", "isActive"]);
const PATCH_FIELDS = new Set(["name", "address", "timezone", "phone", "email", "holidays", "isActive"]);
const ADDRESS_FIELDS = new Set(["line1", "line2", "city", "region", "postalCode", "countryCode"]);
const HOLIDAY_FIELDS = new Set(["date", "name", "isActive"]);

function parseAddress(value: unknown, fieldName = "address"): AddressInput {
  if (!isPlainObject(value)) {
    throw new HttpError(400, `${fieldName} must be an object.`);
  }

  for (const key of Object.keys(value)) {
    if (!ADDRESS_FIELDS.has(key)) {
      throw new HttpError(400, `${fieldName}.${key} is not allowed.`);
    }
  }

  const line1 = expectNonEmptyStringField(`${fieldName}.line1`, value.line1, 120);
  const city = expectNonEmptyStringField(`${fieldName}.city`, value.city, 120);
  const postalCode = expectNonEmptyStringField(`${fieldName}.postalCode`, value.postalCode, 32);

  const countryRaw = expectStringField(`${fieldName}.countryCode`, value.countryCode).toUpperCase();
  if (!isValidCountryCode(countryRaw)) {
    throw new HttpError(400, `${fieldName}.countryCode must be an ISO 3166-1 alpha-2 code.`);
  }

  const result: AddressInput = {
    line1,
    city,
    postalCode,
    countryCode: countryRaw,
  };

  if (value.line2 !== undefined) {
    result.line2 = expectNonEmptyStringField(`${fieldName}.line2`, value.line2, 120);
  }
  if (value.region !== undefined) {
    result.region = expectNonEmptyStringField(`${fieldName}.region`, value.region, 120);
  }

  return result;
}

function parseTimezone(value: unknown): string {
  const timezone = expectStringField("timezone", value);
  if (!timezone) {
    throw new HttpError(400, "timezone must not be empty.");
  }
  if (!isValidTimezone(timezone)) {
    throw new HttpError(400, "timezone must be a valid IANA timezone.");
  }
  return timezone;
}

function parseOptionalPhone(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const phone = expectStringField("phone", value);
  if (!phone) {
    throw new HttpError(400, "phone must not be empty.");
  }
  if (!isValidPhone(phone)) {
    throw new HttpError(400, "phone must be in E.164 format.");
  }
  return phone;
}

function parseOptionalEmail(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const email = expectStringField("email", value).toLowerCase();
  if (!email) {
    throw new HttpError(400, "email must not be empty.");
  }
  if (!isValidEmail(email)) {
    throw new HttpError(400, "email must be a valid email address.");
  }
  return email;
}

function parseNullablePhone(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return parseOptionalPhone(value);
}

function parseNullableEmail(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return parseOptionalEmail(value);
}

function parseHolidays(value: unknown): ClinicHolidayInput[] {
  if (!Array.isArray(value)) {
    throw new HttpError(400, "holidays must be an array.");
  }

  return value.map((item, index) => {
    const field = `holidays[${index}]`;
    if (!isPlainObject(item)) {
      throw new HttpError(400, `${field} must be an object.`);
    }

    for (const key of Object.keys(item)) {
      if (!HOLIDAY_FIELDS.has(key)) {
        throw new HttpError(400, `${field}.${key} is not allowed.`);
      }
    }

    const date = expectStringField(`${field}.date`, item.date);
    if (!isValidLocalDate(date)) {
      throw new HttpError(400, `${field}.date must be a local YYYY-MM-DD date.`);
    }

    const name = expectNonEmptyStringField(`${field}.name`, item.name, 120);

    if (typeof item.isActive !== "boolean") {
      throw new HttpError(400, `${field}.isActive must be a boolean.`);
    }

    return { date, name, isActive: item.isActive };
  });
}

function parseIsActive(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new HttpError(400, "isActive must be a boolean.");
  }
  return value;
}

export function parseClinicCreateBody(body: unknown): ClinicCreateInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  for (const key of Object.keys(body)) {
    if (!CREATE_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  const name = expectNonEmptyStringField("name", body.name, 120);
  const address = parseAddress(body.address);
  const timezone = parseTimezone(body.timezone);
  const phone = parseOptionalPhone(body.phone);
  const email = parseOptionalEmail(body.email);
  const holidays = body.holidays === undefined ? [] : parseHolidays(body.holidays);
  const isActive = parseIsActive(body.isActive);

  return {
    name,
    address,
    timezone,
    ...(phone !== undefined ? { phone } : {}),
    ...(email !== undefined ? { email } : {}),
    holidays,
    ...(isActive !== undefined ? { isActive } : {}),
  };
}

export function parseClinicPatchBody(body: unknown): ClinicPatchInput {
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

  const patch: ClinicPatchInput = {};

  if (body.name !== undefined) {
    patch.name = expectNonEmptyStringField("name", body.name, 120);
  }
  if (body.address !== undefined) {
    patch.address = parseAddress(body.address);
  }
  if (body.timezone !== undefined) {
    patch.timezone = parseTimezone(body.timezone);
  }

  const phone = parseNullablePhone(body.phone);
  if (phone !== undefined) patch.phone = phone;

  const email = parseNullableEmail(body.email);
  if (email !== undefined) patch.email = email;

  if (body.holidays !== undefined) {
    patch.holidays = parseHolidays(body.holidays);
  }

  const isActive = parseIsActive(body.isActive);
  if (isActive !== undefined) patch.isActive = isActive;

  return patch;
}
