# Database Schema

## Status

**Models implemented; Atlas provisioning pending.** All 11 application Mongoose models are implemented in `server/src/models/` with 52 declared indexes (16 unique, 8 partial) and registered centrally in `server/src/models/index.ts`. As of 2026-12-22, the configured MongoDB Atlas database `fastmed` contains 0 collections and 0 indexes; no collection should be treated as deployed until the opt-in provisioning workflow (`npm run provision:indexes` dry run, then `npm run provision:indexes -- --apply`) is authorized, executed, and verified. Design decisions that still require confirmation are listed at the end and are not silently resolved.

This refinement keeps the original **11 collections**. Date-specific availability exceptions are modeled as an additional document shape in `doctorAvailabilities`, and clinic-wide holidays are embedded in `clinics`, so no new collection is introduced. Decisions that still require confirmation are listed at the end and are not silently resolved.

MongoDB connectivity is already configured in `server/src/config/database.ts` through `MONGODB_URI`. Application data access will be implemented later in the backend model layer, with all future modules following **Route → Controller → Service → Model**.

## Design Conventions

- **Collection names:** plural `camelCase` (for example, `doctorAvailabilities`).
- **Application IDs:** MongoDB `ObjectId` in `_id`. Application references use the referenced collection's singular name plus `Id` (for example, `doctorId`).
- **Better Auth IDs:** stored as `string` in fields such as `userId`, matching the id returned by Better Auth. Do not convert these to `ObjectId`.
- **References:** application entities are referenced by `ObjectId`; Better Auth users are referenced by `string`. Denormalized display snapshots (for example, appointment fee) are intentional where history must be preserved.
- **Timestamps:** every application collection has UTC `createdAt` and `updatedAt` BSON `Date` fields. Point-in-time domain fields (`startAt`, `endAt`, `paidAt`, `issuedAt`, `submittedAt`) are also UTC `Date`.
- **Timezones:** recurring availability and date-specific exceptions use local wall-clock strings (`"HH:mm"` or `"YYYY-MM-DD"`) plus an IANA timezone. Concrete appointments store UTC instants plus a `timezone` snapshot of the clinic at booking time. Aggregations use the IANA timezone rather than the server's local zone.
- **Availability representation:** `doctorAvailabilities` holds both recurring weekly rules and date-specific exception rules; clinic-wide closures are embedded in `clinics.holidays`. Both rule shapes are consulted by the same slot-generation service.
- **Money:** stored as integer minor units (for example, cents) in `{ minor: number, currency: string }`, where `currency` is an ISO 4217 code. Never store monetary values as floating point.
- **Validation:** required unless marked optional. Validation belongs in Mongoose schemas with business-rule enforcement in services; unique and partial indexes are the database-level backstop, not the only validation.
- **Sensitive data:** no credentials, tokens, or secrets are stored in application collections. Better Auth owns all authentication records. Clinical notes and prescriptions require service-layer authorization, audit events, encryption in transit and at rest, and an agreed retention policy; see Medical Data Security.
- **Audit events:** every create/read/update of medical data must emit an audit event. The audit storage sink is a separate decision and is not represented as a new collection here.

## Better Auth Boundary

Better Auth owns and manages these collections:

- `user`
- `session`
- `account`
- `verification`
- Any additional collections added by Better Auth plugins

FastMed **must not** create a custom authentication `User` model or duplicate, rename, rewrite, or migrate those collections. Application profiles reference Better Auth users as follows:

- Each Better Auth user may have exactly one `userProfiles` document, linked by `userProfiles.userId` = Better Auth `user.id`.
- A doctor is a Better Auth user with a linked `doctors` document (`doctors.userId`).
- A patient is a Better Auth user without a `doctors` document; a `userProfiles` document is still expected.
- Role handling is discussed separately in Role Management; no role field is added to application profile collections by this design.
- JWT/session validation yields the Better Auth user id; services resolve that id to the application profile before applying business rules.

**To confirm before implementation:** verify from the actual Better Auth configuration and adapter the exact type/storage of `user.id` and the configured collection names. FastMed currently plans `userId: string` fields based on the documented Better Auth string id, but it does not assume that adapter internals or plugin collection names have been left at defaults. No custom auth collections are created to work around this.

## Role Management

Better Auth remains the authority for authentication and session data. The application must not let users grant themselves privileged roles. Two options were considered:

