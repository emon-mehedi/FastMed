import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { Types } from "mongoose";
import {
  appointmentId,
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
  otherAppointmentId,
  otherClinicId,
  otherDepartmentId,
  otherDoctorId,
  resetTestEnvironment,
  startApp,
} from "./stage07-helpers";
import { buildSlotKey, getLocalDayOfWeek } from "../modules/availability/slotGeneration";
import {
  parseBookingBody,
  parseCancelBody,
  parseRescheduleBody,
  parseStatusBody,
} from "../modules/appointments/appointment.validation";
import {
  APPOINTMENT_HOLD_EXPIRED_REASON,
  expireExpiredHolds,
} from "../modules/appointments/holdExpiry";
import { assertTransitionAllowed } from "../modules/appointments/appointment.transitions";

const MONDAY = "2027-01-04";
const SLOT_09 = new Date(`${MONDAY}T09:00:00.000Z`);
const SLOT_0930 = new Date(`${MONDAY}T09:30:00.000Z`);
const SLOT_10 = new Date(`${MONDAY}T10:00:00.000Z`);
const FUTURE = new Date("2027-01-01T00:00:00.000Z");

function makeAppointmentDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const startAt = (overrides.startAt as Date | undefined) ?? SLOT_09;
  const slotDurationMinutes = (overrides.slotDurationMinutes as number | undefined) ?? 30;
  const endAt = new Date(startAt.getTime() + slotDurationMinutes * 60_000);
  const status = (overrides.status as string | undefined) ?? "pending";
  const doc: Record<string, unknown> = {
    _id: appointmentId,
    slotKey: buildSlotKey(doctorId.toString(), startAt, slotDurationMinutes),
    patientUserId: "patient-1",
    doctorId,
    clinicId,
    departmentId,
    startAt,
    endAt,
    slotDurationMinutes,
    timezone: "UTC",
    status,
    fee: { minor: 10000, currency: "USD" },
    statusHistory: [
      {
        to: "pending",
        changedAt: FUTURE,
        changedByUserId: "patient-1",
        reason: "booking_created",
      },
    ],
    createdAt: FUTURE,
    updatedAt: FUTURE,
    ...overrides,
  };
  if (status === "pending" && !("holdExpiresAt" in overrides)) {
    doc.holdExpiresAt = new Date("2026-12-31T12:00:00.000Z");
  }
  if (status === "cancelled" && !("cancellation" in overrides)) {
    doc.cancellation = {
      cancelledAt: new Date("2026-12-30T00:00:00.000Z"),
      cancelledByUserId: "patient-1",
      reason: "patient_requested",
    };
    doc.statusHistory = [
      ...(doc.statusHistory as unknown[]),
      {
        from: "pending",
        to: "cancelled",
        changedAt: new Date("2026-12-30T00:00:00.000Z"),
        changedByUserId: "patient-1",
        reason: "patient_requested",
      },
    ];
  }
  return doc;
}

function cancellationOf(doc?: Record<string, unknown>): Record<string, unknown> | undefined {
  return doc?.cancellation as Record<string, unknown> | undefined;
}

function historyOf(doc?: Record<string, unknown>): unknown[] | undefined {
  return doc?.statusHistory as unknown[] | undefined;
}

function standardStore(overrides: {
  doctors?: Record<string, unknown>[];
  rules?: Record<string, unknown>[];
  appointments?: Record<string, unknown>[];
  clinics?: Record<string, unknown>[];
} = {}) {
  return installStage07Store({
    clinics: overrides.clinics ?? [makeClinicDoc()],
    departments: [makeDepartmentDoc(), makeDepartmentDoc({ _id: otherDepartmentId, name: "Neurology" })],
    doctors: overrides.doctors ?? [
      makeDoctorDoc(),
      makeDoctorDoc({ _id: otherDoctorId, userId: "other-doctor-user" }),
    ],
    rules: overrides.rules ?? [
      makeRuleDoc({
        _id: new Types.ObjectId("507f1f77bcf86cd799439051"),
        dayOfWeek: getLocalDayOfWeek(MONDAY),
        startTime: "09:00",
        endTime: "10:00",
        slotDurationMinutes: 30,
      }),
    ],
    appointments: overrides.appointments ?? [],
  });
}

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

