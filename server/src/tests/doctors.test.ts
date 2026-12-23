import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { createApp } from "../app";
import { resetAuthInstanceForTests, setAuthInstanceForTests } from "../config/auth";
import { resetJwksCacheForTests } from "../middleware/authenticate";
import { ClinicModel } from "../models/clinic.model";
import { DepartmentModel } from "../models/department.model";
import { DoctorModel } from "../models/doctor.model";
import { UserProfileModel } from "../models/userProfile.model";
import {
  parseDoctorCreateBody,
  parseDoctorPatchBody,
} from "../modules/doctors/doctor.validation";
import { requireActiveDoctorProfileByUserId } from "../modules/doctors/doctor.service";

const issuer = "http://localhost:4000";
const audience = "http://localhost:4000";
const clinicId = "507f1f77bcf86cd799439011";
const deptId = "507f1f77bcf86cd799439021";
const doctorId = "507f1f77bcf86cd799439031";

function setDbReady(ready: boolean) {
  (mongoose.connection as unknown as { readyState: number }).readyState = ready ? 1 : 0;
}

async function makeJwks() {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-kid";
  publicJwk.alg = "EdDSA";
  return { privateKey, jwks: { keys: [publicJwk] } };
}

async function signToken(privateKey: CryptoKey, payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "EdDSA", kid: "test-kid" })
    .setSubject(String(payload.sub ?? "user-1"))
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(privateKey);
}

function setAuthWithRole(
  jwks: unknown,
  role: unknown,
  options: {
    findUserById?: (id: string) => Promise<unknown> | unknown;
    updateUser?: (id: string, data: unknown) => Promise<unknown> | unknown;
  } = {},
) {
  setAuthInstanceForTests({
    api: { getJwks: async () => jwks },
    $context: Promise.resolve({
      internalAdapter: {
        findUserById:
          options.findUserById ??
          (async () => ({ id: "user-1", email: "a@example.com", name: "Alice", role })),
        updateUser: options.updateUser ?? (async () => ({ id: "target-user", role: "doctor" })),
      },
    }),
  });
}

function mockProfileAssociation() {
  mock.method(UserProfileModel, "findOne", () => ({
    select: () => ({ lean: async () => ({ _id: "profile-id" }) }),
  }));
}

async function authHeaders(role: "admin" | "patient" = "admin") {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithRole(jwks, role);
  mockProfileAssociation();
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role, name: "Alice" });
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