| Approach | Advantages | Risks / costs |
| --- | --- | --- |
| Profile-derived roles: infer `doctor` from the presence of a verified `doctors` profile | Single source of truth in application data; no duplicated role state | Not automatically available in Better Auth session/JWT data; every authorization check needs a profile lookup |
| Server-controlled Better Auth `additionalFields.role` with `input: false` | Role is available in Better Auth session data for middleware checks | Role state must be synchronized with application profiles; misconfiguration could expose a writable field |

**Recommendation:** use a server-controlled role value in Better Auth (for example, `additionalFields` with `input: false`) as the authorization claim, written only by trusted server code after a verified onboarding workflow. The linked `doctors` profile remains the source of truth for professional details, and a service keeps the role in sync. Sign-up, profile update, and any client-supplied input must never accept a role. Authorization decisions happen in services/middleware, not in routes or controllers.

This is a recommendation, not a finalized implementation detail; the exact mechanism must be confirmed when Better Auth is integrated.

## Entity Relationship Overview

```text
Better Auth user ──1:1── userProfiles
userProfiles ──0:1── doctors
doctors ──1:N── doctorAvailabilities (recurring rules + date-specific exceptions)
doctors ──N:M── clinics/departments via embedded clinicAssignments
clinics ──1:N── departments
clinics ──1:N── embedded holidays (clinic-wide closures)
clinics/departments ──1:N── appointments (validated against a doctor assignment)
doctors ──1:N── appointments
userProfiles / Better Auth user ──1:N── appointments (patientUserId)
appointments ──1:1── payments ──1:N── paymentTransactions
appointments ──1:1── prescriptions
appointments ──1:1── doctorNotes
appointments ──1:1── patientReviews
```

Doctor–clinic–department links are **not** three independent arrays. Each `clinicAssignments` entry binds one clinic to the department ids that are valid for that doctor at that clinic. Appointment validation uses a single active assignment so a department from a different clinic cannot be paired with the chosen clinic.

Consultation records for telehealth are intentionally not designed in this stage because their scope is still undefined in `PROJECT_OVERVIEW.md`.

## Collections

### 1. `userProfiles`

Application-specific profile data for a Better Auth user. No email, password, token, session, or role fields are stored here.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `userId` | string | Yes | Better Auth `user.id`; unique. |
| `displayName` | string | No | 1–80 characters; may differ from Better Auth name. |
| `phone` | string | No | E.164 format; unique when present. |
| `avatarUrl` | string | No | HTTPS URL. |
| `dateOfBirth` | Date | No | UTC date-only value; cannot be in the future. |
| `timezone` | string | No | IANA timezone, for example `America/New_York`. |
| `address` | object | No | Embedded `{ line1, line2?, city, region?, postalCode, countryCode }`; `countryCode` is ISO 3166-1 alpha-2. |
| `preferredLanguage` | string | No | BCP-47 tag, for example `en-US`. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ userId: 1 }` | unique | Enforce one application profile per Better Auth user and make profile lookup O(1). |
| `{ phone: 1 }` | unique partial `{ phone: { $exists: true } }` | Prevent duplicate phone numbers without blocking users who omit a phone. |
| `{ createdAt: 1 }` | normal | Support administrative listing and reporting by signup date. |

---

### 2. `doctors`

Professional profile for a Better Auth user who provides care.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `userId` | string | Yes | Better Auth `user.id`; unique; one doctor profile per auth user. |
| `licenseNumber` | string | Yes | 1–64 characters; unique together with `licenseCountry`. |
| `licenseCountry` | string | Yes | ISO 3166-1 alpha-2. |
| `clinicAssignments` | object[] | Yes | At least one clinic-specific assignment `{ clinicId, departmentIds, primary, isActive, effectiveFrom?, effectiveTo? }`; see below. |
| `qualifications` | object[] | No | Embedded `{ degree, institution, year, documentUrl? }`; `year` is a 4-digit integer not in the future. |
| `bio` | string | No | Maximum 2,000 characters. |
| `yearsOfExperience` | number | No | Non-negative integer. |
| `consultationFee` | money object | Yes | Default fee snapshot used when an appointment is created. |
| `slotDurationMinutes` | number | Yes | Positive integer used to generate bookable slots; range to be confirmed. |
| `isActive` | boolean | Yes | Default `true`; inactive doctors cannot accept new bookings. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

Each `clinicAssignments` entry contains `clinicId` (ObjectId, required), `departmentIds` (ObjectId[], required, at least one), `primary` (boolean, required), `isActive` (boolean, default `true`), and optional `effectiveFrom` / `effectiveTo` UTC dates. Every `departmentId` must reference a department whose own `clinicId` equals this entry's `clinicId`. At most one active assignment may be `primary`. A `clinicId` must appear only once in the array; this uniqueness is enforced in the model/service layer because a multikey index cannot enforce uniqueness within a single array. The independent `clinicIds`, `departmentIds`, and `primaryClinicId` fields are removed so clinic and department cannot be paired ambiguously.

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ userId: 1 }` | unique | Link exactly one doctor profile to a Better Auth user. |
| `{ licenseNumber: 1, licenseCountry: 1 }` | unique | Prevent duplicate professional licenses. |
| `{ "clinicAssignments.clinicId": 1 }` | multikey | Doctor discovery by clinic. |
| `{ "clinicAssignments.departmentIds": 1 }` | multikey | Doctor discovery by department within assignments. |
| `{ isActive: 1 }` | normal | Active doctor listings. |
| `{ createdAt: 1 }` | normal | Administrative listing. |

