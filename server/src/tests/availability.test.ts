import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { Types } from "mongoose";
import {
  authHeaders,
  clinicId,
  closeServer,
  departmentId,
  doctorId,
  installStage07Store,
  makeClinicDoc,
  makeDepartmentDoc,
  makeDoctorDoc,
  makeRuleDoc,
  otherClinicId,
  otherDoctorId,
  resetTestEnvironment,
  ruleId,
  startApp,
} from "./stage07-helpers";
import {
  parseAvailabilityCreateBody,
  parseAvailabilityPatchBody,
  parseSlotQuery,
} from "../modules/availability/availability.validation";
import {
  EXCEPTION_PRECEDENCE,
  generateCandidateSlots,
  getLocalDayOfWeek,
  localDateTimeToUtc,
} from "../modules/availability/slotGeneration";

const MONDAY = "2026-12-28";
const HOLIDAY_MONDAY = "2026-12-21";

let server: Server;
let baseUrl: string;
let restoreStore: (() => void) | undefined;

beforeEach(async () => {
  resetTestEnvironment();
  const started = await startApp();
  server = started.server;
  baseUrl = started.baseUrl;
});

afterEach(async () => {
  restoreStore?.();
  restoreStore = undefined;
  await closeServer(server);
});

async function request(
  path: string,
  options: { method?: string; headers: Record<string, string>; body?: unknown } = {
    headers: {},
  },
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: options.headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test("stage 07 availability and slot query validation rejects untrusted fields", () => {
  assert.deepEqual(EXCEPTION_PRECEDENCE, [
    "clinic_holiday",
    "doctor_leave",
    "blocked_slots",
    "additional_slots",
    "recurring",
  ]);

  const recurring = parseAvailabilityCreateBody({
    ruleType: "recurring",
    clinicId: clinicId.toString(),
    dayOfWeek: 1,
    startTime: "09:00",
    endTime: "10:00",
    slotDurationMinutes: 30,
  });
  assert.equal(recurring.ruleType, "recurring");

  assert.throws(
    () =>
      parseAvailabilityCreateBody({
        ruleType: "recurring",
        clinicId: clinicId.toString(),
        doctorId: otherDoctorId.toString(),
        isActive: false,
        timezone: "Asia/Tokyo",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "10:00",
        slotDurationMinutes: 30,
      }),
    /doctorId is not allowed/,
  );
  assert.throws(
    () =>
      parseAvailabilityCreateBody({
        ruleType: "recurring",
        clinicId: clinicId.toString(),
        validFrom: null,
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "10:00",
        slotDurationMinutes: 30,
      }),
    /validFrom must be an ISO/,
  );
  assert.throws(
    () =>
      parseAvailabilityCreateBody({
        ruleType: "exception",
        exceptionType: "leave",
        clinicId: clinicId.toString(),
        date: MONDAY,
        startTime: "09:00",
      }),
    /must not include time or duration fields/,
  );
  assert.throws(
    () =>
      parseAvailabilityCreateBody({
        ruleType: "exception",
        exceptionType: "additional_slots",
        clinicId: clinicId.toString(),
        date: MONDAY,
        startTime: "09:00",
        endTime: "10:00",
      }),
    /require slotDurationMinutes/,
  );

  const patch = parseAvailabilityPatchBody({
    isActive: false,
    validUntil: null,
    reason: null,
  });
  assert.equal(patch.isActive, false);
  assert.equal(patch.validUntil, null);
  assert.equal(patch.reason, null);
  assert.throws(() => parseAvailabilityPatchBody({ doctorId: otherDoctorId.toString() }), /doctorId is not allowed/);

  const slotQuery = parseSlotQuery(
    {
      clinicId: clinicId.toString(),
      departmentId: departmentId.toString(),
      from: MONDAY,
      to: MONDAY,
    },
    doctorId.toString(),
  );
  assert.equal(slotQuery.fromDate, MONDAY);
  assert.equal(slotQuery.toDate, MONDAY);
  assert.throws(
    () =>
      parseSlotQuery(
        {
          clinicId: clinicId.toString(),
          departmentId: departmentId.toString(),
          from: MONDAY,
          to: "2027-02-01",
        },
        doctorId.toString(),
      ),
    /at most 31 days/,
  );
});

test("slot generation applies holiday, leave, blocked, additional, recurring precedence, and DST gap policy", () => {
  const recurring = {
    ruleType: "recurring" as const,
    isActive: true,
    dayOfWeek: getLocalDayOfWeek(MONDAY),
    startTime: "09:00",
    endTime: "10:00",
    slotDurationMinutes: 30,
  };
  const now = new Date("2026-12-01T00:00:00.000Z");
  const baseInput = {
    doctorId: doctorId.toString(),
    timezone: "UTC",
    fromDate: MONDAY,
    toDate: MONDAY,
    now,
    holidays: [],
    rules: [recurring],
  };

  const normal = generateCandidateSlots(baseInput);
  assert.deepEqual(
    normal.map((slot) => slot.localTime),
    ["09:00", "09:30"],
  );
  assert.equal(normal[0].startAt.toISOString(), `${MONDAY}T09:00:00.000Z`);
  assert.equal(normal[0].endAt.toISOString(), `${MONDAY}T09:30:00.000Z`);

  const holiday = generateCandidateSlots({
    ...baseInput,
    fromDate: HOLIDAY_MONDAY,
    toDate: HOLIDAY_MONDAY,
    holidays: [{ date: HOLIDAY_MONDAY, isActive: true }],
  });
  assert.equal(holiday.length, 0);

  const leave = generateCandidateSlots({
    ...baseInput,
    rules: [
      recurring,
      {
        ruleType: "exception",
        isActive: true,
        date: MONDAY,
        exceptionType: "leave",
      },
    ],
  });
  assert.equal(leave.length, 0);

  const blocked = generateCandidateSlots({
    ...baseInput,
    rules: [
      recurring,
      {
        ruleType: "exception",
        isActive: true,
        date: MONDAY,
        exceptionType: "blocked_slots",
        startTime: "09:15",
        endTime: "09:45",
      },
    ],
  });
  assert.deepEqual(blocked.map((slot) => slot.localTime), []);

  // Additional 60-minute slot overrides overlapping recurring 30-minute slots.
  const additional = generateCandidateSlots({
    ...baseInput,
    rules: [
      recurring,
      {
        ruleType: "exception",
        isActive: true,
        date: MONDAY,
        exceptionType: "additional_slots",
        startTime: "09:00",
        endTime: "10:00",
        slotDurationMinutes: 60,
      },
    ],
  });
  assert.equal(additional.length, 1);
  assert.equal(additional[0].slotDurationMinutes, 60);

  // Spring-forward DST gap: 02:00 and 02:30 do not exist in America/New_York.
  const gap = localDateTimeToUtc("2026-03-08", "02:30", "America/New_York");
  assert.equal(gap.kind, "gap");
  const dstSlots = generateCandidateSlots({
    ...baseInput,
    now: new Date("2026-03-01T00:00:00.000Z"),
    fromDate: "2026-03-08",
    toDate: "2026-03-08",
    timezone: "America/New_York",
    rules: [
      {
        ruleType: "recurring",
        isActive: true,
        dayOfWeek: getLocalDayOfWeek("2026-03-08"),
        startTime: "01:00",
        endTime: "04:00",
        slotDurationMinutes: 30,
      },
    ],
  });
  assert.ok(!dstSlots.some((slot) => slot.localTime === "02:00" || slot.localTime === "02:30"));
  assert.ok(dstSlots.some((slot) => slot.localTime === "03:00"));
});

test("doctors manage only their own availability, derive timezone/clinic, and get 409 on conflicts", async () => {
  const harness = installStage07Store({
    clinics: [makeClinicDoc({ timezone: "America/New_York" })],
    departments: [makeDepartmentDoc()],
    doctors: [
      makeDoctorDoc(),
      makeDoctorDoc({ _id: otherDoctorId, userId: "other-doctor-user" }),
    ],
    rules: [],
  });
  restoreStore = harness.restore;

  const headers = await authHeaders("doctor", "doctor-user", {
    "doctor-user": "doctor",
    "other-doctor-user": "doctor",
  });

  const created = await request("/api/availability", {
    method: "POST",
    headers,
    body: {
      ruleType: "recurring",
      clinicId: clinicId.toString(),
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "10:00",
      slotDurationMinutes: 30,
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.rule.doctorId, doctorId.toString());
  assert.equal(created.body.rule.timezone, "America/New_York");
  assert.equal(created.body.rule.isActive, true);

  // Duplicate active recurring rule with same window -> 409.
  const duplicate = await request("/api/availability", {
    method: "POST",
    headers,
    body: {
      ruleType: "recurring",
      clinicId: clinicId.toString(),
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "10:00",
      slotDurationMinutes: 30,
    },
  });
  assert.equal(duplicate.status, 409);

  // Overlapping active recurring window -> 409.
  const overlap = await request("/api/availability", {
    method: "POST",
    headers,
    body: {
      ruleType: "recurring",
      clinicId: clinicId.toString(),
      dayOfWeek: 1,
      startTime: "09:30",
      endTime: "10:30",
      slotDurationMinutes: 30,
    },
  });
  assert.equal(overlap.status, 409);

  // Unassigned clinic -> 404.
  const unassigned = await request("/api/availability", {
    method: "POST",
    headers,
    body: {
      ruleType: "recurring",
      clinicId: otherClinicId.toString(),
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "10:00",
      slotDurationMinutes: 30,
    },
  });
  assert.equal(unassigned.status, 404);

  // Another doctor cannot GET/PATCH/DELETE the first doctor's rule.
  const otherHeaders = await authHeaders("doctor", "other-doctor-user", {
    "doctor-user": "doctor",
    "other-doctor-user": "doctor",
  });
  assert.equal(
    (await request(`/api/availability/${created.body.rule.id}`, { headers: otherHeaders })).status,
    404,
  );
  assert.equal(
    (
      await request(`/api/availability/${created.body.rule.id}`, {
        method: "PATCH",
        headers: otherHeaders,
        body: { isActive: false },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await request(`/api/availability/${created.body.rule.id}`, {
        method: "DELETE",
        headers: otherHeaders,
      })
    ).status,
    404,
  );

  // Owner can deactivate and clear optional fields, then delete.
  const patched = await request(`/api/availability/${created.body.rule.id}`, {
    method: "PATCH",
    headers,
    body: { isActive: false },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.rule.isActive, false);
  assert.equal(patched.body.rule.validUntil, null);

  assert.equal(
    (
      await request(`/api/availability/${created.body.rule.id}`, {
        method: "DELETE",
        headers,
      })
    ).status,
    204,
  );
  assert.equal(harness.store.rules.length, 0);
});

test("admins manage any doctor's availability and exception rules", async () => {
  const harness = installStage07Store({
    clinics: [makeClinicDoc()],
    departments: [makeDepartmentDoc()],
    doctors: [makeDoctorDoc(), makeDoctorDoc({ _id: otherDoctorId, userId: "other-doctor-user" })],
    rules: [],
  });
  restoreStore = harness.restore;

  const adminHeaders = await authHeaders("admin", "admin-user", {
    "admin-user": "admin",
    "doctor-user": "doctor",
    "other-doctor-user": "doctor",
  });

  const leave = await request(`/api/availability/doctors/${otherDoctorId.toString()}`, {
    method: "POST",
    headers: adminHeaders,
    body: {
      ruleType: "exception",
      exceptionType: "leave",
      clinicId: clinicId.toString(),
      date: MONDAY,
      reason: "Annual leave",
    },
  });
  assert.equal(leave.status, 201);
  assert.equal(leave.body.rule.doctorId, otherDoctorId.toString());
  assert.equal(leave.body.rule.exceptionType, "leave");
  assert.equal(leave.body.rule.timezone, "UTC");

  const listed = await request(
    `/api/availability/doctors/${otherDoctorId.toString()}`,
    { headers: adminHeaders },
  );
  assert.equal(listed.status, 200);
  assert.equal(listed.body.rules.length, 1);

  // Patching ruleType clears fields from the previous shape.
  const converted = await request(`/api/availability/${leave.body.rule.id}`, {
    method: "PATCH",
    headers: adminHeaders,
    body: {
      ruleType: "exception",
      exceptionType: "blocked_slots",
      startTime: "09:00",
      endTime: "10:00",
    },
  });
  assert.equal(converted.status, 200);
  assert.equal(converted.body.rule.exceptionType, "blocked_slots");
  assert.equal(converted.body.rule.startTime, "09:00");
  assert.equal(converted.body.rule.reason, "Annual leave");
});

test("slot generation enforces active assignment, canonical role, and occupancy", async () => {
  const harness = installStage07Store({
    clinics: [makeClinicDoc(), makeClinicDoc({ _id: otherClinicId, name: "Second Clinic" })],
    departments: [makeDepartmentDoc()],
    doctors: [makeDoctorDoc()],
    rules: [
      makeRuleDoc({
        _id: ruleId,
        dayOfWeek: getLocalDayOfWeek(MONDAY),
        startTime: "09:00",
        endTime: "10:00",
        slotDurationMinutes: 30,
      }),
    ],
    appointments: [
      {
        _id: new Types.ObjectId("507f1f77bcf86cd799439043"),
        slotKey: `${doctorId.toString()}:${MONDAY}T09:00:00.000Z:30`,
        patientUserId: "patient-1",
        doctorId,
        clinicId,
        departmentId,
        startAt: new Date(`${MONDAY}T09:00:00.000Z`),
        endAt: new Date(`${MONDAY}T09:30:00.000Z`),
        slotDurationMinutes: 30,
        timezone: "UTC",
        status: "confirmed",
        fee: { minor: 10000, currency: "USD" },
        statusHistory: [
          {
            to: "pending",
            changedAt: new Date("2026-12-01T00:00:00.000Z"),
            changedByUserId: "patient-1",
            reason: "booking_created",
          },
        ],
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
        updatedAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ],
  });
  restoreStore = harness.restore;

  const headers = await authHeaders("patient", "patient-1", {
    "patient-1": "patient",
    "doctor-user": "doctor",
  });
  const path = `/api/availability/doctors/${doctorId.toString()}/slots?clinicId=${clinicId.toString()}&departmentId=${departmentId.toString()}&from=${MONDAY}&to=${MONDAY}`;

  const slots = await request(path, { headers });
  assert.equal(slots.status, 200);
  assert.deepEqual(
    slots.body.slots.map((slot: { localTime: string }) => slot.localTime),
    ["09:30"],
  );

  // No active assignment for other clinic -> 404.
  const unassigned = await request(
    `/api/availability/doctors/${doctorId.toString()}/slots?clinicId=${otherClinicId.toString()}&departmentId=${departmentId.toString()}&from=${MONDAY}&to=${MONDAY}`,
    { headers },
  );
  assert.equal(unassigned.status, 404);

  // Unauthenticated -> 401.
  assert.equal((await request(path)).status, 401);

  // Canonical role change invalidates the Doctor profile's scheduling authority.
  const demotedHeaders = await authHeaders("admin", "admin-user", {
    "admin-user": "admin",
    "doctor-user": "patient",
  });
  const demoted = await request(path, { headers: demotedHeaders });
  assert.equal(demoted.status, 409);
});
