import test, { beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { authenticate, resetJwksCacheForTests } from "../middleware/authenticate";
import { requireRoles } from "../middleware/authorize";
import {
  ensureUserProfile,
  handleSessionCreatedHook,
  handleUserCreatedHook,
  resetAuthInstanceForTests,
  setAuthInstanceForTests,
  provisionUserProfileWithRetry,
} from "../config/auth";
import { validateAuthSecret } from "../config/env";
import { UserProfileModel } from "../models/userProfile.model";
import type { Request, Response } from "express";

const issuer = "http://localhost:4000";
const audience = "http://localhost:4000";

async function makeJwks() {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-kid";
  publicJwk.alg = "EdDSA";
  return { privateKey, jwks: { keys: [publicJwk] } };
}

async function signToken(
  privateKey: CryptoKey,
  payload: Record<string, unknown>,
  options?: { expiresIn?: string; issuer?: string; audience?: string; subject?: string; kid?: string },
) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "EdDSA", kid: options?.kid ?? "test-kid" })
    .setSubject(options?.subject ?? String(payload.sub ?? "user-1"))
    .setIssuer(options?.issuer ?? issuer)
    .setAudience(options?.audience ?? audience)
    .setIssuedAt()
    .setExpirationTime(options?.expiresIn ?? "15m")
    .sign(privateKey);
}

function makeReq(authorization?: string): Request {
  return {
    header(name: string) {
      if (name.toLowerCase() === "authorization") return authorization;
      return undefined;
    },
  } as unknown as Request;
}

function makeRes() {
  return {} as Response;
}

function setDbReady(ready: boolean) {
  (mongoose.connection as unknown as { readyState: number }).readyState = ready ? 1 : 0;
}

function mockProfileFind(result: unknown) {
  return mock.method(UserProfileModel, "findOne", () => ({
    select: () => ({
      lean: async () => result,
    }),
  }));
}

function mockProfileUpdate() {
  return mock.method(UserProfileModel, "updateOne", async () => ({ acknowledged: true, upsertedCount: 1 }));
}

function setAuthWithJwks(jwks: unknown, role: unknown = "patient") {
  setAuthInstanceForTests({
    api: { getJwks: async () => jwks },
    $context: Promise.resolve({
      internalAdapter: {
        findUserById: async () => ({ id: "user-1", email: "a@example.com", name: "Alice", role }),
      },
    }),
  });
}

beforeEach(() => {
  resetJwksCacheForTests();
  resetAuthInstanceForTests();
  mock.restoreAll();
  setDbReady(true);
});

test("authenticate rejects missing credentials", async () => {
  const req = makeReq();
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 401);
  assert.equal(err.message, "Authentication required.");
});