A compound multikey index on both `clinicAssignments.clinicId` and `clinicAssignments.departmentIds` is deliberately avoided: MongoDB does not support compound multikey indexes on parallel arrays. Clinic/department consistency is enforced by the service using the embedded entry.

Average rating is deliberately **not stored** on this collection; it is computed from `patientReviews` (see Aggregations).

---

### 3. `clinics`

Physical or virtual care locations.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `name` | string | Yes | 1–120 characters. |
| `address` | object | Yes | `{ line1, line2?, city, region?, postalCode, countryCode }`; ISO country code. |
| `timezone` | string | Yes | IANA timezone used for local clinic hours and aggregation display. |
| `phone` | string | No | E.164 format. |
| `email` | string | No | RFC-style email, normalized to lowercase. |
| `holidays` | object[] | No | Embedded clinic-wide closures `{ date, name, isActive }`; `date` is a local `"YYYY-MM-DD"` string. |
| `isActive` | boolean | Yes | Default `true`. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

`holidays` represents clinic-wide closures that apply to every doctor at the clinic. It is embedded because it is owned and queried with the clinic; if the list grows without bound, revisit a dedicated collection. Doctor-specific leave remains in `doctorAvailabilities` exceptions.

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ name: 1, "address.city": 1, "address.countryCode": 1 }` | unique | Avoid duplicate clinic records with the same name in the same city and country. |
| `{ "address.city": 1, "address.countryCode": 1 }` | normal | Location-based clinic search. |
| `{ "holidays.date": 1 }` | multikey | Look up clinic-wide closures for a date during slot generation. |
| `{ isActive: 1 }` | normal | Active clinic listings. |

---

### 4. `departments`

Clinical departments associated with clinics, for example Cardiology.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `clinicId` | ObjectId | Yes | Reference to `clinics`. |
| `name` | string | Yes | 1–120 characters; unique within a clinic. |
| `description` | string | No | Maximum 1,000 characters. |
| `isActive` | boolean | Yes | Default `true`. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ clinicId: 1, name: 1 }` | unique | Prevent duplicate department names within a clinic. |
| `{ clinicId: 1, isActive: 1 }` | normal | Department listing per clinic. |

Departments are **clinic-scoped by design**: `clinicId` is required and `(clinicId, name)` is unique. A global department catalog is not part of this design; doctor assignments must reference departments belonging to the same clinic entry.

---

### 5. `doctorAvailabilities`

Recurring weekly availability rules plus date-specific exception rules. Both shapes are stored in this collection so slot generation queries one source. Both require `doctorId`, `clinicId`, `timezone`, and `isActive`.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `ruleType` | string enum | Yes | `recurring` or `exception`. |
| `doctorId` | ObjectId | Yes | Reference to `doctors`. |
| `clinicId` | ObjectId | Yes | Reference to `clinics`; must match an active `doctor.clinicAssignments` entry. |
| `timezone` | string | Yes | IANA timezone used to interpret local times and DST. |
| `isActive` | boolean | Yes | Default `true`. |
| `dayOfWeek` | number | Conditional | Required for `recurring`; integer 0–6 where 0 is Sunday. |
| `startTime` | string | Conditional | Local `"HH:mm"`; required for `recurring` and for timed exceptions. |
| `endTime` | string | Conditional | Local `"HH:mm"`, strictly later than `startTime`; required for `recurring` and timed exceptions. |
| `slotDurationMinutes` | number | Conditional | Positive integer; required for `recurring`; may override duration for `additional_slots`. |
| `validFrom` | Date | No | First date a recurring rule applies. |
| `validUntil` | Date | No | Last date a recurring rule applies; must be after `validFrom`. |
| `date` | string | Conditional | Local `"YYYY-MM-DD"`; required for `exception`. |
| `exceptionType` | string enum | Conditional | Required for `exception`: `leave`, `blocked_slots`, `additional_slots`. |
| `reason` | string | No | Maximum 500 characters; describes leave or blocked window. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