test("appointment request validation rejects client-supplied ownership, price, key, duration, and status", () => {
  assert.throws(
    () =>
      parseBookingBody({
        doctorId: doctorId.toString(),
        clinicId: clinicId.toString(),
        departmentId: departmentId.toString(),
        startAt: SLOT_09.toISOString(),
        fee: { minor: 1, currency: "USD" },
      }),
    /fee is not allowed/,
  );
  assert.throws(
    () =>
      parseBookingBody({
        doctorId: doctorId.toString(),
        clinicId: clinicId.toString(),
        departmentId: departmentId.toString(),
        startAt: SLOT_09.toISOString(),
        slotKey: "forged",
      }),
    /slotKey is not allowed/,
  );
  assert.throws(
    () =>
      parseBookingBody({
        doctorId: doctorId.toString(),
        clinicId: clinicId.toString(),
        departmentId: departmentId.toString(),
        startAt: SLOT_09.toISOString(),
        status: "confirmed",
        slotDurationMinutes: 120,
        patientUserId: "attacker",
        holdExpiresAt: "2099-01-01T00:00:00.000Z",
        timezone: "Asia/Tokyo",
      }),
    /status is not allowed/,
  );
  assert.throws(
    () =>
      parseBookingBody({
        doctorId: doctorId.toString(),
        clinicId: clinicId.toString(),
        departmentId: departmentId.toString(),
        startAt: "2027-01-04",
      }),
    /ISO 8601 date-time/,
  );
  assert.throws(() => parseRescheduleBody({ startAt: SLOT_09.toISOString(), status: "confirmed" }), /status is not allowed/);
  assert.throws(() => parseCancelBody({ status: "cancelled" }), /status is not allowed/);
  assert.throws(() => parseStatusBody({ status: "confirmed", fee: { minor: 1 } }), /fee is not allowed/);
});

test("booking regenerates slots, derives trusted fee/key/duration, and maps duplicate key to 409", async () => {
  const harness = standardStore({
    doctors: [makeDoctorDoc({ consultationFee: { minor: 15050, currency: "USD" } })],
  });
  restoreStore = harness.restore;

  const headers = await authHeaders("patient", "patient-1", {
    "patient-1": "patient",
    "doctor-user": "doctor",
    "other-doctor-user": "doctor",
  });

  const booked = await request("/api/appointments", {
    method: "POST",
    headers,
    body: {
      doctorId: doctorId.toString(),
      clinicId: clinicId.toString(),
      departmentId: departmentId.toString(),
      startAt: SLOT_09.toISOString(),
      reasonForVisit: "Chest discomfort",
      consultationMode: "video",
      fee: { minor: 1, currency: "USD" },
    },
  });
  // fee is rejected by strict validation, so retry without it.
  assert.equal(booked.status, 400);

  const validBooking = await request("/api/appointments", {
    method: "POST",
    headers,
    body: {
      doctorId: doctorId.toString(),
      clinicId: clinicId.toString(),
      departmentId: departmentId.toString(),
      startAt: SLOT_09.toISOString(),
      reasonForVisit: "Chest discomfort",
      consultationMode: "video",
    },
  });
  assert.equal(validBooking.status, 201);
  const appointment = validBooking.body.appointment;
  assert.equal(appointment.status, "pending");
  assert.equal(appointment.patientUserId, "patient-1");
  assert.equal(appointment.slotKey, buildSlotKey(doctorId.toString(), SLOT_09, 30));
  assert.equal(appointment.slotDurationMinutes, 30);
  assert.equal(appointment.timezone, "UTC");
  assert.equal(appointment.fee.minor, 15050);
  assert.equal(appointment.fee.currency, "USD");
  assert.ok(new Date(appointment.holdExpiresAt) > new Date());
  assert.equal(appointment.statusHistory.length, 1);
  assert.equal(appointment.statusHistory[0].reason, "booking_created");
  assert.equal(appointment.statusHistory[0].changedByUserId, "patient-1");

  // Same slot cannot be double-booked -> 409 via duplicate slotKey.
  const conflict = await request("/api/appointments", {
    method: "POST",
    headers,
    body: {
      doctorId: doctorId.toString(),
      clinicId: clinicId.toString(),
      departmentId: departmentId.toString(),
      startAt: SLOT_09.toISOString(),
    },
  });
  assert.equal(conflict.status, 409);
  assert.equal(harness.store.appointments.length, 1);

  // Non-generated slot -> 409.
  const unavailable = await request("/api/appointments", {
    method: "POST",
    headers,
    body: {
      doctorId: doctorId.toString(),
      clinicId: clinicId.toString(),
      departmentId: departmentId.toString(),
      startAt: new Date(`${MONDAY}T15:00:00.000Z`).toISOString(),
    },
  });
  assert.equal(unavailable.status, 409);

  // Clinic not in active assignment -> 404.
  const unassigned = await request("/api/appointments", {
    method: "POST",
    headers,
    body: {
      doctorId: doctorId.toString(),
      clinicId: otherClinicId.toString(),
      departmentId: departmentId.toString(),
      startAt: SLOT_0930.toISOString(),
    },
  });
  assert.equal(unassigned.status, 404);
});