function makeDoctorDoc(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-23T00:00:00.000Z");
  return {
    _id: { toString: () => doctorId },
    userId: "target-user",
    licenseNumber: "LIC-123",
    licenseCountry: "US",
    clinicAssignments: [
      {
        clinicId: { toString: () => clinicId },
        departmentIds: [{ toString: () => deptId }],
        primary: true,
        isActive: true,
        effectiveFrom: undefined,
        effectiveTo: undefined,
      },
    ],
    qualifications: [{ degree: "MD", institution: "Med U", year: 2020 }],
    bio: "Cardiologist",
    yearsOfExperience: 5,
    consultationFee: { minor: 10000, currency: "USD" },
    slotDurationMinutes: 30,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function validCreateBody() {
  return {
    targetUserId: "target-user",
    licenseNumber: "LIC-123",
    licenseCountry: "us",
    clinicAssignments: [
      {
        clinicId,
        departmentIds: [deptId],
        primary: true,
        isActive: true,
      },
    ],
    qualifications: [{ degree: "MD", institution: "Med U", year: 2020 }],
    bio: "Cardiologist",
    yearsOfExperience: 5,
    consultationFee: { minor: 10000, currency: "usd" },
    slotDurationMinutes: 30,
  };
}

async function startApp(): Promise<{ server: Server; baseUrl: string }> {
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

beforeEach(() => {
  resetJwksCacheForTests();
  resetAuthInstanceForTests();
  mock.restoreAll();
  setDbReady(true);
});

afterEach(() => {
  setDbReady(false);
  resetAuthInstanceForTests();
  mock.restoreAll();
});

test("parseDoctorCreateBody validates and normalizes valid input", () => {
  const parsed = parseDoctorCreateBody(validCreateBody());
  assert.equal(parsed.targetUserId, "target-user");
  assert.equal(parsed.licenseCountry, "US");
  assert.equal(parsed.consultationFee.currency, "USD");
  assert.equal(parsed.clinicAssignments[0].clinicId, clinicId);
});

test("parseDoctorCreateBody rejects unknown fields and invalid assignments", () => {
  assert.throws(() => parseDoctorCreateBody({ ...validCreateBody(), role: "doctor" }), /not allowed/);
  assert.throws(
    () =>
      parseDoctorCreateBody({
        ...validCreateBody(),
        clinicAssignments: [
          { clinicId, departmentIds: [deptId], primary: true, isActive: true },
          { clinicId, departmentIds: [deptId], primary: false, isActive: true },
        ],
      }),
    /duplicate clinicId/,
  );
  assert.throws(
    () =>
      parseDoctorCreateBody({
        ...validCreateBody(),
        clinicAssignments: [
          { clinicId, departmentIds: [deptId], primary: true, isActive: true },
          { clinicId: "507f1f77bcf86cd799439099", departmentIds: [deptId], primary: true, isActive: true },
        ],
      }),
    /at most one active primary/,
  );
});

test("parseDoctorPatchBody rejects empty body and unknown fields", () => {
  assert.throws(() => parseDoctorPatchBody({}), /at least one field/);
  assert.throws(() => parseDoctorPatchBody({ userId: "x" }), /not allowed/);
});

test("doctor routes require authentication", async () => {
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`);
    assert.equal(res.status, 401);
  } finally {
    await closeServer(server);
  }
});

test("doctor routes require admin role", async () => {
  const headers = await authHeaders("patient");
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, { headers });
    assert.equal(res.status, 403);
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors creates doctor profile then promotes role", async () => {
  const { privateKey, jwks } = await makeJwks();
  let targetRole: unknown = "patient";
  const updateUser = mock.fn(async (_id: string, data: unknown) => {
    const role = (data as { role?: unknown } | null)?.role;
    if (typeof role === "string") targetRole = role;
    return { id: "target-user", role: targetRole };
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: targetRole };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();

  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  const create = mock.method(DoctorModel, "create", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.doctor.userId, "target-user");
    assert.equal(body.promoted, true);
    assert.equal(create.mock.calls.length, 1);
    assert.equal(updateUser.mock.calls.length, 1);
    assert.deepEqual(updateUser.mock.calls[0].arguments, ["target-user", { role: "doctor" }]);
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors rejects existing profile + patient role without auto-promotion", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => ({ id: "target-user", role: "doctor" }));
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: "patient" };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => makeDoctorDoc());
  const create = mock.method(DoctorModel, "create", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.error.message, /retry promotion/i);
    assert.equal(create.mock.calls.length, 0);
    assert.equal(updateUser.mock.calls.length, 0);
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors compensates by deleting created profile when role promotion fails", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => {
    throw new Error("boom");
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: "patient" };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DoctorModel, "create", async () => makeDoctorDoc());
  const deleteOne = mock.method(DoctorModel, "deleteOne", async () => ({ deletedCount: 1 }));

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 503);
    assert.equal(deleteOne.mock.calls.length, 1);
  } finally {
    await closeServer(server);
  }
});

test("retry promotion is explicit and idempotent", async () => {
  const { privateKey, jwks } = await makeJwks();
  let targetRole: unknown = "patient";
  const updateUser = mock.fn(async (_id: string, data: unknown) => {
    const role = (data as { role?: unknown } | null)?.role;
    if (typeof role === "string") targetRole = role;
    return { id: "target-user", role: targetRole };
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: targetRole };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findById", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors/${doctorId}/onboarding/retry-promotion`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.promoted, true);
    assert.equal(updateUser.mock.calls.length, 1);
  } finally {
    await closeServer(server);
  }
});

test("retry promotion is no-op when role is already doctor and rejects clinic_admin target", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => ({ id: "target-user", role: "doctor" }));
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: "doctor" };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findById", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const ok = await fetch(`${baseUrl}/api/doctors/${doctorId}/onboarding/retry-promotion`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(ok.status, 200);
    const okBody = await ok.json();
    assert.equal(okBody.promoted, false);
    assert.equal(updateUser.mock.calls.length, 0);

    // now clinic_admin should be rejected
    (findUserById as unknown as { mock: { mockImplementation: (fn: (id: string) => Promise<unknown>) => void } }).mock.mockImplementation(async (id: string) => {
      if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
      if (id === "target-user") return { id: "target-user", role: "clinic_admin" };
      return null;
    });
    const bad = await fetch(`${baseUrl}/api/doctors/${doctorId}/onboarding/retry-promotion`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(bad.status, 409);
  } finally {
    await closeServer(server);
  }
});