Exception semantics:

- `leave`: doctor unavailable for the whole local date at the clinic; no `startTime` / `endTime`.
- `blocked_slots`: removes an existing window from generated slots; requires `startTime` and `endTime`.
- `additional_slots`: adds a one-time bookable window; requires `startTime`, `endTime`, and `slotDurationMinutes`.
- Clinic-wide `holidays` embedded in `clinics` apply in addition to these doctor-specific exceptions.

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ doctorId: 1, clinicId: 1, ruleType: 1, dayOfWeek: 1, startTime: 1 }` | unique partial `{ ruleType: "recurring", isActive: true }` | Prevent duplicate active weekly rules. |
| `{ doctorId: 1, clinicId: 1, date: 1, exceptionType: 1 }` | unique partial `{ ruleType: "exception", isActive: true, exceptionType: { $in: ["leave"] } }` | At most one full-day leave per doctor/clinic/date. |
| `{ doctorId: 1, clinicId: 1, date: 1, exceptionType: 1, startTime: 1 }` | unique partial `{ ruleType: "exception", isActive: true, exceptionType: { $in: ["blocked_slots", "additional_slots"] }, startTime: { $exists: true } }` | Prevent duplicate timed exceptions and speed lookup. |
| `{ doctorId: 1, clinicId: 1, ruleType: 1, isActive: 1 }` | normal | Fetch all active rules for a doctor at a clinic. |
| `{ doctorId: 1, date: 1 }` | normal | Doctor exceptions by local date. |
| `{ clinicId: 1, date: 1 }` | normal | Exceptions by clinic and date. |
| `{ clinicId: 1, dayOfWeek: 1 }` | normal | Clinic-level recurring schedule queries. |

**Validation and generation rules**

- The service rejects overlapping active recurring windows for the same doctor, clinic, and day of week.
- For a given local date, precedence is: clinic holiday → doctor `leave` → `blocked_slots` → `additional_slots` → remaining recurring slots. The service resolves DST using `timezone` and emits UTC slots.
- Concrete slots are converted to UTC and given a fixed duration so equal start times cannot represent overlapping appointments.
- Exceptions are consulted at slot-generation time; they do not modify historical appointments.

---

### 6. `appointments`

Booked appointments, including status history and a deterministic slot key used for concurrency control.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `slotKey` | string | Yes | Immutable `<doctorId>:<startAt ISO>:<slotDurationMinutes>` derived from availability. |
| `patientUserId` | string | Yes | Better Auth `user.id` of the patient. |
| `doctorId` | ObjectId | Yes | Reference to `doctors`. |
| `clinicId` | ObjectId | Yes | Reference to `clinics`; must match an active `doctor.clinicAssignments` entry. |
| `departmentId` | ObjectId | Yes | Reference to `departments`; must belong to that same assignment's `clinicId`. |
| `startAt` | Date | Yes | UTC instant. |
| `endAt` | Date | Yes | UTC instant strictly after `startAt`. |
| `timezone` | string | Yes | IANA timezone snapshot of the clinic at booking time. |
| `status` | string enum | Yes | Slot-occupying: `pending`, `confirmed`, `in_progress`. Historical: `completed`, `cancelled`, `no_show`. |
| `reasonForVisit` | string | No | Maximum 1,000 characters. |
| `consultationMode` | string enum | No | `in_person`, `video`. |
| `fee` | money object | Yes | Fee snapshot at booking; independent of later doctor fee changes. |
| `paymentId` | ObjectId | No | Reference to `payments`. |
| `holdExpiresAt` | Date | No | UTC expiry for `pending` holds; a service job cancels the hold without deleting the appointment. |
| `statusHistory` | object[] | Yes | Embedded `{ from?, to, changedAt, changedByUserId?, reason? }`; appended on every status change. |
| `cancellation` | object | No | `{ cancelledAt, cancelledByUserId, reason }`; required when `status` is `cancelled`. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Status semantics**

- **Slot-occupying:** `pending`, `confirmed`, `in_progress`. These statuses reserve the slot and are covered by the unique `slotKey` index.
- **Historical:** `completed`, `cancelled`, `no_show`. These no longer reserve a slot. `completed` and `no_show` are past-tense records; `cancelled` explicitly frees the slot.
- Allowed transitions are service-enforced: `pending` → `confirmed` / `cancelled`; `confirmed` → `in_progress` / `cancelled` / `no_show`; `in_progress` → `completed` (or `cancelled` only under an approved exception). Historical statuses are terminal.
- Every transition appends to `statusHistory`. `cancellation` is required for `cancelled`, including reason `hold_expired` for automated expiry.

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ slotKey: 1 }` | unique partial `{ status: { $in: ["pending", "confirmed", "in_progress"] } }` | Atomically block two bookings for the same slot; historical statuses are excluded. |
| `{ doctorId: 1, startAt: 1 }` | normal | Doctor agenda and conflict checks. |
| `{ patientUserId: 1, startAt: 1 }` | normal | Patient appointment history. |
| `{ clinicId: 1, startAt: 1 }` | normal | Clinic schedule reporting. |
| `{ departmentId: 1, startAt: 1 }` | normal | Department-level volume queries. |
| `{ status: 1, startAt: 1 }` | normal | Status-based listings and reporting. |
| `{ paymentId: 1 }` | normal | Look up the appointment from a payment. |
| `{ holdExpiresAt: 1 }` | partial `{ status: "pending" }` | Find expired pending holds for service-side cleanup. |

