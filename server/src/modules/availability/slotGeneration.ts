import { isValidLocalDate, isValidLocalTime } from "../../models/shared";
import { HttpError } from "../../utils/httpError";

export const MAX_SLOT_WINDOW_DAYS = 31;
export const MIN_BOOKING_LEAD_MS = 60_000;
export const EXCEPTION_PRECEDENCE = [
  "clinic_holiday",
  "doctor_leave",
  "blocked_slots",
  "additional_slots",
  "recurring",
] as const;

export interface SlotRuleInput {
  ruleType: "recurring" | "exception";
  isActive: boolean;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  slotDurationMinutes?: number;
  validFrom?: Date;
  validUntil?: Date;
  date?: string;
  exceptionType?: "leave" | "blocked_slots" | "additional_slots";
}

export interface ClinicHolidayInput {
  date: string;
  isActive: boolean;
}

export interface GeneratedSlot {
  slotKey: string;
  startAt: Date;
  endAt: Date;
  slotDurationMinutes: number;
  timezone: string;
  localDate: string;
  localTime: string;
}

export type LocalTimeResolution =
  | { kind: "valid"; utc: Date }
  | { kind: "ambiguous"; utc: Date }
  | { kind: "gap" };

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    partsFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function getZonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = getPartsFormatter(timeZone).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes): number => {
    const found = parts.find((part) => part.type === type);
    return found ? Number(found.value) : Number.NaN;
  };
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour") % 24,
    minute: value("minute"),
    second: value("second"),
  };
}

function getOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = getZonedParts(instant, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return (asUtc - instant.getTime()) / 60_000;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function matchesWallTime(
  instant: Date,
  timeZone: string,
  date: string,
  time: string,
): boolean {
  const parts = getZonedParts(instant, timeZone);
  const expected = parseLocalDateTimeParts(date, time);
  return (
    parts.year === expected.year &&
    parts.month === expected.month &&
    parts.day === expected.day &&
    parts.hour === expected.hour &&
    parts.minute === expected.minute
  );
}

function parseLocalDateTimeParts(date: string, time: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return { year, month, day, hour, minute };
}

/**
 * Converts a clinic-local wall-clock date/time to a UTC instant.
 *
 * Policy:
 * - Nonexistent local times during a spring-forward DST gap return `gap`
 *   (never silently shifted into an adjacent hour).
 * - Ambiguous local times during a fall-back overlap return the earlier
 *   (pre-transition) UTC occurrence deterministically.
 */
export function localDateTimeToUtc(
  date: string,
  time: string,
  timeZone: string,
): LocalTimeResolution {
  if (!isValidLocalDate(date) || !isValidLocalTime(time)) {
    throw new HttpError(400, "date and time must be valid local YYYY-MM-DD / HH:mm values.");
  }

  const { year, month, day, hour, minute } = parseLocalDateTimeParts(date, time);
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute);
  const probeMs = 6 * 60 * 60_000;
  const beforeOffset = getOffsetMinutes(new Date(naiveUtc - probeMs), timeZone);
  const afterOffset = getOffsetMinutes(new Date(naiveUtc + probeMs), timeZone);

  const candidates = [beforeOffset, afterOffset]
    .map((offset) => new Date(naiveUtc - offset * 60_000))
    .filter((utc) => matchesWallTime(utc, timeZone, date, time));

  if (candidates.length === 0) {
    return { kind: "gap" };
  }

  // On a fall-back overlap both offsets resolve to the same wall time; choose
  // the earlier (pre-transition) UTC occurrence deterministically.
  if (beforeOffset > afterOffset) {
    candidates.sort((a, b) => a.getTime() - b.getTime());
    return { kind: "ambiguous", utc: candidates[0] };
  }

  return { kind: "valid", utc: candidates[0] };
}

export function buildSlotKey(
  doctorId: string,
  startAt: Date,
  slotDurationMinutes: number,
): string {
  return `${doctorId}:${startAt.toISOString()}:${slotDurationMinutes}`;
}