test("authenticate rejects malformed authorization header", async () => {
  const req = makeReq("Token abc");
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("authenticate rejects invalid token signature", async () => {
  const { jwks } = await makeJwks();
  const { privateKey: otherKey } = await makeJwks();
  setAuthWithJwks(jwks);
  const token = await signToken(otherKey, { sub: "user-1", email: "a@example.com", role: "patient" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 401);
  assert.equal(err.message, "Invalid or expired authentication token.");
});

test("authenticate rejects invalid issuer", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks);
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" }, { issuer: "http://evil.example" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("authenticate rejects invalid audience", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks);
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" }, { audience: "http://other.example" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("authenticate rejects expired token", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks);
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" }, { expiresIn: "-10s" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("authenticate rejects unknown signing key when JWKS refresh has no matching key", async () => {
  const { privateKey: unknownKey, jwks: unknownKeyJwks } = await makeJwks();
  const { jwks } = await makeJwks();
  let jwksCalls = 0;
  setAuthInstanceForTests({
    api: {
      getJwks: async () => {
        jwksCalls += 1;
        return jwks;
      },
    },
    $context: Promise.resolve({
      internalAdapter: {
        findUserById: async () => ({ id: "user-1", role: "patient" }),
      },
    }),
  });
  const token = await signToken(
    unknownKey,
    { sub: "user-1", email: "a@example.com", role: "patient" },
    { kid: String(unknownKeyJwks.keys[0]?.kid ?? "unknown-kid") + "-other" },
  );
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
  assert.equal(jwksCalls >= 2, true);
});

test("authenticate rejects a token for an unknown key id and refreshes JWKS once", async () => {
  const { privateKey, jwks } = await makeJwks();
  let jwksCalls = 0;
  setAuthInstanceForTests({
    api: {
      getJwks: async () => {
        jwksCalls += 1;
        return jwks;
      },
    },
    $context: Promise.resolve({
      internalAdapter: {
        findUserById: async () => ({ id: "user-1", role: "patient" }),
      },
    }),
  });
  const token = await signToken(
    privateKey,
    { sub: "user-1", email: "a@example.com", role: "patient" },
    { kid: "missing-kid" },
  );
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
  assert.equal(jwksCalls, 2);
});

test("authenticate rejects a token without an expiration claim", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks);
  const token = await new SignJWT({
    sub: "user-1",
    email: "a@example.com",
    role: "patient",
  })
    .setProtectedHeader({ alg: "EdDSA", kid: "test-kid" })
    .setSubject("user-1")
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .sign(privateKey);
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("authenticate accepts token after JWKS refresh finds rotated key", async () => {
  const { jwks: staleJwks } = await makeJwks();
  const { privateKey: rotatedPrivateKey, jwks: rotatedJwks } = await makeJwks();
  rotatedJwks.keys[0].kid = "rotated-kid";
  let jwksCalls = 0;
  setAuthInstanceForTests({
    api: {
      getJwks: async () => {
        jwksCalls += 1;
        return jwksCalls === 1 ? staleJwks : rotatedJwks;
      },
    },
    $context: Promise.resolve({ internalAdapter: { findUserById: async () => ({ id: "user-1", role: "patient", email: "a@example.com", name: "Alice" }) } }),
  });
  const token = await signToken(
    rotatedPrivateKey,
    { sub: "user-1", email: "a@example.com", role: "patient", name: "Alice" },
    { kid: "rotated-kid" },
  );
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  assert.equal(next.mock.calls[0].arguments[0], undefined);
  assert.equal(req.auth?.user.role, "patient");
  assert.equal(jwksCalls, 2);
});

test("authenticate returns 503 when JWKS infrastructure fails", async () => {
  setAuthInstanceForTests({
    api: { getJwks: async () => { throw new Error("jwks store down"); } },
    $context: Promise.resolve({ internalAdapter: { findUserById: async () => ({ id: "user-1", role: "patient" }) } }),
  });
  const { privateKey } = await makeJwks();
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 503);
  assert.equal(err.message, "Authentication service temporarily unavailable.");
});

test("authenticate rejects invalid role claim", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "superadmin" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("authenticate uses current trusted role and rejects demoted token privileges", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "admin" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  assert.equal(next.mock.calls[0].arguments[0], undefined);
  assert.equal(req.auth?.user.role, "patient");

  const roleNext = mock.fn();
  requireRoles("admin")(req, makeRes(), roleNext);
  const err = roleNext.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 403);
});

test("authenticate rejects when current role record is invalid", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "owner");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" });
  mockProfileFind({ _id: "profile-id" });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 403);
});

test("authenticate returns 503 when database is unavailable", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" });
  mockProfileFind({ _id: "profile-id" });
  setDbReady(false);
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 503);
  assert.equal(err.message, "Authentication service temporarily unavailable.");
});

test("authenticate recovers missing profile association idempotently", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient", name: "Alice" });
  let findCalls = 0;
  mock.method(UserProfileModel, "findOne", () => ({
    select: () => ({
      lean: async () => {
        findCalls += 1;
        return findCalls === 1 ? null : { _id: "profile-id" };
      },
    }),
  }));
  const update = mockProfileUpdate();
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  assert.equal(next.mock.calls[0].arguments[0], undefined);
  assert.equal(update.mock.calls.length, 1);
  assert.equal(req.auth?.user.id, "user-1");
});

test("authenticate fails closed when profile provisioning recovery fails", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" });
  mockProfileFind(null);
  mock.method(UserProfileModel, "updateOne", async () => { throw new Error("db write failed"); });
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 503);
  assert.equal(err.message, "Authentication service temporarily unavailable.");
});