MongoDB supports `$in` in `partialFilterExpression`, so the unique partial index above is valid. The index is the authoritative race-condition guard; service availability checks only improve the user-facing error. No TTL index is used on `holdExpiresAt`: expired holds are cancelled by a service job, which preserves `statusHistory` and the appointment record.

---

### 7. `payments`

One Stripe-backed payment record per appointment.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `appointmentId` | ObjectId | Yes | Reference to `appointments`; unique. |
| `patientUserId` | string | Yes | Better Auth `user.id` of the payer. |
| `doctorId` | ObjectId | Yes | Denormalized from the appointment for reporting. |
| `clinicId` | ObjectId | Yes | Denormalized from the appointment for reporting. |
| `stripePaymentIntentId` | string | No | Stripe PaymentIntent id; unique when present. |
| `amount` | money object | Yes | Gross amount charged; non-negative. |
| `feeAmount` | money object | No | Stripe fee when available; non-negative. |
| `refundedAmount` | money object | No | Default zero; cannot exceed `amount`. |
| `status` | string enum | Yes | `pending`, `requires_payment_method`, `succeeded`, `failed`, `canceled`, `refunded`, `partially_refunded`. |
| `paidAt` | Date | No | UTC time of successful payment. |
| `failureReason` | string | No | Sanitized provider error summary; never store secrets. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ appointmentId: 1 }` | unique | Enforce one payment record per appointment. |
| `{ stripePaymentIntentId: 1 }` | unique partial `{ stripePaymentIntentId: { $exists: true } }` | Idempotent Stripe integration and webhook reconciliation. |
| `{ status: 1, paidAt: 1 }` | normal | Revenue and settlement reporting. |
| `{ patientUserId: 1, createdAt: 1 }` | normal | Patient payment history. |
| `{ doctorId: 1, paidAt: 1 }` | normal | Doctor revenue reporting. |
| `{ clinicId: 1, paidAt: 1 }` | normal | Clinic revenue reporting. |

---

### 8. `paymentTransactions`

Append-only history of Stripe events and attempts related to a payment.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `paymentId` | ObjectId | Yes | Reference to `payments`. |
| `provider` | string enum | Yes | `stripe`. |
| `providerEventId` | string | No | Stripe event id; unique with `provider` when present. |
| `type` | string | Yes | Provider event type, for example `payment_intent.succeeded`. |
| `status` | string | Yes | Provider-reported status. |
| `amount` | money object | Yes | Non-negative. |
| `occurredAt` | Date | Yes | UTC timestamp from the provider event. |
| `payloadSummary` | object | No | Sanitized event summary; no raw secrets or full card data. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ provider: 1, providerEventId: 1 }` | unique partial `{ providerEventId: { $exists: true } }` | Webhook idempotency. |
| `{ paymentId: 1, createdAt: 1 }` | normal | Transaction timeline for a payment. |
| `{ status: 1, createdAt: 1 }` | normal | Operational failure monitoring. |
| `{ occurredAt: 1 }` | normal | Reconciliation by provider time. |