test("GET /api/doctors returns paginated list for admin", async () => {
  const headers = await authHeaders("admin");
  const find = mock.method(DoctorModel, "find", () => ({
    sort: () => ({ skip: () => ({ limit: () => Promise.resolve([makeDoctorDoc()]) }) }),
  }));
  const count = mock.method(DoctorModel, "countDocuments", async () => 1);
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors?page=1&limit=10`, { headers });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.doctors.length, 1);
    assert.equal(body.pagination.total, 1);
    assert.deepEqual(find.mock.calls[0].arguments[0], { isActive: true });
    assert.deepEqual(count.mock.calls[0].arguments[0], { isActive: true });
  } finally {
    await closeServer(server);
  }
});

test("PATCH /api/doctors/:doctorId validates assignments and deactivates without role mutation", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => ({ id: "target-user", role: "patient" }));
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();

  mock.method(DoctorModel, "findById", async () => makeDoctorDoc());
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  const findByIdAndUpdate = mock.method(DoctorModel, "findByIdAndUpdate", async () => makeDoctorDoc({ isActive: false, bio: "Updated" }));

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const bad = await fetch(`${baseUrl}/api/doctors/${doctorId}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "patient" }),
    });
    assert.equal(bad.status, 400);

    const res = await fetch(`${baseUrl}/api/doctors/${doctorId}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ isActive: false, bio: "Updated" }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.doctor.isActive, false);
    assert.equal(updateUser.mock.calls.length, 0); // deactivation must not change roles
    assert.equal(findByIdAndUpdate.mock.calls.length, 1);
  } finally {
    await closeServer(server);
  }
});

test("create rejects cross-clinic department assignment", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => ({ id: "target-user", role: "doctor" }));
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: "patient" };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({
    select: () => ({
      lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => "507f1f77bcf86cd799439099" }, isActive: true }],
    }),
  }));
  mock.method(DoctorModel, "create", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error.message, /same clinic/);
    assert.equal(updateUser.mock.calls.length, 0);
  } finally {
    await closeServer(server);
  }
});

test("requireActiveDoctorProfileByUserId enforces canonical doctor role and active profile", async () => {
  resetJwksCacheForTests();
  resetAuthInstanceForTests();
  mock.restoreAll();
  setDbReady(true);

  // doctor role + active profile => allowed
  setAuthInstanceForTests({
    $context: Promise.resolve({
      internalAdapter: { findUserById: async () => ({ id: "target-user", role: "doctor" }) },
    }),
  });
  const m1 = mock.method(DoctorModel, "findOne", async () => makeDoctorDoc({ isActive: true }));
  const doc = await requireActiveDoctorProfileByUserId("target-user");
  assert.equal(String((doc as unknown as { userId: string }).userId), "target-user");
  m1.mock.restore();

  // active profile but non-doctor role => denied
  setAuthInstanceForTests({
    $context: Promise.resolve({
      internalAdapter: { findUserById: async () => ({ id: "target-user", role: "patient" }) },
    }),
  });
  const m2 = mock.method(DoctorModel, "findOne", async () => makeDoctorDoc({ isActive: true }));
  await assert.rejects(
    () => requireActiveDoctorProfileByUserId("target-user"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 403,
  );
  m2.mock.restore();

  // doctor role but missing/inactive profile => denied
  setAuthInstanceForTests({
    $context: Promise.resolve({
      internalAdapter: { findUserById: async () => ({ id: "target-user", role: "doctor" }) },
    }),
  });
  const m3 = mock.method(DoctorModel, "findOne", async () => null);
  await assert.rejects(
    () => requireActiveDoctorProfileByUserId("target-user"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 403,
  );
  m3.mock.restore();
});

test("POST /api/doctors preserves profile when promotion throws but role is already doctor (ambiguous outcome)", async () => {
  const { privateKey, jwks } = await makeJwks();
  let targetRole: unknown = "patient";
  const updateUser = mock.fn(async () => {
    // Simulate ambiguous outcome: role becomes doctor but caller sees an error.
    targetRole = "doctor";
    throw new Error("transient");
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: targetRole };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DoctorModel, "create", async () => makeDoctorDoc());
  const deleteOne = mock.method(DoctorModel, "deleteOne", async () => ({ deletedCount: 1 }));

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error.message, /ambiguous/i);
    assert.equal(deleteOne.mock.calls.length, 0); // profile preserved
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors preserves profile and returns 503 when role re-read fails after promotion error", async () => {
  const { privateKey, jwks } = await makeJwks();
  const targetRole: unknown = "patient";
  let findTargetCalls = 0;
  const updateUser = mock.fn(async () => {
    throw new Error("promotion failed");
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") {
      findTargetCalls += 1;
      // 1st call: initial onboarding check; 2nd: post-promotion failure role re-read
      if (findTargetCalls >= 2) throw new Error("db unavailable");
      return { id: "target-user", role: targetRole };
    }
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DoctorModel, "create", async () => makeDoctorDoc());
  const deleteOne = mock.method(DoctorModel, "deleteOne", async () => ({ deletedCount: 1 }));

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error.message, /ambiguous/i);
    assert.equal(deleteOne.mock.calls.length, 0);
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors maps duplicate-key errors safely for userId and license conflicts", async () => {
  const { privateKey, jwks } = await makeJwks();
  let targetRole: unknown = "patient";
  const updateUser = mock.fn(async (_id: string, data: unknown) => {
    const role = (data as { role?: unknown } | null)?.role;
    if (typeof role === "string") targetRole = role;
    return { id: "target-user", role: targetRole };
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: targetRole };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));

  const create = mock.method(DoctorModel, "create", async () => {
    const err = Object.assign(new Error("dup"), { code: 11000, keyPattern: { userId: 1 } });
    throw err;
  });

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.error.message, /retry promotion/i);
    assert.equal(updateUser.mock.calls.length, 0);

    create.mock.mockImplementation(async () => {
      const err = Object.assign(new Error("dup"), { code: 11000, keyPattern: { licenseNumber: 1, licenseCountry: 1 } });
      throw err;
    });
    const res2 = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res2.status, 409);
    const body2 = await res2.json();
    assert.match(body2.error.message, /license already exists/i);
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors handles compensation failure safely (still 503, no role grant)", async () => {
  const { privateKey, jwks } = await makeJwks();
  const targetRole: unknown = "patient";
  const updateUser = mock.fn(async () => {
    throw new Error("promotion failed");
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: targetRole };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DoctorModel, "create", async () => makeDoctorDoc());
  const deleteOne = mock.method(DoctorModel, "deleteOne", async () => {
    throw new Error("delete failed");
  });

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(res.status, 503);
    assert.equal(deleteOne.mock.calls.length, 1);
    // role was never changed to doctor
    assert.equal(targetRole, "patient");
  } finally {
    await closeServer(server);
  }
});

test("POST /api/doctors rejects missing target user and non-promotable roles", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => ({ id: "target-user", role: "doctor" }));
  let targetUser: unknown = null;
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return targetUser;
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findOne", async () => null);
  mock.method(ClinicModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DepartmentModel, "find", () => ({ select: () => ({ lean: async () => [{ _id: { toString: () => deptId }, clinicId: { toString: () => clinicId }, isActive: true }] }) }));
  mock.method(DoctorModel, "create", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const missing = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(missing.status, 404);

    targetUser = { id: "target-user", role: "admin" };
    const adminTarget = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(adminTarget.status, 409);

    targetUser = { id: "target-user", role: "doctor" };
    const doctorTarget = await fetch(`${baseUrl}/api/doctors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(validCreateBody()),
    });
    assert.equal(doctorTarget.status, 409);
    assert.equal(updateUser.mock.calls.length, 0);
  } finally {
    await closeServer(server);
  }
});

