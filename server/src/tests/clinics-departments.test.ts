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
import { UserProfileModel } from "../models/userProfile.model";

const issuer = "http://localhost:4000";
const audience = "http://localhost:4000";

const clinicId = "507f1f77bcf86cd799439011";
const otherClinicId = "507f1f77bcf86cd799439012";
const departmentId = "507f1f77bcf86cd799439021";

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

function setAuthWithRole(jwks: unknown, role: unknown, userId = "user-1") {
  setAuthInstanceForTests({
    api: { getJwks: async () => jwks },
    $context: Promise.resolve({
      internalAdapter: {
        findUserById: async () => ({ id: userId, email: "a@example.com", name: "Alice", role }),
      },
    }),
  });
}

function makeClinicDoc(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-23T00:00:00.000Z");
  return {
    _id: { toString: () => clinicId },
    name: "FastMed Clinic",
    address: { line1: "1 Main St", city: "Boston", postalCode: "02110", countryCode: "US" },
    timezone: "America/New_York",
    phone: "+15551234567",
    email: "clinic@example.com",
    holidays: [{ date: "2026-12-25", name: "Holiday", isActive: true }],
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeDepartmentDoc(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-23T00:00:00.000Z");
  return {
    _id: { toString: () => departmentId },
    clinicId: { toString: () => clinicId },
    name: "Cardiology",
    description: "Heart care",
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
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

function mockProfileAssociation() {
  mock.method(UserProfileModel, "findOne", () => ({
    select: () => ({ lean: async () => ({ _id: "profile-id" }) }),
  }));
}

async function authHeaders(role: "admin" | "patient" = "patient") {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithRole(jwks, role);
  mockProfileAssociation();
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role, name: "Alice" });
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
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

test("clinic and department routes require authentication", async () => {
  const { server, baseUrl } = await startApp();
  try {
    const res1 = await fetch(`${baseUrl}/api/clinics`);
    const res2 = await fetch(`${baseUrl}/api/clinics/${clinicId}`);
    const res3 = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments`);
    assert.equal(res1.status, 401);
    assert.equal(res2.status, 401);
    assert.equal(res3.status, 401);
  } finally {
    await closeServer(server);
  }
});

test("clinic/department writes require admin role", async () => {
  const headers = await authHeaders("patient");
  const { server, baseUrl } = await startApp();
  try {
    const createClinic = await fetch(`${baseUrl}/api/clinics`, { method: "POST", headers, body: JSON.stringify({ name: "X", address: { line1: "1", city: "C", postalCode: "1", countryCode: "US" }, timezone: "UTC" }) });
    const patchClinic = await fetch(`${baseUrl}/api/clinics/${clinicId}`, { method: "PATCH", headers, body: JSON.stringify({ name: "X" }) });
    const createDept = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments`, { method: "POST", headers, body: JSON.stringify({ name: "Cardio" }) });
    const patchDept = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments/${departmentId}`, { method: "PATCH", headers, body: JSON.stringify({ name: "Cardio" }) });

    assert.equal(createClinic.status, 403);
    assert.equal(patchClinic.status, 403);
    assert.equal(createDept.status, 403);
    assert.equal(patchDept.status, 403);
  } finally {
    await closeServer(server);
  }
});

test("non-admin cannot request inactive records", async () => {
  const headers = await authHeaders("patient");
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics?includeInactive=true`, { headers });
    assert.equal(res.status, 403);
  } finally {
    await closeServer(server);
  }
});

test("GET /api/clinics returns paginated active clinics for authenticated user", async () => {
  const headers = await authHeaders("patient");
  const find = mock.method(ClinicModel, "find", () => ({
    sort: () => ({ skip: () => ({ limit: () => Promise.resolve([makeClinicDoc()]) }) }),
  }));
  const count = mock.method(ClinicModel, "countDocuments", async () => 1);

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics?page=1&limit=10`, { headers });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.clinics.length, 1);
    assert.equal(body.clinics[0].id, clinicId);
    assert.equal(body.pagination.total, 1);
    assert.equal(body.pagination.page, 1);
    assert.equal(body.pagination.limit, 10);
    assert.deepEqual(find.mock.calls[0].arguments[0], { isActive: true });
    assert.deepEqual(count.mock.calls[0].arguments[0], { isActive: true });
  } finally {
    await closeServer(server);
  }
});

test("admin can list inactive clinics with explicit query option", async () => {
  const headers = await authHeaders("admin");
  mock.method(ClinicModel, "find", () => ({
    sort: () => ({ skip: () => ({ limit: () => Promise.resolve([makeClinicDoc({ isActive: false })]) }) }),
  }));
  mock.method(ClinicModel, "countDocuments", async () => 1);

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics?includeInactive=true`, { headers });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.clinics[0].isActive, false);
  } finally {
    await closeServer(server);
  }
});

