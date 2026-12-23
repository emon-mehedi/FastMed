import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDoctorCreatePayload,
  buildDoctorPatchPayload,
  createAssignmentKey,
  getDoctorApiErrorGuidance,
  isoToLocalDateTime,
  localDateTimeToIso,
  validateDoctorForm,
  type AssignmentCatalogLookup,
  type DoctorFormAssignment,
  type DoctorFormState,
} from "./doctor-form.ts";

const CLINIC_A = "507f1f77bcf86cd799439011";
const CLINIC_B = "507f1f77bcf86cd799439012";
const DEPT_A1 = "507f1f77bcf86cd799439021";
const DEPT_A2 = "507f1f77bcf86cd799439022";
const DEPT_B1 = "507f1f77bcf86cd799439023";

function assignment(overrides: Partial<DoctorFormAssignment> = {}): DoctorFormAssignment {
  return {
    key: createAssignmentKey(),
    clinicId: CLINIC_A,
    departmentIds: [DEPT_A1],
    primary: true,
    isActive: true,
    effectiveFrom: "",
    effectiveTo: "",
    ...overrides,
  };
}

function form(overrides: Partial<DoctorFormState> = {}): DoctorFormState {
  return {
    targetUserId: "auth-user-123",
    licenseNumber: "  MED-100  ",
    licenseCountry: " us ",
    consultationFeeMinor: "4999",
    consultationFeeCurrency: " usd ",
    slotDurationMinutes: "30",
    yearsOfExperience: "8",
    bio: "  General practice.  ",
    qualifications: [
      { degree: "MD", institution: "Example University", year: "2016", documentUrl: "https://example.com/license.pdf" },
    ],
    clinicAssignments: [assignment()],
    isActive: true,
    ...overrides,
  };
}

function catalog(): AssignmentCatalogLookup {
  return {
    clinics: new Map([
      [CLINIC_A, { id: CLINIC_A, name: "Central Clinic", isActive: true }],
      [CLINIC_B, { id: CLINIC_B, name: "Legacy Clinic", isActive: false }],
    ]),
    departmentsByClinic: new Map([
      [
        CLINIC_A,
        [
          { id: DEPT_A1, name: "Cardiology", isActive: true },
          { id: DEPT_A2, name: "Closed Unit", isActive: false },
        ],
      ],
      [CLINIC_B, [{ id: DEPT_B1, name: "Legacy Dept", isActive: false }]],
    ]),
  };
}

test("create payload matches backend contract and never contains a role or userId field", () => {
  const state = form({
    clinicAssignments: [
      assignment({
        effectiveFrom: "2026-07-01T09:30",
        effectiveTo: "2026-07-01T10:30",
      }),
    ],
  });

  assert.deepEqual(validateDoctorForm(state, { mode: "create", catalog: catalog(), todayYear: 2026 }), {});

  const payload = buildDoctorCreatePayload(state);
  assert.deepEqual(payload, {
    targetUserId: "auth-user-123",
    licenseNumber: "MED-100",
    licenseCountry: "US",
    clinicAssignments: [
      {
        clinicId: CLINIC_A,
        departmentIds: [DEPT_A1],
        primary: true,
        isActive: true,
        effectiveFrom: new Date(2026, 6, 1, 9, 30).toISOString(),
        effectiveTo: new Date(2026, 6, 1, 10, 30).toISOString(),
      },
    ],
    consultationFee: { minor: 4999, currency: "USD" },
    slotDurationMinutes: 30,
    isActive: true,
    qualifications: [
      {
        degree: "MD",
        institution: "Example University",
        year: 2016,
        documentUrl: "https://example.com/license.pdf",
      },
    ],
    bio: "General practice.",
    yearsOfExperience: 8,
  });
  assert.equal("role" in payload, false);
  assert.equal("userId" in payload, false);
  assert.match(payload.clinicAssignments[0].effectiveFrom ?? "", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/);
});

test("create payload omits blank optional fields instead of sending empty strings", () => {
  const payload = buildDoctorCreatePayload(
    form({ bio: "   ", yearsOfExperience: "", qualifications: [] }),
  );
  assert.equal("bio" in payload, false);
  assert.equal("yearsOfExperience" in payload, false);
  assert.equal("qualifications" in payload, false);
});

test("validation rejects duplicate clinics, duplicate departments, multiple active primaries, and invalid ranges", () => {
  const errors = validateDoctorForm(
    form({
      clinicAssignments: [
        assignment({ clinicId: CLINIC_A, departmentIds: [DEPT_A1, DEPT_A1], primary: true, isActive: true }),
        assignment({ clinicId: CLINIC_A, departmentIds: [DEPT_A2], primary: true, isActive: true }),
      ],
    }),
    { mode: "edit", catalog: catalog(), todayYear: 2026 },
  );

  assert.ok(errors["clinicAssignments.0.departmentIds"]);
  assert.ok(errors["clinicAssignments.1.clinicId"]);
  assert.equal(errors.clinicAssignments, "At most one active assignment can be marked as primary.");

  const rangeErrors = validateDoctorForm(
    form({ clinicAssignments: [assignment({ effectiveFrom: "2026-07-01T10:00", effectiveTo: "2026-07-01T09:00" })] }),
    { mode: "edit", catalog: catalog() },
  );
  assert.ok(rangeErrors["clinicAssignments.0.effectiveTo"]);
});