---

### 9. `prescriptions`

Prescriptions issued after an appointment.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `appointmentId` | ObjectId | Yes | Reference to `appointments`; unique. |
| `patientUserId` | string | Yes | Better Auth `user.id` of the patient. |
| `doctorId` | ObjectId | Yes | Reference to `doctors`. |
| `clinicId` | ObjectId | No | Reference to `clinics` when tied to a physical location. |
| `medications` | object[] | Yes | At least one embedded `{ name, dosage, frequency, durationDays, quantity, instructions, refillsAllowed? }`; numeric fields non-negative. |
| `issuedAt` | Date | Yes | UTC; cannot be in the future. |
| `expiresAt` | Date | No | UTC; must be after `issuedAt`. |
| `status` | string enum | Yes | `active`, `cancelled`, `expired`. |
| `notes` | string | No | Maximum 2,000 characters. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ appointmentId: 1 }` | unique | One prescription per appointment. |
| `{ patientUserId: 1, issuedAt: 1 }` | normal | Patient medication history. |
| `{ doctorId: 1, issuedAt: 1 }` | normal | Doctor-issued prescription history. |
| `{ status: 1, expiresAt: 1 }` | normal | Find active or expiring prescriptions. |

**Access and audit:** prescriptions are readable only by the prescribing doctor, the patient, and explicitly authorized clinic/pharmacy roles (future). All reads and writes go through services that enforce this rule and emit audit events; no raw prescription data is exposed by routes/controllers or written to logs. See Medical Data Security for encryption, retention, and audit requirements.

**To confirm:** legal and compliance requirements for controlled substances, digital signatures, and pharmacy integrations are out of scope for this design; no compliance claim is made here.

---

### 10. `doctorNotes`

Private clinical notes written by a doctor for an appointment.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `appointmentId` | ObjectId | Yes | Reference to `appointments`; unique. |
| `doctorId` | ObjectId | Yes | Author doctor. |
| `patientUserId` | string | Yes | Better Auth `user.id` of the patient. |
| `clinicalNotes` | string | Yes | Maximum 10,000 characters; access-controlled. |
| `visitSummary` | string | No | Maximum 2,000 characters. |
| `diagnosisCodes` | string[] | No | Code set to be confirmed before use. |
| `followUpInstructions` | string | No | Maximum 2,000 characters. |
| `followUpAt` | Date | No | UTC. |
| `sensitivity` | string enum | No | `normal`, `restricted`; default `normal`. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ appointmentId: 1 }` | unique | One note document per appointment. |
| `{ doctorId: 1, createdAt: 1 }` | normal | Doctor note history. |
| `{ patientUserId: 1, createdAt: 1 }` | normal | Patient chart lookup with service-side authorization. |
| `{ sensitivity: 1 }` | normal | Restricted-note filtering. |

**Access and audit:** raw `clinicalNotes` are restricted to the authoring doctor and explicitly authorized care-team roles (future). Patients are not granted direct raw-note access by this design; a visit summary or follow-up instructions may be exposed only if a product decision allows it. All access is service-authorized and audited. See Medical Data Security.

**To confirm:** field-level encryption method, retention duration, legal hold handling, and final patient-visibility rules.

---

### 11. `patientReviews`

Patient-submitted reviews of doctors, used for rating aggregation.

| Field | Type | Required | Notes / validation |
| --- | --- | --- | --- |
| `_id` | ObjectId | Yes | Application internal id. |
| `appointmentId` | ObjectId | Yes | Reference to `appointments`; unique. |
| `doctorId` | ObjectId | Yes | Reference to `doctors`. |
| `patientUserId` | string | Yes | Better Auth `user.id` of the reviewer. |
| `rating` | number | Yes | Integer 1–5. |
| `comment` | string | No | Maximum 2,000 characters; sanitized before display. |
| `status` | string enum | Yes | `pending`, `published`, `hidden`. |
| `submittedAt` | Date | Yes | UTC. |
| `publishedAt` | Date | No | UTC; required when `status` is `published`. |
| `createdAt` | Date | Yes | UTC. |
| `updatedAt` | Date | Yes | UTC. |

**Indexes**

| Index | Type | Purpose |
| --- | --- | --- |
| `{ appointmentId: 1 }` | unique | One review per appointment. |
| `{ doctorId: 1, status: 1, submittedAt: 1 }` | normal | Published review listing and average-rating aggregation. |
| `{ patientUserId: 1, submittedAt: 1 }` | normal | Reviewer history. |
| `{ status: 1, submittedAt: 1 }` | normal | Moderation queue. |