test("booking cancels an expired hold for the same slot before creating the replacement", async () => {
  const expiredHold = makeAppointmentDoc({
    _id: otherAppointmentId,
    holdExpiresAt: new Date("2026-12-01T00:00:00.000Z"),
    statusHistory: [
      {
        to: "pending",
        changedAt: FUTURE,
        changedByUserId: "patient-old",
        reason: "booking_created",
      },
    ],
    patientUserId: "patient-old",
  });
  const harness = standardStore({ appointments: [expiredHold] });
  restoreStore = harness.restore;

  const headers = await authHeaders("patient", "patient-1", {
    "patient-1": "patient",
    "doctor-user": "doctor",
  });

  const booked = await request("/api/appointments", {
    method: "POST",
    headers,
    body: {
      doctorId: doctorId.toString(),
      clinicId: clinicId.toString(),
      departmentId: departmentId.toString(),
      startAt: SLOT_09.toISOString(),
    },
  });
  assert.equal(booked.status, 201);
  assert.equal(harness.store.appointments.length, 2);
  const old = harness.store.appointments.find(
    (doc) => String(doc._id) === otherAppointmentId.toString(),
  );
  assert.equal(old?.status, "cancelled");
  assert.equal(cancellationOf(old)?.reason, APPOINTMENT_HOLD_EXPIRED_REASON);
  assert.equal(cancellationOf(old)?.cancelledByUserId, "system");
  assert.equal(old?.holdExpiresAt, undefined);
});

test("listing and detail enforce patient, doctor, clinic-scope, and admin authorization", async () => {
  const own = makeAppointmentDoc();
  const second = makeAppointmentDoc({
    _id: otherAppointmentId,
    slotKey: buildSlotKey(doctorId.toString(), SLOT_0930, 30),
    startAt: SLOT_0930,
    endAt: SLOT_10,
    patientUserId: "patient-2",
  });
  const differentClinic = makeAppointmentDoc({
    _id: new Types.ObjectId("507f1f77bcf86cd799439044"),
    slotKey: buildSlotKey(doctorId.toString(), SLOT_10, 30),
    startAt: SLOT_10,
    endAt: new Date(`${MONDAY}T10:30:00.000Z`),
    clinicId: otherClinicId,
    departmentId: otherDepartmentId,
    patientUserId: "patient-3",
  });
  const harness = standardStore({
    clinics: [makeClinicDoc(), makeClinicDoc({ _id: otherClinicId, name: "Second Clinic" })],
    appointments: [own, second, differentClinic],
  });
  restoreStore = harness.restore;

  const roles = {
    "patient-1": "patient",
    "patient-2": "patient",
    "doctor-user": "doctor",
    "admin-user": "admin",
    "clinic-admin-user": "clinic_admin",
  };

  const patient1 = await authHeaders("patient", "patient-1", roles);
  const patient1List = await request("/api/appointments", { headers: patient1 });
  assert.equal(patient1List.status, 200);
  assert.equal(patient1List.body.pagination.total, 1);
  assert.equal(patient1List.body.appointments[0].id, appointmentId.toString());
  assert.equal((await request(`/api/appointments/${otherAppointmentId}`, { headers: patient1 })).status, 404);

  const doctor = await authHeaders("doctor", "doctor-user", roles);
  const doctorList = await request("/api/appointments", { headers: doctor });
  assert.equal(doctorList.status, 200);
  // Only the doctor's active clinic assignment, never otherClinicId.
  assert.equal(doctorList.body.pagination.total, 2);
  assert.equal(
    (await request(`/api/appointments/${differentClinic._id}`, { headers: doctor })).status,
    404,
  );
  assert.equal(
    (await request(`/api/appointments?clinicId=${otherClinicId}`, { headers: doctor })).status,
    403,
  );

  const admin = await authHeaders("admin", "admin-user", roles);
  const adminList = await request("/api/appointments", { headers: admin });
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.pagination.total, 3);

  const clinicAdmin = await authHeaders("clinic_admin", "clinic-admin-user", roles);
  assert.equal((await request("/api/appointments", { headers: clinicAdmin })).status, 403);
  assert.equal(
    (await request(`/api/appointments/${appointmentId}`, { headers: clinicAdmin })).status,
    403,
  );
});

