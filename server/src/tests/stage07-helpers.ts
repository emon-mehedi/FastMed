import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mock } from "node:test";
import mongoose, { Types } from "mongoose";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { createApp } from "../app";
import { resetAuthInstanceForTests, setAuthInstanceForTests } from "../config/auth";
import { resetJwksCacheForTests } from "../middleware/authenticate";
import type { AppRole } from "../types/auth";
import { AppointmentModel, SLOT_OCCUPYING_APPOINTMENT_STATUSES } from "../models/appointment.model";
import { ClinicModel } from "../models/clinic.model";
import { DepartmentModel } from "../models/department.model";
import { DoctorAvailabilityModel } from "../models/doctorAvailability.model";
import { DoctorModel } from "../models/doctor.model";
import { UserProfileModel } from "../models/userProfile.model";

const issuer = "http://localhost:4000";
const audience = "http://localhost:4000";

export const clinicId = new Types.ObjectId("507f1f77bcf86cd799439011");
export const otherClinicId = new Types.ObjectId("507f1f77bcf86cd799439012");
export const departmentId = new Types.ObjectId("507f1f77bcf86cd799439021");
export const otherDepartmentId = new Types.ObjectId("507f1f77bcf86cd799439022");
export const doctorId = new Types.ObjectId("507f1f77bcf86cd799439031");
export const otherDoctorId = new Types.ObjectId("507f1f77bcf86cd799439032");
export const appointmentId = new Types.ObjectId("507f1f77bcf86cd799439041");
export const otherAppointmentId = new Types.ObjectId("507f1f77bcf86cd799439042");
export const ruleId = new Types.ObjectId("507f1f77bcf86cd799439051");
export const otherRuleId = new Types.ObjectId("507f1f77bcf86cd799439052");

export function setDbReady(ready: boolean): void {
  (mongoose.connection as unknown as { readyState: number }).readyState = ready ? 1 : 0;
}

export async function makeJwks() {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-kid";
  publicJwk.alg = "EdDSA";
  return { privateKey, jwks: { keys: [publicJwk] } };
}

export async function signToken(privateKey: CryptoKey, payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "EdDSA", kid: "test-kid" })
    .setSubject(String(payload.sub ?? "user-1"))
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(privateKey);
}

export function setAuthWithRoles(
  jwks: unknown,
  rolesById: Record<string, AppRole | unknown>,
  defaultRole: AppRole | unknown = "patient",
): void {
  setAuthInstanceForTests({
    api: { getJwks: async () => jwks },
    $context: Promise.resolve({
      internalAdapter: {
        findUserById: async (id: string) => ({
          id,
          email: `${id}@example.com`,
          name: "Test User",
          role: Object.prototype.hasOwnProperty.call(rolesById, id)
            ? rolesById[id]
            : defaultRole,
        }),
      },
    }),
  });
}

let cachedKeyPair: Awaited<ReturnType<typeof makeJwks>> | undefined;
let testRoles: Record<string, AppRole | unknown> = {};