## Medical Data Security

This section covers `doctorNotes` and `prescriptions`. It records engineering requirements, not legal compliance claims.

### Access restrictions

- Default deny: a service must explicitly authorize before reading or writing medical data; routes and controllers never query these collections directly.
- `doctorNotes`: authoring doctor; other doctors only through an explicitly authorized care-team relationship (future); patients do not receive raw notes by default.
- `prescriptions`: prescribing doctor, patient, and explicitly authorized clinic/pharmacy roles (future).
- Use field projection so sensitive fields (`clinicalNotes`, `prescription.notes`) are excluded unless the service has authorized them.
- Authorization uses server-side session/JWT identity and application relationships, never client-supplied role or patient id.

### Audit requirements

Every create, read, update, void, or export of medical data must emit an audit event capturing: actor user id, actor role, action, resource type (`doctorNote` / `prescription`), resource id, patient user id, UTC timestamp, outcome, reason, source IP, user agent, and correlation/request id. Failed access attempts must also be recorded. Medical data content must never appear in audit records or application logs. The audit event store is a separate decision (see Unresolved Design Decisions); no new collection is introduced by this refinement.

### Encryption and transport

- TLS for data in transit and Atlas encryption at rest are baseline requirements.
- Consider field-level or client-side field-level encryption for `clinicalNotes`, `prescription.notes`, and identifiers where the platform requires it. Keys must come from environment/KMS configuration and never from source.
- Do not log note content, prescription content, or secrets; sanitize errors before logging.

### Retention and visibility

- Retention duration, legal-hold behavior, and deletion/anonymization policy are decisions to confirm before implementation.
- Default recommendation: restrict or soft-delete records instead of hard-deleting medical data, with backups included in the policy.
- Patient visibility: prescriptions are patient-visible; raw doctor notes are not by default. Any summary exposure must be an explicit product decision.

No HIPAA, GDPR, or other compliance status is asserted by this document.

## Double-Booking Prevention Strategy

1. **Generate canonical slots.** Availability services start from active recurring `doctorAvailabilities` rules, then apply clinic `holidays`, doctor `leave`, `blocked_slots`, and `additional_slots`. Overlapping recurring windows are rejected; the result is a set of fixed-duration, non-overlapping UTC slots.
2. **Derive an immutable `slotKey`.** Every generated slot has a deterministic key composed of doctor id, UTC start instant, and slot duration. Appointments copy this key at creation and never change it.
3. **Enforce uniqueness in MongoDB.** The unique partial index on `appointments.slotKey` covers only slot-occupying statuses: `pending`, `confirmed`, and `in_progress`. Two concurrent creates for the same slot cannot both succeed; the loser receives a duplicate-key error that the service translates into a conflict response.
4. **Treat historical statuses as non-occupying.** `completed`, `no_show`, and `cancelled` are outside the partial index. A cancellation sets `cancellation` metadata and appends `statusHistory`, freeing the slot while retaining history.
5. **Handle rescheduling atomically.** Rescheduling cancels the old appointment and creates the new one in a MongoDB transaction on Atlas. A duplicate-key error on the new slot aborts the whole transaction, leaving the original booking intact.
6. **Expire pending holds without deletion.** `pending` appointments occupy their slot until `holdExpiresAt`. A service job finds expired holds via the partial `holdExpiresAt` index and cancels them with reason `hold_expired`; no TTL deletion removes the record.
7. **Validate transitions.** Only services change `status`; disallowed transitions (for example, `cancelled` → `confirmed`) are rejected. `statusHistory` records every change with actor and reason.
8. **Keep checks as UX, not as the guarantee.** Availability pre-checks provide friendly messages, but correctness relies on the unique partial index.
9. **Future alternative:** if variable-duration appointments become required, revisit with a dedicated slot-reservation collection using a unique `(doctorId, slotStart)` index instead of deriving equality from `slotKey`.

## Required Aggregations

These are planned pipeline shapes, not implemented code. They will live in services and use the indexes above.

### Revenue Calculation

