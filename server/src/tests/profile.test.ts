import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { createApp } from "../app";
import {
  resetAuthInstanceForTests,
  setAuthInstanceForTests,
} from "../config/auth";
import { resetJwksCacheForTests } from "../middleware/authenticate";
import { UserProfileModel } from "../models/userProfile.model";
import { getProfile, patchProfile } from "../modules/profile/profile.service";
import { parseProfilePatchBody } from "../modules/profile/profile.validation";

const issuer = "http://localhost:4000";
const audience = "http://localhost:4000";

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

async function signToken(
  privateKey: CryptoKey,
  payload: Record<string, unknown>,
) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "EdDSA", kid: "test-kid" })
    .setSubject(String(payload.sub ?? "user-1"))
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(privateKey);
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

function makeProfileDoc(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-23T00:00:00.000Z");
  return {
    userId: "user-1",
    displayName: "Alice",
    phone: "+15551234567",
    avatarUrl: "https://example.com/avatar.png",
    dateOfBirth: new Date("1990-05-01T00:00:00.000Z"),
    timezone: "America/New_York",
    address: {
      line1: "1 Main St",
      line2: "Apt 2",
      city: "Boston",
      region: "MA",
      postalCode: "02110",
      countryCode: "US",
    },
    preferredLanguage: "en-US",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function mockFindOneSequence(results: unknown[]) {
  let index = 0;
  return mock.method(UserProfileModel, "findOne", () => {
    const result = results[Math.min(index, results.length - 1)];
    index += 1;
    return Promise.resolve(result);
  });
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

test("parseProfilePatchBody accepts valid partial update and normalizes values", () => {
  const patch = parseProfilePatchBody({
    displayName: "  Alice B.  ",
    phone: "+15551234567",
    avatarUrl: "https://example.com/a.png",
    dateOfBirth: "1990-05-01",
    timezone: "America/New_York",
    preferredLanguage: "en-US",
    address: {
      line1: " 1 Main St ",
      line2: " Apt 2 ",
      city: "Boston",
      region: "MA",
      postalCode: "02110",
      countryCode: "us",
    },
  });

  assert.equal(patch.displayName, "Alice B.");
  assert.equal(patch.phone, "+15551234567");
  assert.equal(patch.avatarUrl, "https://example.com/a.png");
  assert.equal(patch.dateOfBirth?.toISOString(), "1990-05-01T00:00:00.000Z");
  assert.equal(patch.timezone, "America/New_York");
  assert.equal(patch.preferredLanguage, "en-US");
  assert.deepEqual(patch.address, {
    line1: "1 Main St",
    line2: "Apt 2",
    city: "Boston",
    region: "MA",
    postalCode: "02110",
    countryCode: "US",
  });
});

test("parseProfilePatchBody supports null clearing for nullable fields", () => {
  const patch = parseProfilePatchBody({
    displayName: null,
    phone: null,
    avatarUrl: null,
    dateOfBirth: null,
    timezone: null,
    preferredLanguage: null,
    address: null,
  });

  assert.deepEqual(patch, {
    displayName: null,
    phone: null,
    avatarUrl: null,
    dateOfBirth: null,
    timezone: null,
    preferredLanguage: null,
    address: null,
  });
});

test("parseProfilePatchBody rejects unknown top-level and address fields", () => {
  assert.throws(
    () => parseProfilePatchBody({ userId: "x" }),
    (error: unknown) => (error as { statusCode?: number; message?: string }).statusCode === 400
      && String((error as { message?: string }).message).includes("not allowed"),
  );

  assert.throws(
    () =>
      parseProfilePatchBody({
        address: {
          line1: "1 Main",
          city: "Boston",
          postalCode: "02110",
          countryCode: "US",
          extra: "nope",
        },
      }),
    (error: unknown) => (error as { statusCode?: number; message?: string }).statusCode === 400
      && String((error as { message?: string }).message).includes("not allowed"),
  );
});

test("parseProfilePatchBody rejects invalid values", () => {
  const cases: Array<{ body: unknown; message: string }> = [
    { body: {}, message: "at least one field" },
    { body: { phone: "12345" }, message: "E.164" },
    { body: { avatarUrl: "http://example.com/a.png" }, message: "HTTPS URL" },
    { body: { dateOfBirth: "1990-5-1" }, message: "YYYY-MM-DD" },
    { body: { dateOfBirth: "2999-01-01" }, message: "future" },
    { body: { timezone: "Mars/Olympus" }, message: "IANA timezone" },
    { body: { preferredLanguage: "not_a_language_tag!" }, message: "BCP-47" },
    { body: { address: { city: "Boston", postalCode: "02110", countryCode: "US" } }, message: "address.line1" },
    { body: { address: { line1: "1 Main", city: "Boston", postalCode: "02110", countryCode: "USA" } }, message: "ISO 3166-1 alpha-2" },
  ];

  for (const testCase of cases) {
    assert.throws(
      () => parseProfilePatchBody(testCase.body),
      (error: unknown) => {
        const err = error as { statusCode?: number; message?: string };
        return err.statusCode === 400 && String(err.message).includes(testCase.message);
      },
      `Expected validation failure for ${JSON.stringify(testCase.body)}`,
    );
  }
});

test("getProfile returns existing profile for authenticated user", async () => {
  mockFindOneSequence([makeProfileDoc()]);
  const result = await getProfile("user-1");
  assert.equal(result.profile.userId, "user-1");
  assert.equal(result.profile.displayName, "Alice");
  assert.equal(result.profile.dateOfBirth, "1990-05-01");
  assert.equal(result.profile.address?.countryCode, "US");
});

test("getProfile recovers missing profile idempotently", async () => {
  const profile = makeProfileDoc({ displayName: null, phone: null, avatarUrl: null, dateOfBirth: null, timezone: null, address: undefined, preferredLanguage: null });
  let findCalls = 0;
  mock.method(UserProfileModel, "findOne", () => {
    findCalls += 1;
    return Promise.resolve(findCalls === 1 ? null : profile);
  });
  const update = mock.method(UserProfileModel, "updateOne", async () => ({ acknowledged: true, upsertedCount: 1 }));

  const result = await getProfile("user-1", "Alice");
  assert.equal(result.profile.userId, "user-1");
  assert.equal(update.mock.calls.length, 1);
});

test("patchProfile updates only allowed fields and returns updated profile", async () => {
  const existing = makeProfileDoc();
  const updated = makeProfileDoc({ displayName: "Alice Updated", phone: null, updatedAt: new Date("2026-12-23T01:00:00.000Z") });

  let findCalls = 0;
  mock.method(UserProfileModel, "findOne", () => {
    findCalls += 1;
    return Promise.resolve(findCalls === 1 ? existing : existing);
  });
  const update = mock.method(UserProfileModel, "findOneAndUpdate", async (_filter: unknown, updateDoc: unknown) => {
    const doc = updateDoc as { $set?: Record<string, unknown>; $unset?: Record<string, unknown> };
    assert.deepEqual(doc.$set?.displayName, "Alice Updated");
    assert.equal(doc.$unset?.phone, 1);
    assert.equal("userId" in (doc.$set ?? {}), false);
    assert.equal("role" in (doc.$set ?? {}), false);
    return updated;
  });

  const result = await patchProfile("user-1", { displayName: "Alice Updated", phone: null });
  assert.equal(result.profile.displayName, "Alice Updated");
  assert.equal(result.profile.phone, null);
  assert.equal(update.mock.calls.length, 1);
});

test("patchProfile maps duplicate phone conflicts to safe 409", async () => {
  mockFindOneSequence([makeProfileDoc()]);
  mock.method(UserProfileModel, "findOneAndUpdate", async () => {
    throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
  });

  await assert.rejects(
    () => patchProfile("user-1", { phone: "+15550000000" }),
    (error: unknown) => {
      const err = error as { statusCode?: number; message?: string };
      return err.statusCode === 409
        && err.message === "A profile with this phone number already exists."
        && !String(err.message).includes("E11000");
    },
  );
});

test("patchProfile does not expose database validation details", async () => {
  mockFindOneSequence([makeProfileDoc()]);
  mock.method(UserProfileModel, "findOneAndUpdate", async () => {
    const err = new Error("UserProfile validation failed: phone: bad");
    err.name = "ValidationError";
    throw err;
  });

  await assert.rejects(
    () => patchProfile("user-1", { displayName: "Alice" }),
    (error: unknown) => {
      const err = error as { statusCode?: number; message?: string };
      return err.statusCode === 400 && err.message === "Profile update contains invalid values.";
    },
  );
});

test("profile routes require authentication", async () => {
  const { server, baseUrl } = await startApp();
  try {
    const getRes = await fetch(`${baseUrl}/api/profile`);
    assert.equal(getRes.status, 401);

    const patchRes = await fetch(`${baseUrl}/api/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "x" }),
    });
    assert.equal(patchRes.status, 401);
  } finally {
    await closeServer(server);
  }
});

test("profile routes use authenticated user id and reject unknown/body-owned fields", async () => {
  const { privateKey, jwks } = await makeJwks();
  setAuthWithJwks(jwks, "patient");
  const token = await signToken(privateKey, {
    sub: "user-1",
    email: "a@example.com",
    role: "patient",
    name: "Alice",
  });

  const doc = makeProfileDoc();
  const findOne = mock.method(UserProfileModel, "findOne", (query: unknown) => {
    const q = (query ?? {}) as { userId?: string };
    const match = q.userId === "user-1" ? doc : null;
    return {
      select: () => ({ lean: async () => (match ? { _id: "profile-id" } : null) }),
      exec: async () => match,
      then: (resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) =>
        Promise.resolve(match).then(resolve, reject),
      catch: (reject: (reason?: unknown) => unknown) => Promise.resolve(match).catch(reject),
    };
  });

  const findOneAndUpdate = mock.method(UserProfileModel, "findOneAndUpdate", async (filter: unknown) => {
    const q = (filter ?? {}) as { userId?: string };
    if (q.userId !== "user-1") return null;
    return makeProfileDoc({ displayName: "Updated Name" });
  });

  const { server, baseUrl } = await startApp();
  try {
    const unknownFieldRes = await fetch(`${baseUrl}/api/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ userId: "other-user", displayName: "Hacker" }),
    });
    assert.equal(unknownFieldRes.status, 400);
    const unknownBody = await unknownFieldRes.json();
    assert.match(String(unknownBody.error?.message), /not allowed/);
    assert.equal(findOneAndUpdate.mock.calls.length, 0);

    const getRes = await fetch(`${baseUrl}/api/profile`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.profile?.userId, "user-1");

    const patchRes = await fetch(`${baseUrl}/api/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ displayName: "Updated Name" }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.profile?.userId, "user-1");
    assert.equal(patchBody.profile?.displayName, "Updated Name");

    for (const call of findOne.mock.calls) {
      const query = call.arguments[0] as { userId?: string } | undefined;
      if (query?.userId) assert.equal(query.userId, "user-1");
    }
    for (const call of findOneAndUpdate.mock.calls) {
      const filter = call.arguments[0] as { userId?: string };
      assert.equal(filter.userId, "user-1");
    }
  } finally {
    await closeServer(server);
  }
});
