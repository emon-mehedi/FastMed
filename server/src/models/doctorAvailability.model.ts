import { model, Schema, Types, type HydratedDocument } from "mongoose";
import {
  isValidLocalDate,
  isValidLocalTime,
  isValidTimezone,
  isPositiveInteger,
} from "./shared";

export const RULE_TYPES = ["recurring", "exception"] as const;
export const EXCEPTION_TYPES = [
  "leave",
  "blocked_slots",
  "additional_slots",
] as const;

export type RuleType = (typeof RULE_TYPES)[number];
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export interface DoctorAvailability {
  ruleType: RuleType;
  doctorId: Types.ObjectId;
  clinicId: Types.ObjectId;
  timezone: string;
  isActive: boolean;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  slotDurationMinutes?: number;
  validFrom?: Date;
  validUntil?: Date;
  date?: string;
  exceptionType?: ExceptionType;
  reason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type DoctorAvailabilityDocument = HydratedDocument<DoctorAvailability>;

function localTimeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function hasValidTimeWindow(startTime?: string, endTime?: string): boolean {
  return (
    typeof startTime === "string" &&
    typeof endTime === "string" &&
    isValidLocalTime(startTime) &&
    isValidLocalTime(endTime) &&
    localTimeToMinutes(endTime) > localTimeToMinutes(startTime)
  );
}

function validateRule(value: DoctorAvailability): boolean {
  if (value.validFrom && value.validUntil && value.validUntil <= value.validFrom) {
    return false;
  }

  if (value.ruleType === "recurring") {
    return (
      Number.isInteger(value.dayOfWeek) &&
      value.dayOfWeek! >= 0 &&
      value.dayOfWeek! <= 6 &&
      hasValidTimeWindow(value.startTime, value.endTime) &&
      isPositiveInteger(value.slotDurationMinutes!)
    );
  }

  if (value.ruleType === "exception") {
    if (!value.date || !isValidLocalDate(value.date) || !value.exceptionType) {
      return false;
    }

    if (value.exceptionType === "leave") {
      return value.startTime === undefined && value.endTime === undefined;
    }

    if (value.exceptionType === "blocked_slots") {
      return hasValidTimeWindow(value.startTime, value.endTime);
    }

    return (
      hasValidTimeWindow(value.startTime, value.endTime) &&
      isPositiveInteger(value.slotDurationMinutes!)
    );
  }

  return false;
}

// Precedence (clinic holiday → doctor leave → blocked_slots → additional_slots →
// remaining recurring slots) is resolved by a future slot-generation service.
const doctorAvailabilitySchema = new Schema<DoctorAvailability>(
  {
    ruleType: {
      type: String,
      required: true,
      enum: RULE_TYPES,
      validate: {
        validator: function (this: unknown): boolean {
          return validateRule(this as DoctorAvailability);
        },
        message:
          "Availability rule fields must match the ruleType and exceptionType requirements.",
      },
    },
    doctorId: {
      type: Schema.Types.ObjectId,
      ref: "Doctor",
      required: true,
    },
    clinicId: {
      type: Schema.Types.ObjectId,
      ref: "Clinic",
      required: true,
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: isValidTimezone,
        message: "timezone must be a valid IANA timezone.",
      },
    },
    isActive: { type: Boolean, required: true, default: true },
    dayOfWeek: {
      type: Number,
      min: 0,
      max: 6,
      validate: {
        validator: Number.isInteger,
        message: "dayOfWeek must be an integer from 0 to 6.",
      },
    },
    startTime: {
      type: String,
      trim: true,
      validate: {
        validator: isValidLocalTime,
        message: "startTime must be a local HH:mm time.",
      },
    },
    endTime: {
      type: String,
      trim: true,
      validate: {
        validator: isValidLocalTime,
        message: "endTime must be a local HH:mm time.",
      },
    },
    slotDurationMinutes: {
      type: Number,
      validate: {
        validator: isPositiveInteger,
        message: "slotDurationMinutes must be a positive integer.",
      },
    },
    validFrom: { type: Date },
    validUntil: { type: Date },
    date: {
      type: String,
      trim: true,
      validate: {
        validator: isValidLocalDate,
        message: "date must be a local YYYY-MM-DD date.",
      },
    },
    exceptionType: {
      type: String,
      enum: EXCEPTION_TYPES,
    },
    reason: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, collection: "doctorAvailabilities" },
);

doctorAvailabilitySchema.index(
  {
    doctorId: 1,
    clinicId: 1,
    ruleType: 1,
    dayOfWeek: 1,
    startTime: 1,
  },
  { unique: true, partialFilterExpression: { ruleType: "recurring", isActive: true } },
);
doctorAvailabilitySchema.index(
  { doctorId: 1, clinicId: 1, date: 1, exceptionType: 1 },
  {
    unique: true,
    partialFilterExpression: {
      ruleType: "exception",
      isActive: true,
      exceptionType: { $in: ["leave"] },
    },
  },
);
doctorAvailabilitySchema.index(
  { doctorId: 1, clinicId: 1, date: 1, exceptionType: 1, startTime: 1 },
  {
    unique: true,
    partialFilterExpression: {
      ruleType: "exception",
      isActive: true,
      exceptionType: { $in: ["blocked_slots", "additional_slots"] },
      startTime: { $exists: true },
    },
  },
);
doctorAvailabilitySchema.index({
  doctorId: 1,
  clinicId: 1,
  ruleType: 1,
  isActive: 1,
});
doctorAvailabilitySchema.index({ doctorId: 1, date: 1 });
doctorAvailabilitySchema.index({ clinicId: 1, date: 1 });
doctorAvailabilitySchema.index({ clinicId: 1, dayOfWeek: 1 });

export const DoctorAvailabilityModel = model<DoctorAvailability>(
  "DoctorAvailability",
  doctorAvailabilitySchema,
);