- **Source:** `payments`.
- **Match:** `status in ["succeeded", "refunded", "partially_refunded"]` and `paidAt` in the reporting range.
- **Compute:** `grossMinor - refundedAmount.minor` per payment, grouped by month, clinic, and optionally doctor.
- **Grouping key:** `{$dateToString: { format: "%Y-%m", date: "$paidAt", timezone: "UTC" }}`.
- **Output:** `revenueMinor`, optionally divided by 100 for display using the stored ISO 4217 currency.
- **Supporting indexes:** `{ status: 1, paidAt: 1 }`, `{ clinicId: 1, paidAt: 1 }`, `{ doctorId: 1, paidAt: 1 }`.

### Monthly Appointment Volume

- **Source:** `appointments`.
- **Match:** `startAt` in range and `status != "cancelled"`.
- **Group:** month from `startAt` using the appointment `timezone` (not server local time), plus `clinicId`, `departmentId`, and `status` as needed.
- **Output:** appointment count per month and dimension.
- **Supporting indexes:** `{ clinicId: 1, startAt: 1 }`, `{ departmentId: 1, startAt: 1 }`, `{ status: 1, startAt: 1 }`.

### Average Doctor Ratings

- **Source:** `patientReviews`.
- **Match:** `status: "published"` and optional `doctorId`.
- **Group:** by `doctorId`.
- **Output:** `$avg` of `rating` and `$sum` of reviews; computed on demand rather than stored on `doctors` to avoid duplicated state.
- **Supporting index:** `{ doctorId: 1, status: 1, submittedAt: 1 }`.

## Validation Ownership

- **Model layer:** field types, required fields, string lengths, enums, numeric ranges, and embedded subdocument shapes.
- **Service layer:** cross-document rules (clinic-specific doctor/department assignment consistency, slot validity including exceptions and holidays, status transitions and pending-hold expiry, medical-data authorization and audit emission, one review per completed appointment, refund limits).
- **Database layer:** unique and partial indexes for invariants that must hold under concurrency.
- **API layer:** request-shape validation only; no business rules in routes or controllers.

## Index Review Summary

- Updated for the refined relationships: `doctors` (`clinicAssignments`), `clinics` (`holidays.date`), `doctorAvailabilities` (recurring/exception shapes), and `appointments` (slot-occupying-only partial index and pending-hold lookup).
- Reviewed and retained unchanged: `userProfiles`, `departments`, `payments`, `paymentTransactions`, `prescriptions`, `doctorNotes`, and `patientReviews`.
- No compound multikey index is defined on parallel arrays; clinic/department consistency is enforced in services.
- Uniqueness inside an embedded array (one clinic per `clinicAssignments` entry) is also enforced in the model/service layer, not by a multikey index.

## Unresolved Design Decisions

1. **Better Auth verification:** confirm `user.id` type/storage and configured collection names from the actual adapter/configuration; no assumptions about defaults.
2. **Role strategy:** confirm the recommended server-controlled role in Better Auth (for example `input: false`) versus profile-only derivation; client-assigned roles must never be accepted.
3. **Availability exception volume:** the current design embeds exceptions in `doctorAvailabilities` and holidays in `clinics`; revisit a separate collection if those arrays grow without bound.
4. **Clinic holiday ownership:** confirm embedded clinic holidays are sufficient or whether a global/shared holiday calendar is needed.
5. **Slot duration policy:** fixed per doctor (as designed) versus configurable per clinic/department or variable-length appointments.
6. **Pending hold expiry window:** confirm how long `pending` holds last and the service-job schedule; TTL deletion is not planned.
7. **Review moderation:** whether reviews are published immediately or require explicit moderation.
8. **Prescription compliance:** controlled-substance rules, digital signatures, and external pharmacy integrations; no compliance claim is made.
9. **Doctor notes security:** final field-level encryption method, retention duration, legal hold, and patient-visibility rules.
10. **Audit event store:** where audit events are persisted and retained; no new application collection is added by this refinement.
11. **Diagnosis code set:** whether to adopt ICD-10 or another coding standard.
12. **Telehealth consultation records:** deferred until their scope is defined.
13. **Payment fee/refund precision:** confirm whether Stripe fee and net revenue should be stored or derived at reporting time.

## Change Log

- Initial placeholder document created; no finalized schema.
- 2026-12-21: Recorded that Mongoose connectivity is implemented while the schema remains unplanned.
- 2026-12-21: Added the complete proposed schema design for application collections, Better Auth linkage, indexes, double-booking prevention, and required aggregations. No models were created.
- 2026-12-21: Refined the design with clinic-specific doctor assignments, recurring/date-specific availability, medical data security guidance, booking status semantics, role management guidance, and a consistent index review. Collection count remains 11; unresolved decisions are recorded explicitly.
