import { isValidLocalDate, isValidLocalTime } from "../../models/shared";
import { HttpError } from "../../utils/httpError";
import { isPlainObject } from "../../utils/requestValidation";
import {
  MAX_SLOT_WINDOW_DAYS,
  type SlotRuleInput,
} from "./slotGeneration";

export interface AvailabilityCreateInput {
  ruleType: "recurring" | "exception";
  clinicId: string;
  exceptionType?: "leave" | "blocked_slots" | "additional_slots";
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  slotDurationMinutes?: number;
  validFrom?: Date;
  validUntil?: Date;
  date?: string;
  reason?: string;
}

export interface AvailabilityPatchInput {
  clinicId?: string;
  isActive?: boolean;
  ruleType?: "recurring" | "exception";
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  slotDurationMinutes?: number;
  validFrom?: Date | null;
  validUntil?: Date | null;
  date?: string;
  exceptionType?: "leave" | "blocked_slots" | "additional_slots";
  reason?: string | null;
}

export interface SlotQueryInput {
  doctorId: string;
  clinicId: string;
  departmentId: string;
  fromDate: string;
  toDate: string;
}

const CREATE_FIELDS = new Set([
  "ruleType",
  "clinicId",
  "exceptionType",
  "dayOfWeek",
  "startTime",
  "endTime",
  "slotDurationMinutes",
  "validFrom",
  "validUntil",
  "date",
  "reason",
]);

const PATCH_FIELDS = new Set([
  "clinicId",
  "isActive",
  "ruleType",
  "exceptionType",
  "dayOfWeek",
  "startTime",
  "endTime",
  "slotDurationMinutes",
  "validFrom",
  "validUntil",
  "date",
  "reason",
]);

const SLOT_QUERY_FIELDS = new Set(["clinicId", "departmentId", "from", "to"]);

function requireObjectId(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-fA-F0-9]{24}$/.test(value)) {
    throw new HttpError(400, `${field} must be a valid identifier.`);
  }
  return value;
}

