import { Schema } from "mongoose";

export interface Address {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
}

export const addressSchema = new Schema<Address>(
  {
    line1: { type: String, required: true, trim: true },
    line2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    region: { type: String, trim: true },
    postalCode: { type: String, required: true, trim: true },
    countryCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      validate: {
        validator: isValidCountryCode,
        message: "countryCode must be an ISO 3166-1 alpha-2 code.",
      },
    },
  },
  { _id: false },
);

export interface Money {
  minor: number;
  currency: string;
}

export const moneySchema = new Schema<Money>(
  {
    minor: {
      type: Number,
      required: true,
      min: [0, "minor must be a non-negative integer amount in minor units."],
      validate: {
        validator: Number.isInteger,
        message: "minor must be an integer amount in minor units.",
      },
    },
    currency: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      validate: {
        validator: isValidCurrencyCode,
        message: "currency must be an ISO 4217 alpha-3 code.",
      },
    },
  },
  { _id: false },
);

export function isValidPhone(value: string): boolean {
  return /^\+[1-9]\d{1,14}$/.test(value);
}

export function isValidHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isValidCountryCode(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}

export function isValidLanguageTag(value: string): boolean {
  return /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(value);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidLocalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidLocalTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isValidCurrencyCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}

export function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

export function isNonNegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}