test("POST /api/clinics validates body and creates clinic for admin", async () => {
  const headers = await authHeaders("admin");
  const create = mock.method(ClinicModel, "create", async (doc: unknown) => makeClinicDoc(doc as Record<string, unknown>));

  const { server, baseUrl } = await startApp();
  try {
    const bad = await fetch(`${baseUrl}/api/clinics`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "X", address: { line1: "1", city: "C", postalCode: "1", countryCode: "US" }, timezone: "UTC", owner: "hack" }),
    });
    assert.equal(bad.status, 400);

    const res = await fetch(`${baseUrl}/api/clinics`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "FastMed Clinic",
        address: { line1: "1 Main St", city: "Boston", postalCode: "02110", countryCode: "us" },
        timezone: "America/New_York",
        phone: "+15551234567",
        email: "CLINIC@EXAMPLE.COM",
        holidays: [{ date: "2026-12-25", name: "Holiday", isActive: true }],
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.clinic.name, "FastMed Clinic");
    assert.equal(create.mock.calls.length, 1);
    const createdArg = create.mock.calls[0].arguments[0] as { address: { countryCode: string }; email?: string };
    assert.equal(createdArg.address.countryCode, "US");
    assert.equal(createdArg.email, "clinic@example.com");
  } finally {
    await closeServer(server);
  }
});

test("POST /api/clinics maps duplicate key to safe 409", async () => {
  const headers = await authHeaders("admin");
  mock.method(ClinicModel, "create", async () => {
    throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
  });

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "FastMed Clinic", address: { line1: "1 Main St", city: "Boston", postalCode: "02110", countryCode: "US" }, timezone: "America/New_York" }),
    });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.error.message, "A clinic with the same name, city, and country already exists.");
    assert.doesNotMatch(body.error.message, /E11000/);
  } finally {
    await closeServer(server);
  }
});

test("PATCH /api/clinics rejects invalid ids, unknown fields, and updates mutable fields", async () => {
  const headers = await authHeaders("admin");
  const findByIdAndUpdate = mock.method(ClinicModel, "findByIdAndUpdate", async () => makeClinicDoc({ name: "Updated" }));

  const { server, baseUrl } = await startApp();
  try {
    const badId = await fetch(`${baseUrl}/api/clinics/not-an-id`, { method: "PATCH", headers, body: JSON.stringify({ name: "X" }) });
    assert.equal(badId.status, 400);

    const unknownField = await fetch(`${baseUrl}/api/clinics/${clinicId}`, { method: "PATCH", headers, body: JSON.stringify({ role: "admin" }) });
    assert.equal(unknownField.status, 400);

    const badHoliday = await fetch(`${baseUrl}/api/clinics/${clinicId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ holidays: [{ date: "2026-2-1", name: "Bad", isActive: true }] }),
    });
    assert.equal(badHoliday.status, 400);

    const res = await fetch(`${baseUrl}/api/clinics/${clinicId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ name: "Updated", phone: null, holidays: [] }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.clinic.name, "Updated");
    assert.equal(findByIdAndUpdate.mock.calls.length, 1);
    const update = findByIdAndUpdate.mock.calls[0].arguments[1] as { $set?: Record<string, unknown>; $unset?: Record<string, unknown> };
    assert.equal(update.$set?.name, "Updated");
    assert.deepEqual(update.$set?.holidays, []);
    assert.equal(update.$unset?.phone, 1);
  } finally {
    await closeServer(server);
  }
});