test("status transitions and cancellation record actor/reason history and enforce role matrix", async () => {
  const harness = standardStore({
    appointments: [makeAppointmentDoc({ status: "pending" })],
  });
  restoreStore = harness.restore;

  const roles = {
    "patient-1": "patient",
    "doctor-user": "doctor",
    "admin-user": "admin",
  };
  const patient = await authHeaders("patient", "patient-1", roles);
  const doctor = await authHeaders("doctor", "doctor-user", roles);

  // Patient cannot confirm.
  assert.equal(
    (
      await request(`/api/appointments/${appointmentId}/status`, {
        method: "PATCH",
        headers: patient,
        body: { status: "confirmed" },
      })
    ).status,
    403,
  );

  // Doctor confirms, starts, completes.
  const confirmed = await request(`/api/appointments/${appointmentId}/status`, {
    method: "PATCH",
    headers: doctor,
    body: { status: "confirmed" },
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.appointment.status, "confirmed");
  assert.equal(
    confirmed.body.appointment.statusHistory.at(-1).changedByUserId,
    "doctor-user",
  );

  const started = await request(`/api/appointments/${appointmentId}/status`, {
    method: "PATCH",
    headers: doctor,
    body: { status: "in_progress" },
  });
  assert.equal(started.status, 200);

  // in_progress cannot be cancelled without an approved exception workflow.
  assert.equal(
    (
      await request(`/api/appointments/${appointmentId}/cancel`, {
        method: "POST",
        headers: patient,
        body: { reason: "Changed mind" },
      })
    ).status,
    409,
  );
  assert.throws(() => assertTransitionAllowed("in_progress", "cancelled", "patient"), /Cannot change/);

  const completed = await request(`/api/appointments/${appointmentId}/status`, {
    method: "PATCH",
    headers: doctor,
    body: { status: "completed" },
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.appointment.statusHistory.length, 4);

  // Historical statuses are terminal.
  assert.equal(
    (
      await request(`/api/appointments/${appointmentId}/cancel`, {
        method: "POST",
        headers: patient,
        body: { reason: "Too late" },
      })
    ).status,
    409,
  );

  // Patient cancels a fresh confirmed appointment with an explicit reason.
  harness.store.appointments.push(
    makeAppointmentDoc({
      _id: otherAppointmentId,
      slotKey: buildSlotKey(doctorId.toString(), SLOT_0930, 30),
      startAt: SLOT_0930,
      endAt: SLOT_10,
      status: "confirmed",
      holdExpiresAt: undefined,
      statusHistory: [
        {
          to: "pending",
          changedAt: FUTURE,
          changedByUserId: "patient-1",
          reason: "booking_created",
        },
        {
          from: "pending",
          to: "confirmed",
          changedAt: FUTURE,
          changedByUserId: "doctor-user",
          reason: "booking_confirmed",
        },
      ],
    }),
  );
  const cancelled = await request(`/api/appointments/${otherAppointmentId}/cancel`, {
    method: "POST",
    headers: patient,
    body: { reason: "Schedule conflict" },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.appointment.status, "cancelled");
  assert.equal(cancelled.body.appointment.cancellation.reason, "Schedule conflict");
  assert.equal(cancelled.body.appointment.cancellation.cancelledByUserId, "patient-1");
  assert.equal(cancelled.body.appointment.holdExpiresAt, null);
});

test("reschedule atomically cancels the old appointment and creates a new pending one", async () => {
  const harness = standardStore({
    doctors: [makeDoctorDoc({ consultationFee: { minor: 17500, currency: "USD" } })],
    appointments: [makeAppointmentDoc({ status: "confirmed", holdExpiresAt: undefined })],
  });
  restoreStore = harness.restore;

  const headers = await authHeaders("patient", "patient-1", {
    "patient-1": "patient",
    "doctor-user": "doctor",
  });

  const rescheduled = await request(`/api/appointments/${appointmentId}/reschedule`, {
    method: "POST",
    headers,
    body: { startAt: SLOT_0930.toISOString(), reason: "Doctor running late" },
  });
  assert.equal(rescheduled.status, 201);
  assert.equal(rescheduled.body.rescheduledFromAppointmentId, appointmentId.toString());
  assert.equal(rescheduled.body.appointment.status, "pending");
  assert.equal(rescheduled.body.appointment.startAt, SLOT_0930.toISOString());
  assert.equal(rescheduled.body.appointment.slotKey, buildSlotKey(doctorId.toString(), SLOT_0930, 30));
  assert.equal(rescheduled.body.appointment.fee.minor, 17500);
  assert.ok(new Date(rescheduled.body.appointment.holdExpiresAt) > new Date());

  const old = harness.store.appointments.find(
    (doc) => String(doc._id) === appointmentId.toString(),
  );
  assert.equal(old?.status, "cancelled");
  assert.equal(cancellationOf(old)?.reason, "Doctor running late");
  assert.equal(historyOf(old)?.length, 2);
  assert.equal(harness.store.appointments.length, 2);
});

test("reschedule duplicate-key failure rolls back the transaction and preserves the original", async () => {
  const harness = standardStore({
    appointments: [
      makeAppointmentDoc({ status: "confirmed", holdExpiresAt: undefined }),
      makeAppointmentDoc({
        _id: otherAppointmentId,
        slotKey: buildSlotKey(doctorId.toString(), SLOT_0930, 30),
        startAt: SLOT_0930,
        endAt: SLOT_10,
        status: "confirmed",
        holdExpiresAt: undefined,
      }),
    ],
  });
  restoreStore = harness.restore;

  const headers = await authHeaders("patient", "patient-1", {
    "patient-1": "patient",
    "doctor-user": "doctor",
  });

  // The 09:30 target slot is generated (no occupancy check before regeneration)
  // but occupied in the database, so the duplicate-key insert must roll back.
  const response = await request(`/api/appointments/${appointmentId}/reschedule`, {
    method: "POST",
    headers,
    body: { startAt: SLOT_0930.toISOString() },
  });
  assert.equal(response.status, 409);
  assert.equal(harness.store.appointments.length, 2);
  const old = harness.store.appointments.find(
    (doc) => String(doc._id) === appointmentId.toString(),
  );
  assert.equal(old?.status, "confirmed");
  assert.equal(old?.cancellation, undefined);
});

test("expireExpiredHolds is idempotent, scoped, and records a single system cancellation", async () => {
  const expired = makeAppointmentDoc({
    holdExpiresAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  const activeHold = makeAppointmentDoc({
    _id: otherAppointmentId,
    slotKey: buildSlotKey(doctorId.toString(), SLOT_0930, 30),
    startAt: SLOT_0930,
    endAt: SLOT_10,
    holdExpiresAt: new Date("2027-01-01T00:00:00.000Z"),
  });
  const harness = standardStore({ appointments: [expired, activeHold] });
  restoreStore = harness.restore;

  const now = new Date("2026-12-20T00:00:00.000Z");
  const first = await expireExpiredHolds({ now });
  assert.equal(first.expired, 1);
  assert.equal(harness.store.appointments[0].status, "cancelled");
  assert.equal(
    cancellationOf(harness.store.appointments[0])?.reason,
    APPOINTMENT_HOLD_EXPIRED_REASON,
  );
  assert.equal(cancellationOf(harness.store.appointments[0])?.cancelledByUserId, "system");
  assert.equal(harness.store.appointments[0].holdExpiresAt, undefined);
  assert.equal(harness.store.appointments[1].status, "pending");

  const second = await expireExpiredHolds({ now });
  assert.equal(second.expired, 0);
  assert.equal(historyOf(harness.store.appointments[0])?.length, 2);
});
