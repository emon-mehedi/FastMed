import { formatConsultationFee, isValidObjectId, localDateTimeToIso, normalize } from "./doctor-form.ts";
import type {
  AppointmentStatus,
  AvailabilityCreateInput,
  AvailabilityPatch,
  AvailabilityRule,
  AvailabilityRuleType,
  BookingInput,
  ExceptionType,
  RescheduleInput,
  SlotQuery,
} from "./appointment-api";

export { formatConsultationFee, isValidObjectId, localDateTimeToIso, normalize };

export const MAX_SLOT_WINDOW_DAYS = 31;
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type AvailabilityFormState = {
  ruleType: AvailabilityRuleType;
  clinicId: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  slotDurationMinutes: string;
  date: string;
  exceptionType: ExceptionType | "";
  validFrom: string;
  validUntil: string;
  reason: string;
  isActive: boolean;
};

export type FormErrors = Record<string, string>;

export const EMPTY_AVAILABILITY_FORM: AvailabilityFormState = {
  ruleType: "recurring",
  clinicId: "",
  dayOfWeek: "1",
  startTime: "09:00",
  endTime: "17:00",
  slotDurationMinutes: "30",
  date: "",
  exceptionType: "leave",
  validFrom: "",
  validUntil: "",
  reason: "",
  isActive: true,
};

export function isValidLocalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidLocalTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