test("GET /api/clinics/:clinicId returns 404 for missing or inactive clinic to non-admin", async () => {
  const headers = await authHeaders("patient");
  mock.method(ClinicModel, "findById", async () => makeClinicDoc({ isActive: false }));

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics/${clinicId}`, { headers });
    assert.equal(res.status, 404);
  } finally {
    await closeServer(server);
  }
});

test("department endpoints enforce clinic existence and clinic-department relationship", async () => {
  const headers = await authHeaders("admin");

  // Clinic missing for create
  mock.method(ClinicModel, "findById", () => ({
    select: () => ({ lean: async () => null }),
  }));

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Cardiology" }),
    });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.message, "Clinic not found.");
  } finally {
    await closeServer(server);
  }
});

test("department CRUD supports pagination, create, patch, and safe conflicts", async () => {
  const headers = await authHeaders("admin");

  // list flow: assertClinicExists uses findById().select().lean(); list uses find/count
  mock.method(ClinicModel, "findById", () => ({
    select: () => ({ lean: async () => ({ _id: clinicId, isActive: true }) }),
  }));
  mock.method(DepartmentModel, "find", () => ({
    sort: () => ({ skip: () => ({ limit: () => Promise.resolve([makeDepartmentDoc()]) }) }),
  }));
  mock.method(DepartmentModel, "countDocuments", async () => 1);
  mock.method(DepartmentModel, "create", async (doc: unknown) => makeDepartmentDoc(doc as Record<string, unknown>));
  const findOneAndUpdate = mock.method(DepartmentModel, "findOneAndUpdate", async () => makeDepartmentDoc({ name: "Updated Cardiology", description: null }));

  const { server, baseUrl } = await startApp();
  try {
    const listRes = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments?page=2&limit=5&includeInactive=true`, { headers });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.departments[0].clinicId, clinicId);
    assert.equal(listBody.pagination.page, 2);
    assert.equal(listBody.pagination.limit, 5);

    const createRes = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Cardiology", description: "Heart care" }),
    });
    assert.equal(createRes.status, 201);

    const badPatch = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments/${departmentId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ clinicId: otherClinicId }),
    });
    assert.equal(badPatch.status, 400);

    const patchRes = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments/${departmentId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ name: "Updated Cardiology", description: null }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.department.name, "Updated Cardiology");
    assert.equal(patchBody.department.description, null);

    const updateArg = findOneAndUpdate.mock.calls[0].arguments[0] as unknown as { _id: string; clinicId: string };
    assert.equal(updateArg._id, departmentId);
    assert.equal(updateArg.clinicId, clinicId);
  } finally {
    await closeServer(server);
  }
});

test("department create maps duplicate key to safe 409", async () => {
  const headers = await authHeaders("admin");
  mock.method(ClinicModel, "findById", () => ({
    select: () => ({ lean: async () => ({ _id: clinicId }) }),
  }));
  mock.method(DepartmentModel, "create", async () => {
    throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
  });

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Cardiology" }),
    });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.error.message, "A department with this name already exists for the clinic.");
  } finally {
    await closeServer(server);
  }
});

test("department detail returns 404 when department belongs to another clinic", async () => {
  const headers = await authHeaders("patient");
  mock.method(ClinicModel, "findById", () => ({
    select: () => ({ lean: async () => ({ _id: clinicId, isActive: true }) }),
  }));
  // service queries by {_id, clinicId}; simulate not found for mismatched clinic
  mock.method(DepartmentModel, "findOne", async () => null);

  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics/${clinicId}/departments/${departmentId}`, { headers });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.message, "Department not found.");
  } finally {
    await closeServer(server);
  }
});

test("invalid department/clinic object ids return 400", async () => {
  const headers = await authHeaders("patient");
  const { server, baseUrl } = await startApp();
  try {
    const res = await fetch(`${baseUrl}/api/clinics/bad-id/departments`, { headers });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error.message, /clinicId/);
  } finally {
    await closeServer(server);
  }
});