export async function authHeaders(
  role: AppRole,
  userId = "user-1",
  rolesById?: Record<string, AppRole | unknown>,
): Promise<Record<string, string>> {
  cachedKeyPair ??= await makeJwks();
  testRoles[userId] = role;
  Object.assign(testRoles, rolesById);
  resetJwksCacheForTests();
  setAuthWithRoles(cachedKeyPair.jwks, testRoles);
  const token = await signToken(cachedKeyPair.privateKey, {
    sub: userId,
    email: `${userId}@example.com`,
    role,
    name: "Test User",
  });
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

export function mockProfileAssociation(): void {
  mock.method(UserProfileModel, "findOne", () => ({
    select: () => ({ lean: async () => ({ _id: "profile-id" }) }),
  }));
}

export async function startApp(): Promise<{ server: Server; baseUrl: string }> {
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

export async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

export function resetTestEnvironment(): void {
  resetJwksCacheForTests();
  resetAuthInstanceForTests();
  mockProfileAssociation();
  setDbReady(true);
  cachedKeyPair = undefined;
  testRoles = {};
}

type Doc = Record<string, unknown>;
type CollectionName = "doctors" | "clinics" | "departments" | "rules" | "appointments";

interface Store {
  doctors: Doc[];
  clinics: Doc[];
  departments: Doc[];
  rules: Doc[];
  appointments: Doc[];
}

function cloneStore(store: Store): Store {
  return {
    doctors: store.doctors.map((doc) => ({ ...doc })),
    clinics: store.clinics.map((doc) => ({ ...doc })),
    departments: store.departments.map((doc) => ({ ...doc })),
    rules: store.rules.map((doc) => ({ ...doc })),
    appointments: store.appointments.map((doc) => ({ ...doc })),
  };
}

function readPath(doc: Doc, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value && typeof value === "object") {
      return (value as Doc)[key];
    }
    return undefined;
  }, doc);
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (condition && typeof condition === "object" && !(condition instanceof Date) && !Array.isArray(condition)) {
    const ops = condition as Record<string, unknown>;
    if ("$in" in ops) {
      return Array.isArray(ops.$in) && ops.$in.some((candidate) => matchesValue(value, candidate));
    }
    if ("$ne" in ops) {
      return !matchesValue(value, ops.$ne);
    }
    if ("$lte" in ops && "$gte" in ops) {
      return matchesValue(value, ops.$gte) && matchesValue(value, ops.$lte);
    }
    if ("$lte" in ops) {
      const v = value instanceof Date ? value.getTime() : value;
      const c = ops.$lte instanceof Date ? ops.$lte.getTime() : ops.$lte;
      return typeof v === "number" && typeof c === "number" && v <= c;
    }
    if ("$gte" in ops) {
      const v = value instanceof Date ? value.getTime() : value;
      const c = ops.$gte instanceof Date ? ops.$gte.getTime() : ops.$gte;
      return typeof v === "number" && typeof c === "number" && v >= c;
    }
    if ("$exists" in ops) {
      return (value !== undefined) === Boolean(ops.$exists);
    }
  }
  return matchesValue(value, condition);
}

function matchesValue(value: unknown, expected: unknown): boolean {
  if (value instanceof Types.ObjectId || expected instanceof Types.ObjectId) {
    return String(value) === String(expected);
  }
  if (value instanceof Date && expected instanceof Date) {
    return value.getTime() === expected.getTime();
  }
  return value === expected;
}

function matches(doc: Doc, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, condition]) =>
    matchesCondition(readPath(doc, key), condition),
  );
}