export function timeToMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function daysBetweenLocalDates(from: string, to: string): number | null {
  if (!isValidLocalDate(from) || !isValidLocalDate(to)) return null;
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function addDaysToLocalDate(value: string, days: number): string {
  if (!isValidLocalDate(value)) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function todayLocalDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function toAvailabilityFormState(rule: AvailabilityRule): AvailabilityFormState {
  return {
    ruleType: rule.ruleType,
    clinicId: rule.clinicId,
    dayOfWeek: rule.dayOfWeek === null ? "1" : String(rule.dayOfWeek),
    startTime: rule.startTime ?? "09:00",
    endTime: rule.endTime ?? "17:00",
    slotDurationMinutes: rule.slotDurationMinutes === null ? "30" : String(rule.slotDurationMinutes),
    date: rule.date ?? "",
    exceptionType: rule.exceptionType ?? "",
    validFrom: isoToLocalDateTimeInput(rule.validFrom),
    validUntil: isoToLocalDateTimeInput(rule.validUntil),
    reason: rule.reason ?? "",
    isActive: rule.isActive,
  };
}

function isoToLocalDateTimeInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function validateAvailabilityForm(form: AvailabilityFormState): FormErrors {
  const errors: FormErrors = {};

  if (!isValidObjectId(normalize(form.clinicId))) {
    errors.clinicId = "Select a valid clinic.";
  }

  const validFrom = localDateTimeToIso(form.validFrom);
  const validUntil = localDateTimeToIso(form.validUntil);
  if (!validFrom.ok) errors.validFrom = "Enter a valid local date and time.";
  if (!validUntil.ok) errors.validUntil = "Enter a valid local date and time.";
  if (validFrom.ok && validUntil.ok && validFrom.iso && validUntil.iso && validUntil.iso <= validFrom.iso) {
    errors.validUntil = "Valid until must be after valid from.";
  }

  const reason = normalize(form.reason);
  if (reason.length > 500) errors.reason = "Reason must be 500 characters or fewer.";

  if (form.ruleType === "recurring") {
    const day = Number(form.dayOfWeek);
    if (!/^\d+$/.test(form.dayOfWeek) || !Number.isInteger(day) || day < 0 || day > 6) {
      errors.dayOfWeek = "Day of week must be an integer from 0 (Sunday) to 6 (Saturday).";
    }
    if (!isValidLocalTime(form.startTime)) errors.startTime = "Enter a local start time (HH:mm).";
    if (!isValidLocalTime(form.endTime)) errors.endTime = "Enter a local end time (HH:mm).";
    if (!errors.startTime && !errors.endTime && timeToMinutes(form.endTime) <= timeToMinutes(form.startTime)) {
      errors.endTime = "End time must be after start time.";
    }
    const duration = Number(form.slotDurationMinutes);
    if (!/^\d+$/.test(form.slotDurationMinutes) || !Number.isInteger(duration) || duration < 1 || duration > 480) {
      errors.slotDurationMinutes = "Slot duration must be an integer between 1 and 480 minutes.";
    }
    return errors;
  }

  if (!isValidLocalDate(form.date)) errors.date = "Enter a valid local date (YYYY-MM-DD).";
  if (
    form.exceptionType !== "leave" &&
    form.exceptionType !== "blocked_slots" &&
    form.exceptionType !== "additional_slots"
  ) {
    errors.exceptionType = "Select an exception type.";
  }

  if (form.exceptionType === "leave") {
    if (reason.length > 500) errors.reason = "Reason must be 500 characters or fewer.";
    return errors;
  }

  if (form.exceptionType === "blocked_slots" || form.exceptionType === "additional_slots") {
    if (!isValidLocalTime(form.startTime)) errors.startTime = "Enter a local start time (HH:mm).";
    if (!isValidLocalTime(form.endTime)) errors.endTime = "Enter a local end time (HH:mm).";
    if (!errors.startTime && !errors.endTime && timeToMinutes(form.endTime) <= timeToMinutes(form.startTime)) {
      errors.endTime = "End time must be after start time.";
    }
  }

  if (form.exceptionType === "additional_slots") {
    const duration = Number(form.slotDurationMinutes);
    if (!/^\d+$/.test(form.slotDurationMinutes) || !Number.isInteger(duration) || duration < 1 || duration > 480) {
      errors.slotDurationMinutes = "Slot duration must be an integer between 1 and 480 minutes.";
    }
  }

  return errors;
}

/** Builds the exact POST /api/availability body (no doctorId, timezone, or isActive). */
export function buildAvailabilityCreatePayload(form: AvailabilityFormState): AvailabilityCreateInput {
  const validFrom = localDateTimeToIso(form.validFrom);
  const validUntil = localDateTimeToIso(form.validUntil);
  const reason = normalize(form.reason);

  const common: AvailabilityCreateInput = {
    ruleType: form.ruleType,
    clinicId: normalize(form.clinicId),
    ...(validFrom.ok && validFrom.iso ? { validFrom: validFrom.iso } : {}),
    ...(validUntil.ok && validUntil.iso ? { validUntil: validUntil.iso } : {}),
  };

  if (form.ruleType === "recurring") {
    return {
      ...common,
      dayOfWeek: Number(form.dayOfWeek),
      startTime: form.startTime,
      endTime: form.endTime,
      slotDurationMinutes: Number(form.slotDurationMinutes),
    };
  }

  const exceptionType = form.exceptionType as ExceptionType;
  return {
    ...common,
    date: form.date,
    exceptionType,
    ...(exceptionType !== "leave" ? { startTime: form.startTime, endTime: form.endTime } : {}),
    ...(exceptionType === "additional_slots"
      ? { slotDurationMinutes: Number(form.slotDurationMinutes) }
      : {}),
    ...(reason ? { reason } : {}),
  };
}

/** Builds a changed-fields-only PATCH /api/availability/:ruleId body. */
export function buildAvailabilityPatchPayload(
  form: AvailabilityFormState,
  initial: AvailabilityFormState,
  includeIsActive = false,
): AvailabilityPatch {
  const patch: AvailabilityPatch = {};

  if (form.ruleType !== initial.ruleType) patch.ruleType = form.ruleType;
  if (normalize(form.clinicId) !== normalize(initial.clinicId)) patch.clinicId = normalize(form.clinicId);
  if (includeIsActive && form.isActive !== initial.isActive) patch.isActive = form.isActive;

  const validFrom = localDateTimeToIso(form.validFrom);
  const initialValidFrom = localDateTimeToIso(initial.validFrom);
  const fromIso = validFrom.ok ? validFrom.iso : null;
  const initialFromIso = initialValidFrom.ok ? initialValidFrom.iso : null;
  if (fromIso !== initialFromIso) patch.validFrom = fromIso;

  const validUntil = localDateTimeToIso(form.validUntil);
  const initialValidUntil = localDateTimeToIso(initial.validUntil);
  const untilIso = validUntil.ok ? validUntil.iso : null;
  const initialUntilIso = initialValidUntil.ok ? initialValidUntil.iso : null;
  if (untilIso !== initialUntilIso) patch.validUntil = untilIso;

  const reason = normalize(form.reason);
  const initialReason = normalize(initial.reason);
  if (reason !== initialReason) patch.reason = reason || null;

  if (form.ruleType === "recurring") {
    if (form.dayOfWeek !== initial.dayOfWeek) patch.dayOfWeek = Number(form.dayOfWeek);
    if (form.startTime !== initial.startTime) patch.startTime = form.startTime;
    if (form.endTime !== initial.endTime) patch.endTime = form.endTime;
    if (form.slotDurationMinutes !== initial.slotDurationMinutes) {
      patch.slotDurationMinutes = Number(form.slotDurationMinutes);
    }
    return patch;
  }

  if (form.date !== initial.date) patch.date = form.date;
  if (form.exceptionType !== initial.exceptionType && form.exceptionType) {
    patch.exceptionType = form.exceptionType;
  }
  if (form.startTime !== initial.startTime) patch.startTime = form.startTime;
  if (form.endTime !== initial.endTime) patch.endTime = form.endTime;
  if (form.slotDurationMinutes !== initial.slotDurationMinutes) {
    patch.slotDurationMinutes = Number(form.slotDurationMinutes);
  }
  return patch;
}

export function validateSlotQuery(query: SlotQuery): FormErrors {
  const errors: FormErrors = {};
  if (!isValidObjectId(normalize(query.clinicId))) errors.clinicId = "Select a valid clinic.";
  if (!isValidObjectId(normalize(query.departmentId))) errors.departmentId = "Select a valid department.";
  if (!isValidLocalDate(query.from)) errors.from = "Enter a valid start date (YYYY-MM-DD).";
  if (!isValidLocalDate(query.to)) errors.to = "Enter a valid end date (YYYY-MM-DD).";
  if (!errors.from && !errors.to) {
    const span = daysBetweenLocalDates(query.from, query.to);
    if (span === null || span < 0) errors.to = "End date must be on or after start date.";
    else if (span + 1 > MAX_SLOT_WINDOW_DAYS) {
      errors.to = `Date range must be at most ${MAX_SLOT_WINDOW_DAYS} days.`;
    }
  }
  return errors;
}

export function validateVisitFields(input: {
  reasonForVisit?: string;
  consultationMode?: string;
}): FormErrors {
  const errors: FormErrors = {};
  if (input.reasonForVisit !== undefined && input.reasonForVisit.trim()) {
    if (input.reasonForVisit.trim().length > 1000) {
      errors.reasonForVisit = "Reason for visit must be 1000 characters or fewer.";
    }
  }
  if (
    input.consultationMode &&
    input.consultationMode !== "in_person" &&
    input.consultationMode !== "video"
  ) {
    errors.consultationMode = "Select an in-person or video consultation mode.";
  }
  return errors;
}

export function buildBookingPayload(input: {
  doctorId: string;
  clinicId: string;
  departmentId: string;
  startAt: string;
  reasonForVisit?: string;
  consultationMode?: string;
}): BookingInput {
  const reasonForVisit = normalize(input.reasonForVisit ?? "");
  return {
    doctorId: input.doctorId,
    clinicId: input.clinicId,
    departmentId: input.departmentId,
    startAt: input.startAt,
    ...(reasonForVisit ? { reasonForVisit } : {}),
    ...(input.consultationMode === "in_person" || input.consultationMode === "video"
      ? { consultationMode: input.consultationMode }
      : {}),
  };
}

export function buildReschedulePayload(input: {
  startAt: string;
  reason?: string;
  reasonForVisit?: string;
  consultationMode?: string;
}): RescheduleInput {
  const reason = normalize(input.reason ?? "");
  const reasonForVisit = normalize(input.reasonForVisit ?? "");
  return {
    startAt: input.startAt,
    ...(reason ? { reason } : {}),
    ...(reasonForVisit ? { reasonForVisit } : {}),
    ...(input.consultationMode === "in_person" || input.consultationMode === "video"
      ? { consultationMode: input.consultationMode }
      : {}),
  };
}

export function validateActionReason(reason: string, maxLength = 500): string | null {
  const normalized = normalize(reason);
  if (normalized.length > maxLength) return `Reason must be ${maxLength} characters or fewer.`;
  return null;
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: "Pending hold",
  confirmed: "Confirmed",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No show",
};

export const STATUS_TONES: Record<AppointmentStatus, string> = {
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  confirmed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  in_progress: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  completed: "bg-muted text-muted-foreground",
  cancelled: "bg-destructive/10 text-destructive",
  no_show: "bg-destructive/10 text-destructive",
};

/** Non-cancel status targets allowed by PATCH /api/appointments/:id/status for the given role. */
export function getStatusActions(
  status: AppointmentStatus,
  role: string | null,
): AppointmentStatus[] {
  if (role !== "doctor" && role !== "admin") return [];
  switch (status) {
    case "pending":
      return ["confirmed"];
    case "confirmed":
      return ["in_progress", "no_show"];
    case "in_progress":
      return ["completed"];
    default:
      return [];
  }
}

export function canCancelAppointment(status: AppointmentStatus, role: string | null): boolean {
  if (role !== "patient" && role !== "doctor" && role !== "admin") return false;
  return status === "pending" || status === "confirmed";
}

export function canRescheduleAppointment(status: AppointmentStatus, role: string | null): boolean {
  if (role !== "patient" && role !== "doctor" && role !== "admin") return false;
  return status === "pending" || status === "confirmed";
}

const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(timeZone?: string): Intl.DateTimeFormat {
  const zone = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
  const key = zone ?? "browser";
  const existing = dateTimeFormatCache.get(key);
  if (existing) return existing;
  const formatter = new Intl.DateTimeFormat("en-US", {
    ...(zone ? { timeZone: zone } : {}),
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  dateTimeFormatCache.set(key, formatter);
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Formats an ISO instant in the clinic's IANA timezone (fallback: browser timezone). */
export function formatInTimeZone(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return getDateTimeFormatter(timeZone).format(date);
}

/** Formats an ISO instant in the browser's local timezone. */
export function formatInBrowserTimeZone(iso: string): string {
  return formatInTimeZone(iso);
}

export function formatAppointmentRange(startAt: string, endAt: string, timeZone: string): string {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "Unknown time";

  const dayFormatter = new Intl.DateTimeFormat("en-US", {
    ...(isValidTimeZone(timeZone) ? { timeZone } : {}),
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const timeFormatter = new Intl.DateTimeFormat("en-US", {
    ...(isValidTimeZone(timeZone) ? { timeZone } : {}),
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  if (dayFormatter.format(start) !== dayFormatter.format(end)) {
    return `${dayFormatter.format(start)}, ${timeFormatter.format(start)} – ${dayFormatter.format(end)}, ${timeFormatter.format(end)}`;
  }
  return `${dayFormatter.format(start)}, ${timeFormatter.format(start)} – ${timeFormatter.format(end)}`;
}

export function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return `${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

export function getAppointmentErrorGuidance(status: number, message: string): string {
  switch (status) {
    case 400:
      return `${message} Review your input and try again.`;
    case 401:
      return "Your session expired. Sign in again before continuing.";
    case 403:
      return `${message} Your account does not have permission for this action.`;
    case 404:
      return `${message} The record may be inactive or no longer available.`;
    case 409:
      return `${message} Refresh the list or slot availability before retrying.`;
    case 503:
      return "The service is temporarily unavailable. Your change may not have been confirmed — refresh before retrying.";
    default:
      return `${message} Please try again or refresh the page.`;
  }
}