export function addLocalDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function getLocalDayOfWeek(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Returns the clinic-local calendar date (YYYY-MM-DD) that the given UTC
 * instant falls on in the supplied IANA time zone.
 */
export function getLocalDateFromInstant(instant: Date, timeZone: string): string {
  const parts = getZonedParts(instant, timeZone);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function localTimeToMinutes(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function minutesToLocalTime(totalMinutes: number): string {
  return `${pad2(Math.floor(totalMinutes / 60))}:${pad2(totalMinutes % 60)}`;
}

export interface SlotGenerationInput {
  doctorId: string;
  timezone: string;
  fromDate: string;
  toDate: string;
  now: Date;
  holidays: ClinicHolidayInput[];
  rules: SlotRuleInput[];
}

/**
 * Generates candidate slots from clinic holidays, doctor availability rules, and
 * local wall-clock windows. Explicit precedence:
 * 1. clinic_holiday (whole local date)
 * 2. doctor_leave (whole local date)
 * 3. blocked_slots (local window overlap)
 * 4. additional_slots (local window + rule duration)
 * 5. remaining recurring slots (local window + rule duration)
 *
 * Appointment occupancy is applied by the calling service after generation.
 */
export function generateCandidateSlots(input: SlotGenerationInput): GeneratedSlot[] {
  const { doctorId, timezone, fromDate, toDate, now, holidays, rules } = input;
  if (!isValidLocalDate(fromDate) || !isValidLocalDate(toDate)) {
    throw new HttpError(400, "from and to must be local YYYY-MM-DD dates.");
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

  const activeHolidays = new Set(
    holidays.filter((holiday) => holiday.isActive).map((holiday) => holiday.date),
  );
  const activeRules = rules.filter((rule) => rule.isActive);
  const generated = new Map<string, GeneratedSlot>();
  const minStartMs = now.getTime() + MIN_BOOKING_LEAD_MS;

  for (let offset = 0; offset <= daySpan; offset += 1) {
    const localDate = addLocalDays(fromDate, offset);
    if (activeHolidays.has(localDate)) continue;

    const dateRules = activeRules.filter((rule) => rule.date === localDate);
    if (dateRules.some((rule) => rule.ruleType === "exception" && rule.exceptionType === "leave")) {
      continue;
    }

    const blockedWindows = dateRules
      .filter((rule) => rule.ruleType === "exception" && rule.exceptionType === "blocked_slots")
      .map((rule) => ({
        start: localTimeToMinutes(rule.startTime!),
        end: localTimeToMinutes(rule.endTime!),
      }));

    const isBlocked = (startMinutes: number, durationMinutes: number): boolean =>
      blockedWindows.some(
        (window) =>
          startMinutes < window.end && startMinutes + durationMinutes > window.start,
      );

    const addWindowSlots = (
      startTime: string,
      endTime: string,
      durationMinutes: number,
      validFrom?: Date,
      validUntil?: Date,
    ): void => {
      const startMin = localTimeToMinutes(startTime);
      const endMin = localTimeToMinutes(endTime);
      if (endMin - startMin < durationMinutes) return;

      for (let slotStartMin = startMin; slotStartMin + durationMinutes <= endMin; slotStartMin += durationMinutes) {
        const localTime = minutesToLocalTime(slotStartMin);
        const resolution = localDateTimeToUtc(localDate, localTime, timezone);
        // DST gap: the local wall-clock time does not exist on this date; skip it.
        // DST ambiguity: the earlier UTC occurrence is used deterministically.
        if (resolution.kind === "gap") continue;

        const startAt = resolution.utc;
        if (startAt.getTime() < minStartMs) continue;
        if (validFrom && startAt < validFrom) continue;
        if (validUntil && startAt > validUntil) continue;
        if (isBlocked(slotStartMin, durationMinutes)) continue;

        const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
        const slotKey = buildSlotKey(doctorId, startAt, durationMinutes);
        generated.set(slotKey, {
          slotKey,
          startAt,
          endAt,
          slotDurationMinutes: durationMinutes,
          timezone,
          localDate,
          localTime,
        });
      }
    };

    // Precedence 4: additional_slots for this local date.
    const additionalRules = activeRules.filter(
      (rule) =>
        rule.ruleType === "exception" &&
        rule.exceptionType === "additional_slots" &&
        rule.date === localDate &&
        !!rule.startTime &&
        !!rule.endTime &&
        !!rule.slotDurationMinutes,
    );
    for (const rule of additionalRules) {
      addWindowSlots(
        rule.startTime!,
        rule.endTime!,
        rule.slotDurationMinutes!,
        rule.validFrom,
        rule.validUntil,
      );
    }

    // Precedence 5: remaining recurring slots, excluding any interval that
    // overlaps a higher-precedence generated slot (including different durations).
    const recurringRules = activeRules.filter(
      (rule) =>
        rule.ruleType === "recurring" &&
        rule.dayOfWeek === getLocalDayOfWeek(localDate) &&
        !!rule.startTime &&
        !!rule.endTime &&
        !!rule.slotDurationMinutes,
    );
    for (const rule of recurringRules) {
      const startMin = localTimeToMinutes(rule.startTime!);
      const endMin = localTimeToMinutes(rule.endTime!);
      const durationMinutes = rule.slotDurationMinutes!;
      if (endMin - startMin < durationMinutes) continue;

      for (
        let slotStartMin = startMin;
        slotStartMin + durationMinutes <= endMin;
        slotStartMin += durationMinutes
      ) {
        const localTime = minutesToLocalTime(slotStartMin);
        const resolution = localDateTimeToUtc(localDate, localTime, timezone);
        if (resolution.kind === "gap") continue;

        const startAt = resolution.utc;
        const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
        if (startAt.getTime() < minStartMs) continue;
        if (rule.validFrom && startAt < rule.validFrom) continue;
        if (rule.validUntil && startAt > rule.validUntil) continue;
        if (isBlocked(slotStartMin, durationMinutes)) continue;

        const overlapsHigherPrecedence = [...generated.values()].some(
          (existing) =>
            existing.startAt.getTime() < endAt.getTime() &&
            existing.endAt.getTime() > startAt.getTime(),
        );
        if (overlapsHigherPrecedence) continue;

        const slotKey = buildSlotKey(doctorId, startAt, durationMinutes);
        generated.set(slotKey, {
          slotKey,
          startAt,
          endAt,
          slotDurationMinutes: durationMinutes,
          timezone,
          localDate,
          localTime,
        });
      }
    }
  }

  return [...generated.values()].sort(
    (a, b) => a.startAt.getTime() - b.startAt.getTime(),
  );
}