export function makeClinicDoc(overrides: Record<string, unknown> = {}): Doc {
  return {
    _id: clinicId,
    name: "FastMed Clinic",
    address: {
      line1: "1 Main St",
      city: "Boston",
      postalCode: "02110",
      countryCode: "US",
    },
    timezone: "UTC",
    holidays: [],
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

export function makeDepartmentDoc(overrides: Record<string, unknown> = {}): Doc {
  return {
    _id: departmentId,
    clinicId,
    name: "Cardiology",
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

export function makeDoctorDoc(overrides: Record<string, unknown> = {}): Doc {
  return {
    _id: doctorId,
    userId: "doctor-user",
    licenseNumber: "LIC-123",
    licenseCountry: "US",
    clinicAssignments: [
      {
        clinicId,
        departmentIds: [departmentId],
        primary: true,
        isActive: true,
      },
    ],
    consultationFee: { minor: 10000, currency: "USD" },
    slotDurationMinutes: 30,
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

export function makeRuleDoc(overrides: Record<string, unknown> = {}): Doc {
  return {
    _id: ruleId,
    doctorId,
    clinicId,
    timezone: "UTC",
    ruleType: "recurring",
    isActive: true,
    dayOfWeek: new Date("2026-12-28T00:00:00.000Z").getUTCDay(),
    startTime: "09:00",
    endTime: "10:00",
    slotDurationMinutes: 30,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

interface ChainQuery extends PromiseLike<unknown> {
  session: (session?: unknown) => ChainQuery;
  select: () => ChainQuery;
  sort: (spec?: Record<string, unknown>) => ChainQuery;
  skip: (n: number) => ChainQuery;
  limit: (n: number) => ChainQuery;
  lean: () => ChainQuery;
  exec: () => Promise<unknown>;
}

function createQuery(exec: () => Promise<unknown>): ChainQuery {
  const query: ChainQuery = {
    session: () => query,
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    lean: () => query,
    exec,
    then: (onFulfilled, onRejected) => exec().then(onFulfilled, onRejected),
  };
  return query;
}

function assertUniqueAvailabilityRule(store: Store, candidate: Doc, ignoreId?: unknown): void {
  if (!candidate.isActive) return;
  const isDifferent = (rule: Doc) => String(rule._id) !== String(ignoreId);
  if (candidate.ruleType === "recurring") {
    const conflict = store.rules.some(
      (rule) =>
        isDifferent(rule) &&
        rule.isActive &&
        rule.ruleType === "recurring" &&
        String(rule.doctorId) === String(candidate.doctorId) &&
        String(rule.clinicId) === String(candidate.clinicId) &&
        rule.dayOfWeek === candidate.dayOfWeek &&
        rule.startTime === candidate.startTime,
    );
    if (conflict) throw { code: 11000, keyPattern: { doctorId: 1, startTime: 1 } };
  } else {
    const conflict = store.rules.some(
      (rule) =>
        isDifferent(rule) &&
        rule.isActive &&
        rule.ruleType === "exception" &&
        String(rule.doctorId) === String(candidate.doctorId) &&
        String(rule.clinicId) === String(candidate.clinicId) &&
        rule.date === candidate.date &&
        rule.exceptionType === candidate.exceptionType &&
        rule.startTime === candidate.startTime,
    );
    if (conflict) throw { code: 11000, keyPattern: { date: 1, exceptionType: 1 } };
  }
}

function assertUniqueAppointmentSlot(store: Store, candidate: Doc, ignoreId?: unknown): void {
  const occupying = SLOT_OCCUPYING_APPOINTMENT_STATUSES as readonly string[];
  if (!occupying.includes(String(candidate.status))) return;
  const conflict = store.appointments.some(
    (appointment) =>
      String(appointment._id) !== String(ignoreId) &&
      occupying.includes(String(appointment.status)) &&
      appointment.slotKey === candidate.slotKey,
  );
  if (conflict) throw { code: 11000, keyPattern: { slotKey: 1 } };
}

/**
 * Installs a lightweight in-memory backend for the Stage 07 models while still
 * running real Mongoose document validation and checking the unique partial
 * indexes for appointment slots and active availability rules.
 */
export function installStage07Store(initial: Partial<Store> = {}) {
  const store: Store = {
    doctors: initial.doctors ?? [],
    clinics: initial.clinics ?? [],
    departments: initial.departments ?? [],
    rules: initial.rules ?? [],
    appointments: initial.appointments ?? [],
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const models: Record<CollectionName, any> = {
    doctors: DoctorModel,
    clinics: ClinicModel,
    departments: DepartmentModel,
    rules: DoctorAvailabilityModel,
    appointments: AppointmentModel,
  };

  function collectionFor(model: unknown): CollectionName {
    const entry = Object.entries(models).find(([, candidate]) => candidate === model);
    if (!entry) throw new Error("Unexpected model in Stage 07 test store.");
    return entry[0] as CollectionName;
  }

  function findIn(collection: CollectionName, filter: Record<string, unknown>): Doc[] {
    return store[collection].filter((doc) => matches(doc, filter));
  }

  const fakeSession = { id: "fake-session" };
  mock.method(mongoose, "startSession", async () => ({
    withTransaction: async (fn: (session: unknown) => Promise<unknown>) => {
      const snapshot = cloneStore(store);
      try {
        return await fn(fakeSession);
      } catch (error) {
        store.doctors = snapshot.doctors;
        store.clinics = snapshot.clinics;
        store.departments = snapshot.departments;
        store.rules = snapshot.rules;
        store.appointments = snapshot.appointments;
        throw error;
      }
    },
    endSession: async () => undefined,
  }));

  for (const [collection, model] of Object.entries(models)) {
    const name = collection as CollectionName;

    const hydrate = (doc: Doc): Doc =>
      name === "appointments" || name === "rules" ? new model(doc) : doc;

    mock.method(model, "findById", (id: unknown) =>
      createQuery(async () => {
        const doc = findIn(name, {
          _id: id instanceof Types.ObjectId ? id : new Types.ObjectId(String(id)),
        })[0];
        return doc ? hydrate(doc) : null;
      }),
    );

    mock.method(model, "find", (filter: Record<string, unknown> = {}) =>
      createQuery(async () => findIn(name, filter).map(hydrate)),
    );

    mock.method(model, "findOne", (filter: Record<string, unknown> = {}) =>
      createQuery(async () => {
        const doc = findIn(name, filter)[0];
        return doc ? hydrate(doc) : null;
      }),
    );

    mock.method(model, "countDocuments", (filter: Record<string, unknown> = {}) =>
      createQuery(async () => findIn(name, filter).length),
    );

    if (name === "rules" || name === "appointments") {
      mock.method(model, "create", async (doc: Doc) => {
        const now = new Date();
        const hydrated = new model({
          createdAt: now,
          updatedAt: now,
          ...doc,
        });
        await hydrated.validate();
        const plain = hydrated.toObject();
        if (name === "appointments") assertUniqueAppointmentSlot(store, plain);
        else assertUniqueAvailabilityRule(store, plain);
        store[name].push(plain);
        return hydrated;
      });

      mock.method(model.prototype, "save", async function save(
        this: {
          validate: () => Promise<unknown>;
          toObject: () => Doc;
          createdAt?: Date;
          updatedAt?: Date;
        },
      ) {
        const now = new Date();
        if (!this.createdAt) this.createdAt = now;
        this.updatedAt = now;
        await this.validate();
        const plain = this.toObject();
        if (name === "appointments") {
          assertUniqueAppointmentSlot(store, plain, plain._id);
          const index = store.appointments.findIndex(
            (existing) => String(existing._id) === String(plain._id),
          );
          if (index >= 0) store.appointments[index] = plain;
          else store.appointments.push(plain);
        } else {
          assertUniqueAvailabilityRule(store, plain, plain._id);
          const index = store.rules.findIndex(
            (existing) => String(existing._id) === String(plain._id),
          );
          if (index >= 0) store.rules[index] = plain;
          else store.rules.push(plain);
        }
        return this;
      });
    }

    if (name === "rules") {
      mock.method(model, "findByIdAndUpdate", (id: unknown, update: Record<string, unknown>) =>
        createQuery(async () => {
          const index = store.rules.findIndex(
            (doc) => String(doc._id) === String(id),
          );
          if (index < 0) return null;
          const next: Doc = { ...store.rules[index], ...(update.$set ?? {}) };
          for (const key of Object.keys(update.$unset ?? {})) {
            delete next[key];
          }
          const hydrated = new model(next);
          await hydrated.validate();
          const plain = hydrated.toObject();
          assertUniqueAvailabilityRule(store, plain, plain._id);
          store.rules[index] = plain;
          return plain;
        }),
      );

      mock.method(model, "deleteOne", (filter: Record<string, unknown>) =>
        createQuery(async () => {
          const before = store.rules.length;
          store.rules = store.rules.filter((doc) => !matches(doc, filter));
          return { deletedCount: before - store.rules.length };
        }),
      );
    }
  }

  return {
    store,
    collectionFor,
    restore: () => mock.restoreAll(),
  };
}