test("validation checks backend field limits, HTTPS document URLs, and inactive references", () => {
  const errors = validateDoctorForm(
    form({
      targetUserId: "   ",
      licenseNumber: "",
      licenseCountry: "USA",
      consultationFeeMinor: "-5",
      consultationFeeCurrency: "US",
      slotDurationMinutes: "481",
      yearsOfExperience: "1.5",
      bio: "x".repeat(2001),
      qualifications: [{ degree: "", institution: "X", year: "2030", documentUrl: "http://example.com/doc" }],
      clinicAssignments: [assignment({ isActive: true, clinicId: CLINIC_B, departmentIds: [DEPT_B1] })],
    }),
    { mode: "create", catalog: catalog(), todayYear: 2026 },
  );

  assert.ok(errors.targetUserId);
  assert.ok(errors.licenseNumber);
  assert.ok(errors.licenseCountry);
  assert.ok(errors["consultationFee.minor"]);
  assert.ok(errors["consultationFee.currency"]);
  assert.ok(errors.slotDurationMinutes);
  assert.ok(errors.yearsOfExperience);
  assert.ok(errors.bio);
  assert.ok(errors["qualifications.0.degree"]);
  assert.ok(errors["qualifications.0.year"]);
  assert.ok(errors["qualifications.0.documentUrl"]);
  assert.ok(errors["clinicAssignments.0.isActive"]);

  const inactiveDeptErrors = validateDoctorForm(
    form({ clinicAssignments: [assignment({ isActive: true, departmentIds: [DEPT_A2] })] }),
    { mode: "edit", catalog: catalog() },
  );
  assert.ok(inactiveDeptErrors["clinicAssignments.0.isActive"]);

  const inactiveAssignmentAllowed = validateDoctorForm(
    form({ clinicAssignments: [assignment({ isActive: false, clinicId: CLINIC_B, departmentIds: [DEPT_B1], primary: false })] }),
    { mode: "edit", catalog: catalog() },
  );
  assert.deepEqual(inactiveAssignmentAllowed, {});
});

test("patch payload includes only changed fields and sends explicit null when clearing nullable fields", () => {
  const initial = form({
    bio: "Existing bio",
    yearsOfExperience: "5",
    licenseNumber: "MED-100",
    licenseCountry: "US",
    consultationFeeMinor: "4999",
    consultationFeeCurrency: "USD",
    slotDurationMinutes: "30",
    qualifications: [{ degree: "MD", institution: "Example University", year: "2016", documentUrl: "" }],
    clinicAssignments: [assignment({ effectiveFrom: "2026-07-01T09:30", effectiveTo: "" })],
  });
  const next = {
    ...initial,
    bio: "   ",
    yearsOfExperience: "",
    clinicAssignments: [
      assignment({
        clinicId: initial.clinicAssignments[0].clinicId,
        departmentIds: [DEPT_A1, DEPT_A2],
        primary: true,
        isActive: true,
        effectiveFrom: "2026-07-01T09:30",
        effectiveTo: "",
      }),
    ],
  };

  const patch = buildDoctorPatchPayload(next, initial);
  assert.deepEqual(patch, {
    bio: null,
    yearsOfExperience: null,
    clinicAssignments: [
      {
        clinicId: CLINIC_A,
        departmentIds: [DEPT_A1, DEPT_A2],
        primary: true,
        isActive: true,
        effectiveFrom: new Date(2026, 6, 1, 9, 30).toISOString(),
      },
    ],
  });
  assert.equal("role" in patch, false);
  assert.equal("isActive" in patch, false);
  assert.equal("targetUserId" in patch, false);

  assert.deepEqual(buildDoctorPatchPayload(initial, initial), {});
});

test("local datetime conversion produces ISO 8601 UTC and round-trips to local input format", () => {
  const local = "2026-07-01T09:30";
  const converted = localDateTimeToIso(local);
  assert.equal(converted.ok, true);
  if (converted.ok) {
    const localDate = new Date(2026, 6, 1, 9, 30);
    assert.equal(converted.iso, localDate.toISOString());
    assert.equal(isoToLocalDateTime(converted.iso), local);
    if (localDate.getTimezoneOffset() !== 0) {
      assert.notEqual(Number(converted.iso.slice(11, 13)), 9);
    }
  }
  assert.deepEqual(localDateTimeToIso(""), { ok: true, iso: null });
  assert.equal(isoToLocalDateTime(null), "");
  assert.deepEqual(localDateTimeToIso("2026-02-30T10:00"), { ok: false });
  assert.deepEqual(localDateTimeToIso("not-a-date"), { ok: false });
});

test("ambiguous 503 and network failures are flagged without automatic retry guidance", () => {
  const ambiguous = getDoctorApiErrorGuidance(503, "Doctor onboarding state is ambiguous. Please retry or inspect the account.");
  assert.equal(ambiguous.ambiguous, true);
  assert.match(ambiguous.detail, /Do not automatically retry/);

  const conflict = getDoctorApiErrorGuidance(409, "Doctor profile already exists for this user but onboarding is incomplete. Use retry promotion.");
  assert.equal(conflict.ambiguous, false);
  assert.match(conflict.detail, /Retry role promotion/);

  assert.equal(getDoctorApiErrorGuidance(401, "Unauthorized").ambiguous, false);
  assert.equal(getDoctorApiErrorGuidance(403, "Forbidden").ambiguous, false);
  assert.equal(getDoctorApiErrorGuidance(404, "Not found").ambiguous, false);
  assert.equal(getDoctorApiErrorGuidance(0, "Failed to fetch").ambiguous, true);
});
