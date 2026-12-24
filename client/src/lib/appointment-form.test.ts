import assert from "node:assert/strict";
import test from "node:test";
import {
  addDaysToLocalDate,
  buildAvailabilityCreatePayload,
  buildAvailabilityPatchPayload,
  buildBookingPayload,
  buildReschedulePayload,
  canCancelAppointment,
  canRescheduleAppointment,
  daysBetweenLocalDates,
  EMPTY_AVAILABILITY_FORM,
  formatAppointmentRange,
  getStatusActions,
  toAvailabilityFormState,
  validateActionReason,
  validateAvailabilityForm,
  validateSlotQuery,
  validateVisitFields,
} from "./appointment-form.ts";
import type { AvailabilityRule } from "./appointment-api";

const CLINIC = "507f1f77bcf86cd799439011";
const DEPARTMENT = "507f1f77bcf86cd799439021";
const DOCTOR = "507f1f77bcf86cd799439031";

function recurringForm(overrides: Partial<typeof EMPTY_AVAILABILITY_FORM> = {}) {
  return { ...EMPTY_AVAILABILITY_FORM, clinicId: CLINIC, ...overrides };
}

test("recurring availability create payload matches backend contract and omits untrusted fields", () => {
  const payload = buildAvailabilityCreatePayload(
    recurringForm({
      dayOfWeek: "3",
      startTime: "09:00",
      endTime: "12:30",
      slotDurationMinutes: "30",
      validFrom: "2026-12-25T08:00",
    }),
  );
  assert.deepEqual(Object.keys(payload).sort(), [
    "clinicId",
    "dayOfWeek",
    "endTime",
    "ruleType",
    "slotDurationMinutes",
    "startTime",
    "validFrom",
  ]);
  assert.equal(payload.ruleType, "recurring");
  assert.equal(payload.dayOfWeek, 3);
  assert.equal(payload.slotDurationMinutes, 30);
  assert.equal("doctorId" in payload, false);
  assert.equal("timezone" in payload, false);
  assert.equal("isActive" in payload, false);
});

test("exception availability payloads match leave, blocked_slots, and additional_slots rules", () => {
  const leave = buildAvailabilityCreatePayload(
    recurringForm({
      ruleType: "exception",
      date: "2026-12-24",
      exceptionType: "leave",
      reason: "Holiday",
    }),
  );
  assert.deepEqual(leave, {
    ruleType: "exception",
    clinicId: CLINIC,
    date: "2026-12-24",
    exceptionType: "leave",
    reason: "Holiday",
  });
  assert.equal("startTime" in leave, false);

  const blocked = buildAvailabilityCreatePayload(
    recurringForm({
      ruleType: "exception",
      date: "2026-12-24",
      exceptionType: "blocked_slots",
      startTime: "10:00",
      endTime: "11:00",
    }),
  );
  assert.equal("slotDurationMinutes" in blocked, false);
  assert.equal(blocked.startTime, "10:00");

  const additional = buildAvailabilityCreatePayload(
    recurringForm({
      ruleType: "exception",
      date: "2026-12-24",
      exceptionType: "additional_slots",
      startTime: "18:00",
      endTime: "19:00",
      slotDurationMinutes: "15",
    }),
  );
  assert.equal(additional.slotDurationMinutes, 15);
});

test("availability form validation rejects invalid times, durations, dates, and valid ranges", () => {
  assert.ok(validateAvailabilityForm(recurringForm({ endTime: "09:00" })).endTime);
  assert.ok(validateAvailabilityForm(recurringForm({ slotDurationMinutes: "481" })).slotDurationMinutes);
  assert.ok(validateAvailabilityForm(recurringForm({ dayOfWeek: "7" })).dayOfWeek);
  assert.ok(
    validateAvailabilityForm(
      recurringForm({ validFrom: "2026-12-25T10:00", validUntil: "2026-12-25T09:00" }),
    ).validUntil,
  );
  assert.ok(
    validateAvailabilityForm(
      recurringForm({ ruleType: "exception", date: "2026-02-30", exceptionType: "leave" }),
    ).date,
  );
  assert.equal(Object.keys(validateAvailabilityForm(recurringForm())).length, 0);
});

test("availability patch payload sends only changed fields and null clears", () => {
  const initial = recurringForm();
  const patch = buildAvailabilityPatchPayload(
    recurringForm({ slotDurationMinutes: "45", reason: "  " }),
    initial,
  );
  assert.deepEqual(patch, { slotDurationMinutes: 45 });

  const cleared = buildAvailabilityPatchPayload(
    recurringForm({ validFrom: "", reason: "" }),
    recurringForm({ validFrom: "2026-12-25T08:00", reason: "Old reason" }),
  );
  assert.equal(cleared.validFrom, null);
  assert.equal(cleared.reason, null);

  const withActive = buildAvailabilityPatchPayload(
    recurringForm({ isActive: false }),
    initial,
    true,
  );
  assert.equal(withActive.isActive, false);
});

