import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { Types } from "mongoose";
import {
  authHeaders,
  closeServer,
  departmentId,
  clinicId,
  doctorId,
  installStage07Store,
  makeClinicDoc,
  makeDepartmentDoc,
  makeDoctorDoc,
  resetTestEnvironment,
  startApp,
} from "./stage07-helpers";

let server: Server;
let baseUrl: string;

beforeEach(async () => {
  resetTestEnvironment();
  const started = await startApp();
  server = started.server;
  baseUrl = started.baseUrl;
});

afterEach(async () => {
  await closeServer(server);
});

function installDiscoveryStore() {
  const otherDoctorId = new Types.ObjectId("507f1f77bcf86cd799439032");
  const inactiveDoctorId = new Types.ObjectId("507f1f77bcf86cd799439033");
  const expiredDoctorId = new Types.ObjectId("507f1f77bcf86cd799439034");
  const otherDepartmentId = new Types.ObjectId("507f1f77bcf86cd799439022");

  installStage07Store({
    clinics: [
      makeClinicDoc(),
      makeClinicDoc({ _id: new Types.ObjectId("507f1f77bcf86cd799439012"), isActive: false }),
    ],
    departments: [
      makeDepartmentDoc(),
      makeDepartmentDoc({ _id: otherDepartmentId, name: "Neurology" }),
      makeDepartmentDoc({
        _id: new Types.ObjectId("507f1f77bcf86cd799439023"),
        clinicId: new Types.ObjectId("507f1f77bcf86cd799439012"),
      }),
    ],
    doctors: [
      makeDoctorDoc({ _id: doctorId }),
      makeDoctorDoc({
        _id: otherDoctorId,
        clinicAssignments: [
          {
            clinicId,
            departmentIds: [otherDepartmentId],
            primary: true,
            isActive: true,
          },
        ],
        bio: "Neurologist",
      }),
      makeDoctorDoc({ _id: inactiveDoctorId, isActive: false }),
      makeDoctorDoc({
        _id: expiredDoctorId,
        clinicAssignments: [
          {
            clinicId,
            departmentIds: [departmentId],
            primary: true,
            isActive: false,
          },
        ],
      }),
    ],
  });

  return { otherDoctorId, otherDepartmentId };
}

test("GET /api/doctors/discover is authenticated and returns an active public projection for patient role", async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/doctors/discover`);
  assert.equal(unauthenticated.status, 401);

  installDiscoveryStore();
  const headers = await authHeaders("patient");
  const response = await fetch(`${baseUrl}/api/doctors/discover`, { headers });
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    doctors: Array<Record<string, unknown>>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };

  assert.equal(body.pagination.total, 2);
  assert.equal(body.doctors.length, 2);
  for (const doctor of body.doctors) {
    assert.equal("userId" in doctor, false);
    assert.equal("licenseNumber" in doctor, false);
    assert.equal("licenseCountry" in doctor, false);
    assert.equal("qualifications" in doctor, false);
    assert.equal("createdAt" in doctor, false);
    assert.ok(Array.isArray(doctor.clinicAssignments));
  }
});

test("GET /api/doctors/discover filters by clinic/department and supports pagination", async () => {
  const { otherDoctorId, otherDepartmentId } = installDiscoveryStore();
  const headers = await authHeaders("patient");

  const byDepartment = await fetch(
    `${baseUrl}/api/doctors/discover?clinicId=${clinicId.toString()}&departmentId=${otherDepartmentId.toString()}`,
    { headers },
  );
  assert.equal(byDepartment.status, 200);
  const departmentBody = (await byDepartment.json()) as {
    doctors: Array<{ id: string }>;
    pagination: { total: number };
  };
  assert.equal(departmentBody.pagination.total, 1);
  assert.equal(departmentBody.doctors[0]?.id, otherDoctorId.toString());

  const paged = await fetch(`${baseUrl}/api/doctors/discover?page=2&limit=1`, { headers });
  assert.equal(paged.status, 200);
  const pagedBody = (await paged.json()) as {
    doctors: Array<{ id: string }>;
    pagination: { page: number; total: number; totalPages: number };
  };
  assert.equal(pagedBody.pagination.total, 2);
  assert.equal(pagedBody.pagination.totalPages, 2);
  assert.equal(pagedBody.doctors.length, 1);
});

test("GET /api/doctors/discover rejects unknown query fields and invalid identifiers", async () => {
  installDiscoveryStore();
  const headers = await authHeaders("patient");

  const unknown = await fetch(`${baseUrl}/api/doctors/discover?includeInactive=true`, { headers });
  assert.equal(unknown.status, 400);

  const invalid = await fetch(`${baseUrl}/api/doctors/discover?clinicId=not-an-id`, { headers });
  assert.equal(invalid.status, 400);
});