test("retry promotion returns 503 on promotion failure and on post-promotion verification failure", async () => {
  const { privateKey, jwks } = await makeJwks();
  let targetRole: unknown = "patient";
  const updateUser = mock.fn(async () => {
    throw new Error("boom");
  });
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return { id: "target-user", role: targetRole };
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findById", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const fail = await fetch(`${baseUrl}/api/doctors/${doctorId}/onboarding/retry-promotion`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(fail.status, 503);

    // post-promotion verification failure: updateUser "succeeds" but role remains patient
    (updateUser.mock as unknown as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(
      async () => ({ id: "target-user", role: "patient" }),
    );
    targetRole = "patient";
    const verifyFail = await fetch(`${baseUrl}/api/doctors/${doctorId}/onboarding/retry-promotion`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(verifyFail.status, 503);
    const body = await verifyFail.json();
    assert.match(body.error.message, /confirm doctor role promotion|retry/i);
  } finally {
    await closeServer(server);
  }
});

test("retry promotion returns 404 when target user is missing", async () => {
  const { privateKey, jwks } = await makeJwks();
  const updateUser = mock.fn(async () => ({ id: "target-user", role: "doctor" }));
  const findUserById = mock.fn(async (id: string) => {
    if (id === "user-1") return { id: "user-1", email: "a@example.com", name: "Alice", role: "admin" };
    if (id === "target-user") return null;
    return null;
  });
  setAuthWithRole(jwks, "admin", { findUserById, updateUser });
  mockProfileAssociation();
  mock.method(DoctorModel, "findById", async () => makeDoctorDoc());

  const token = await signToken(privateKey, { sub: "user-1", role: "admin", email: "a@example.com", name: "Alice" });
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/doctors/${doctorId}/onboarding/retry-promotion`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 404);
    assert.equal(updateUser.mock.calls.length, 0);
  } finally {
    await closeServer(server);
  }
});