test("authenticate rejects missing profile when recovery cannot restore it", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, { sub: "user-1", email: "a@example.com", role: "patient" });
  mockProfileFind(null);
  mockProfileUpdate();
  const req = makeReq(`Bearer ${token}`);
  const next = mock.fn();
  await authenticate(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 401);
  assert.equal(err.message, "Authentication required.");
});

test("requireRoles rejects missing auth context (401)", () => {
  const middleware = requireRoles("admin");
  const req = {} as Request;
  const next = mock.fn();
  middleware(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number };
  assert.equal(err.statusCode, 401);
});

test("requireRoles rejects unauthorized role (403)", () => {
  const middleware = requireRoles("admin");
  const req = { auth: { token: "t", user: { id: "u1", role: "patient" } } } as unknown as Request;
  const next = mock.fn();
  middleware(req, makeRes(), next);
  const err = next.mock.calls[0].arguments[0] as { statusCode?: number; message?: string };
  assert.equal(err.statusCode, 403);
  assert.match(String(err.message), /permission/);
});

test("requireRoles allows authorized role", () => {
  const middleware = requireRoles("admin", "clinic_admin");
  const req = { auth: { token: "t", user: { id: "u1", role: "admin" } } } as unknown as Request;
  const next = mock.fn();
  middleware(req, makeRes(), next);
  assert.equal(next.mock.calls[0].arguments[0], undefined);
});

test("ensureUserProfile performs an idempotent upsert keyed by userId", async () => {
  const update = mockProfileUpdate();
  await ensureUserProfile("user-1", "  Alice  ");
  await ensureUserProfile("user-1", "Alice");
  assert.equal(update.mock.calls.length, 2);
  const [filter, updateDoc, options] = update.mock.calls[0].arguments as unknown as [
    Record<string, unknown>,
    { $setOnInsert?: Record<string, unknown>; $set?: unknown },
    { upsert?: boolean },
  ];
  assert.deepEqual(filter, { userId: "user-1" });
  assert.equal(options.upsert, true);
  assert.equal(updateDoc.$set, undefined);
  assert.deepEqual(updateDoc.$setOnInsert, {
    userId: "user-1",
    displayName: "Alice",
  });
});

test("ensureUserProfile treats concurrent duplicate-key upsert as success when profile exists", async () => {
  mock.method(UserProfileModel, "updateOne", async () => {
    throw Object.assign(new Error("duplicate key"), { code: 11000 });
  });
  mockProfileFind({ _id: "profile-id" });
  await ensureUserProfile("user-1", "Alice");
});

test("profile provisioning retries transient failures and succeeds", async () => {
  let attempts = 0;
  mock.method(UserProfileModel, "updateOne", async () => {
    attempts += 1;
    if (attempts < 3) throw new Error("transient database failure");
    return { acknowledged: true, upsertedCount: 1 };
  });
  await provisionUserProfileWithRetry("user-1", "Alice");
  assert.equal(attempts, 3);
});

test("user creation hook does not throw on provisioning failure and session hook recovers profile", async () => {
  const log = mock.method(console, "error", () => {});
  let fail = true;
  const update = mock.method(UserProfileModel, "updateOne", async () => {
    if (fail) throw new Error("database unavailable");
    return { acknowledged: true, upsertedCount: 1 };
  });

  await handleUserCreatedHook({ id: "user-1", name: "Alice" });
  assert.equal(log.mock.calls.length, 1);
  assert.equal(update.mock.calls.length, 3);

  fail = false;
  await handleSessionCreatedHook({ userId: "user-1" });
  assert.equal(update.mock.calls.length, 4);
});

test("validateAuthSecret enforces 32+ chars and distinguishes production failures", () => {
  const missingProd = validateAuthSecret("production", undefined);
  assert.match(missingProd.error ?? "", /required/i);
  const shortProd = validateAuthSecret("production", "short-secret");
  assert.match(shortProd.error ?? "", /at least 32 characters/i);
  assert.equal(shortProd.error?.includes("short-secret"), false);
  const valid = validateAuthSecret("production", "x".repeat(32));
  assert.equal(valid.error, undefined);
  assert.equal(valid.secret, "x".repeat(32));
  const missingDev = validateAuthSecret("development", undefined);
  assert.match(missingDev.error ?? "", /BETTER_AUTH_SECRET is required/i);
});