function parseIsoDate(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value.trim())) {
    throw new HttpError(400, `${field} must be an ISO 8601 date-time string.`);
  }
  const date = new Date(value.trim());
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${field} must be a valid ISO 8601 date-time string.`);
  }
  return date;
}

function parseLocalTime(value: unknown, field: string): string {
  if (typeof value !== "string" || !isValidLocalTime(value)) {
    throw new HttpError(400, `${field} must be a local HH:mm time.`);
  }
  return value;
}

function parseDuration(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 480) {
    throw new HttpError(400, "slotDurationMinutes must be an integer between 1 and 480.");
  }
  return value;
}

function parseDayOfWeek(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 6) {
    throw new HttpError(400, "dayOfWeek must be an integer from 0 to 6.");
  }
  return value;
}

function parseReason(value: unknown): string {
  if (typeof value !== "string") {
    throw new HttpError(400, "reason must be a string.");
  }
  const reason = value.trim();
  if (!reason || reason.length > 500) {
    throw new HttpError(400, "reason must be between 1 and 500 characters.");
  }
  return reason;
}

function parseExceptionType(value: unknown): "leave" | "blocked_slots" | "additional_slots" {
  if (value !== "leave" && value !== "blocked_slots" && value !== "additional_slots") {
    throw new HttpError(
      400,
      "exceptionType must be 'leave', 'blocked_slots', or 'additional_slots'.",
    );
  }
  return value;
}

function assertValidRule(
  rule: SlotRuleInput & { date?: string; reason?: string },
): void {
  if (rule.validFrom && rule.validUntil && rule.validUntil <= rule.validFrom) {
    throw new HttpError(400, "validUntil must be after validFrom.");
  }

  if (rule.ruleType === "recurring") {
    if (rule.date !== undefined || rule.exceptionType !== undefined || rule.reason !== undefined) {
      throw new HttpError(400, "Recurring rules must not include exception fields.");
    }
    if (
      rule.dayOfWeek === undefined ||
      !rule.startTime ||
      !rule.endTime ||
      !rule.slotDurationMinutes
    ) {
      throw new HttpError(
        400,
        "Recurring rules require dayOfWeek, startTime, endTime, and slotDurationMinutes.",
      );
    }
    const start = localTimeToNumber(rule.startTime);
    const end = localTimeToNumber(rule.endTime);
    if (end <= start) {
      throw new HttpError(400, "endTime must be after startTime.");
    }
    return;
  }

  if (!rule.date || !isValidLocalDate(rule.date) || !rule.exceptionType) {
    throw new HttpError(400, "Exception rules require date and exceptionType.");
  }

  if (rule.exceptionType === "leave") {
    if (rule.startTime !== undefined || rule.endTime !== undefined || rule.slotDurationMinutes !== undefined) {
      throw new HttpError(400, "Leave exceptions must not include time or duration fields.");
    }
    return;
  }

  if (!rule.startTime || !rule.endTime) {
    throw new HttpError(400, `${rule.exceptionType} exceptions require startTime and endTime.`);
  }
  const start = localTimeToNumber(rule.startTime);
  const end = localTimeToNumber(rule.endTime);
  if (end <= start) {
    throw new HttpError(400, "endTime must be after startTime.");
  }

  if (rule.exceptionType === "blocked_slots" && rule.slotDurationMinutes !== undefined) {
    throw new HttpError(400, "blocked_slots exceptions must not include slotDurationMinutes.");
  }
  if (rule.exceptionType === "additional_slots" && rule.slotDurationMinutes === undefined) {
    throw new HttpError(400, "additional_slots exceptions require slotDurationMinutes.");
  }
}

function localTimeToNumber(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function parseCommonFields(
  body: Record<string, unknown>,
  target: object,
  allowNulls: boolean,
): void {
  const output = target as Record<string, unknown>;
  if ("clinicId" in body) output.clinicId = requireObjectId(body.clinicId, "clinicId");
  if ("exceptionType" in body) output.exceptionType = parseExceptionType(body.exceptionType);
  if ("dayOfWeek" in body) output.dayOfWeek = parseDayOfWeek(body.dayOfWeek);
  if ("startTime" in body) output.startTime = parseLocalTime(body.startTime, "startTime");
  if ("endTime" in body) output.endTime = parseLocalTime(body.endTime, "endTime");
  if ("slotDurationMinutes" in body) {
    output.slotDurationMinutes = parseDuration(body.slotDurationMinutes);
  }
  if ("validFrom" in body) {
    if (body.validFrom === null) {
      if (!allowNulls) throw new HttpError(400, "validFrom must be an ISO 8601 date-time string.");
      output.validFrom = null;
    } else {
      output.validFrom = parseIsoDate(body.validFrom, "validFrom");
    }
  }
  if ("validUntil" in body) {
    if (body.validUntil === null) {
      if (!allowNulls) throw new HttpError(400, "validUntil must be an ISO 8601 date-time string.");
      output.validUntil = null;
    } else {
      output.validUntil = parseIsoDate(body.validUntil, "validUntil");
    }
  }
  if ("date" in body) {
    if (typeof body.date !== "string" || !isValidLocalDate(body.date)) {
      throw new HttpError(400, "date must be a local YYYY-MM-DD date.");
    }
    output.date = body.date;
  }
  if ("reason" in body) {
    if (body.reason === null) {
      if (!allowNulls) throw new HttpError(400, "reason must be a string.");
      output.reason = null;
    } else {
      output.reason = parseReason(body.reason);
    }
  }
}

export function parseAvailabilityCreateBody(body: unknown): AvailabilityCreateInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  for (const key of Object.keys(body)) {
    if (!CREATE_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }
  if (body.ruleType !== "recurring" && body.ruleType !== "exception") {
    throw new HttpError(400, "ruleType must be 'recurring' or 'exception'.");
  }
  const input: AvailabilityCreateInput = {
    ruleType: body.ruleType,
    clinicId: requireObjectId(body.clinicId, "clinicId"),
  };
  parseCommonFields(body as Record<string, unknown>, input, false);
  assertValidRule({ ...input, isActive: true });
  return input;
}

export function parseAvailabilityPatchBody(body: unknown): AvailabilityPatchInput {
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
  const patch: AvailabilityPatchInput = {};
  if ("isActive" in body) {
    if (typeof body.isActive !== "boolean") {
      throw new HttpError(400, "isActive must be a boolean.");
    }
    patch.isActive = body.isActive;
  }
  if ("ruleType" in body) {
    if (body.ruleType !== "recurring" && body.ruleType !== "exception") {
      throw new HttpError(400, "ruleType must be 'recurring' or 'exception'.");
    }
    patch.ruleType = body.ruleType;
  }
  parseCommonFields(body, patch, true);
  return patch;
}

export function assertMergedAvailabilityRule(
  merged: SlotRuleInput & { date?: string; reason?: string },
): void {
  assertValidRule(merged);
}

export function parseSlotQuery(
  query: Record<string, unknown>,
  doctorId: string,
): SlotQueryInput {
  for (const key of Object.keys(query)) {
    if (!SLOT_QUERY_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }
  const clinicId = requireObjectId(query.clinicId, "clinicId");
  const departmentId = requireObjectId(query.departmentId, "departmentId");
  const fromDate = query.from;
  const toDate = query.to;
  if (typeof fromDate !== "string" || !isValidLocalDate(fromDate)) {
    throw new HttpError(400, "from must be a local YYYY-MM-DD date.");
  }
  if (typeof toDate !== "string" || !isValidLocalDate(toDate)) {
    throw new HttpError(400, "to must be a local YYYY-MM-DD date.");
  }
  if (toDate < fromDate) {
    throw new HttpError(400, "to must be on or after from.");
  }
  const daySpan = Math.round(
    (Date.parse(`${toDate}T00:00:00.000Z`) - Date.parse(`${fromDate}T00:00:00.000Z`)) /
      86_400_000,
  );
  if (daySpan + 1 > MAX_SLOT_WINDOW_DAYS) {
    throw new HttpError(
      400,
      `Slot query window must be at most ${MAX_SLOT_WINDOW_DAYS} days.`,
    );
  }
  return { doctorId, clinicId, departmentId, fromDate, toDate };
}