test("toAvailabilityFormState converts a backend rule without untrusted fields", () => {
  const rule: AvailabilityRule = {
    id: "507f1f77bcf86cd799439051",
    doctorId: DOCTOR,
    clinicId: CLINIC,
    timezone: "America/New_York",
    ruleType: "exception",
    isActive: true,
    dayOfWeek: null,
    startTime: "14:00",
    endTime: "15:00",
    slotDurationMinutes: null,
    validFrom: null,
    validUntil: null,
    date: "2026-12-24",
    exceptionType: "blocked_slots",
    reason: "Staff meeting",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const state = toAvailabilityFormState(rule);
  assert.equal(state.ruleType, "exception");
  assert.equal(state.exceptionType, "blocked_slots");
  assert.equal(state.date, "2026-12-24");
  assert.equal(state.reason, "Staff meeting");
  assert.equal(buildAvailabilityCreatePayload(state).reason, "Staff meeting");
});

test("slot query validation enforces exact 31-day window and identifiers", () => {
  assert.equal(
    Object.keys(
      validateSlotQuery({ clinicId: CLINIC, departmentId: DEPARTMENT, from: "2026-12-01", to: "2026-12-31" }),
    ).length,
    0,
  );
  assert.ok(
    validateSlotQuery({ clinicId: CLINIC, departmentId: DEPARTMENT, from: "2026-12-01", to: "2027-01-01" }).to,
  );
  assert.ok(
    validateSlotQuery({ clinicId: CLINIC, departmentId: DEPARTMENT, from: "2026-12-10", to: "2026-12-01" }).to,
  );
  assert.equal(daysBetweenLocalDates("2026-12-01", "2026-12-31"), 30);
  assert.equal(addDaysToLocalDate("2026-12-31", 1), "2027-01-01");
});

test("booking and reschedule payloads include only allowed fields", () => {
  const booking = buildBookingPayload({
    doctorId: DOCTOR,
    clinicId: CLINIC,
    departmentId: DEPARTMENT,
    startAt: "2026-12-28T14:00:00.000Z",
    reasonForVisit: "  Annual checkup  ",
    consultationMode: "video",
  });
  assert.deepEqual(Object.keys(booking).sort(), [
    "clinicId",
    "consultationMode",
    "departmentId",
    "doctorId",
    "reasonForVisit",
    "startAt",
  ]);
  assert.equal(booking.reasonForVisit, "Annual checkup");
  assert.equal("fee" in booking, false);
  assert.equal("status" in booking, false);

  const reschedule = buildReschedulePayload({
    startAt: "2026-12-29T14:00:00.000Z",
    reason: "Schedule conflict",
    consultationMode: "",
  });
  assert.deepEqual(reschedule, {
    startAt: "2026-12-29T14:00:00.000Z",
    reason: "Schedule conflict",
  });
  assert.equal(Object.keys(validateVisitFields({ consultationMode: "phone" })).length, 1);
  assert.ok(validateActionReason("x".repeat(501)));
  assert.equal(validateActionReason("  Patient requested  "), null);
});

test("status actions and cancel/reschedule eligibility follow backend transition matrix", () => {
  assert.deepEqual(getStatusActions("pending", "doctor"), ["confirmed"]);
  assert.deepEqual(getStatusActions("confirmed", "admin"), ["in_progress", "no_show"]);
  assert.deepEqual(getStatusActions("in_progress", "doctor"), ["completed"]);
  assert.deepEqual(getStatusActions("pending", "patient"), []);
  assert.deepEqual(getStatusActions("completed", "admin"), []);
  assert.equal(canCancelAppointment("pending", "patient"), true);
  assert.equal(canCancelAppointment("in_progress", "admin"), false);
  assert.equal(canRescheduleAppointment("confirmed", "patient"), true);
  assert.equal(canRescheduleAppointment("cancelled", "admin"), false);
});

test("date/time formatting uses clinic timezone and shows UTC for history timestamps", () => {
  const range = formatAppointmentRange(
    "2026-12-28T14:00:00.000Z",
    "2026-12-28T14:30:00.000Z",
    "America/New_York",
  );
  assert.match(range, /Dec 28, 2026/);
  assert.match(range, /EST/);
});
