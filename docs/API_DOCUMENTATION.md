# API Documentation

## Status

**Initial planning document — product endpoint contracts remain provisional.** The backend is an Express.js + TypeScript application following the Route → Controller → Service → Model architecture. Protected API routes require a verified Better Auth JWT (`Authorization: Bearer <jwt>`). Operational/auth/profile endpoints implemented so far are documented below; other product endpoints remain unfinalized.

## Conventions to Confirm

- Base path and API versioning strategy (for example `/api/v1`).
- Request and response content types (expected: JSON).
- Error response shape and status code usage.
- Authentication scheme, token delivery, and which routes are public.
- Validation approach and where validation runs (route middleware or service layer).
- Pagination, filtering, and sorting conventions for list endpoints.

## Implemented Endpoints (Provisional)

| Method | Path | Auth | Purpose | Status |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | Public | Operational health + MongoDB status (not a product endpoint) | Implemented |
| ALL | `/api/auth/*` | Better Auth-managed | Better Auth authentication routes (sign-up/sign-in/session/JWKS/etc.) | Implemented |
| GET | `/api/me` | Bearer JWT | Current authenticated user identity + minimal profile summary | Implemented |
| GET | `/api/admin/ping` | Bearer JWT + `admin` role | RBAC example endpoint | Implemented |
| GET | `/api/profile` | Bearer JWT | Read the authenticated user's own editable profile | Implemented (Stage 06A) |
| PATCH | `/api/profile` | Bearer JWT | Update the authenticated user's own editable profile | Implemented (Stage 06A) |
| GET | `/api/clinics` | Bearer JWT | List clinics (active only by default; admin can request inactive with `includeInactive=true`) | Implemented (clinic/department foundation) |
| POST | `/api/clinics` | Bearer JWT + `admin` role | Create a clinic | Implemented (clinic/department foundation) |
| GET | `/api/clinics/:clinicId` | Bearer JWT | Get clinic detail (active only by default; admin can request inactive with `includeInactive=true`) | Implemented (clinic/department foundation) |
| PATCH | `/api/clinics/:clinicId` | Bearer JWT + `admin` role | Update mutable clinic fields / deactivate (`isActive=false`) | Implemented (clinic/department foundation) |
| GET | `/api/clinics/:clinicId/departments` | Bearer JWT | List departments for a clinic (active only by default; admin can request inactive with `includeInactive=true`) | Implemented (clinic/department foundation) |
| POST | `/api/clinics/:clinicId/departments` | Bearer JWT + `admin` role | Create a department in a clinic | Implemented (clinic/department foundation) |
| GET | `/api/clinics/:clinicId/departments/:departmentId` | Bearer JWT | Get department detail (clinic-scoped; active only by default) | Implemented (clinic/department foundation) |
| PATCH | `/api/clinics/:clinicId/departments/:departmentId` | Bearer JWT + `admin` role | Update mutable department fields / deactivate (`isActive=false`) | Implemented (clinic/department foundation) |
| POST | `/api/doctors` | Bearer JWT + `admin` role | Onboard an existing Better Auth user as a doctor (create Doctor profile + trusted role promotion) | Implemented (Stage 06C) |
| POST | `/api/doctors/:doctorId/onboarding/retry-promotion` | Bearer JWT + `admin` role | Explicitly retry incomplete onboarding role promotion (no auto-promotion) | Implemented (Stage 06C) |
| GET | `/api/doctors` | Bearer JWT + `admin` role | List doctor profiles (active only by default; admin can request inactive with `includeInactive=true`) | Implemented (Stage 06C) |
| GET | `/api/doctors/:doctorId` | Bearer JWT + `admin` role | Get doctor profile detail | Implemented (Stage 06C) |
| PATCH | `/api/doctors/:doctorId` | Bearer JWT + `admin` role | Update mutable doctor profile fields / replace assignments / deactivate (`isActive=false`) | Implemented (Stage 06C) |

### `GET /api/profile` (provisional)

- **Auth:** Required (`Authorization: Bearer <jwt>`).
- **Ownership:** Derived from verified JWT identity (`req.auth.user.id`); no user id parameter.
- **Success (200):** `{ "profile": { "userId", "displayName", "phone", "avatarUrl", "dateOfBirth", "timezone", "address", "preferredLanguage", "createdAt", "updatedAt" } }`. Nullable fields return `null`. `dateOfBirth` is returned as `YYYY-MM-DD` or `null`.
- **Errors:** `401` missing/invalid auth, `503` auth/profile infrastructure unavailable.

### `PATCH /api/profile` (provisional)

- **Auth:** Required (`Authorization: Bearer <jwt>`).
- **Ownership:** Derived from verified JWT identity (`req.auth.user.id`); request body must not contain `userId` or `role`.
- **Body (JSON object, at least one field):** editable fields only: `displayName`, `phone`, `avatarUrl`, `dateOfBirth`, `timezone`, `address`, `preferredLanguage`.
- **PATCH semantics:** omitted field = unchanged; `null` = clear nullable field. Empty strings are rejected for clearable string fields (use `null`).
- **Validation (server-side):** `displayName` trimmed non-empty string (max 80); `phone` E.164; `avatarUrl` HTTPS URL; `dateOfBirth` `YYYY-MM-DD` (UTC date-only, not future); `timezone` IANA timezone; `preferredLanguage` BCP-47 tag; `address` `null` or object with required `line1`, `city`, `postalCode`, `countryCode` (ISO 3166-1 alpha-2, normalized uppercase) and optional `line2`/`region`. Unknown top-level or address fields are rejected.
- **Success (200):** same profile shape as `GET /api/profile`.
- **Errors:** `400` invalid/unknown fields, `401` missing/invalid auth, `409` phone number conflicts with an existing profile, `503` profile/auth infrastructure unavailable.

### Clinics (clinic/department foundation, provisional)

#### `GET /api/clinics`
- **Auth:** Required (any authenticated role).
- **Query:** `page` (positive int, default `1`), `limit` (positive int, default `20`, max `100`), `includeInactive` (`true`/`false`, default `false`). `includeInactive=true` is admin-only (management view); non-admins always receive active clinics only.
- **Success (200):** `{ "clinics": [Clinic], "pagination": { "page", "limit", "total", "totalPages" } }`.

#### `POST /api/clinics`
- **Auth:** Required (`admin` only).
- **Body (JSON object):** `name` (required, trimmed, max 120), `address` (required object: `line1`, `city`, `postalCode`, `countryCode` ISO 3166-1 alpha-2, optional `line2`/`region`), `timezone` (required IANA), `phone` (optional E.164), `email` (optional email, normalized lowercase), `holidays` (optional array, default `[]`; each item: `date` local `YYYY-MM-DD`, `name` trimmed max 120, `isActive` boolean), `isActive` (optional boolean, default `true`). Unknown fields rejected.
- **Success (201):** `{ "clinic": Clinic }`.
- **Errors:** `400` invalid/unknown fields, `401` unauthenticated, `403` non-admin, `409` duplicate name+city+country.

#### `GET /api/clinics/:clinicId`
- **Auth:** Required (any authenticated role).
- **Params:** `clinicId` must be a valid ObjectId.
- **Query:** `includeInactive=true` admin-only.
- **Success (200):** `{ "clinic": Clinic }`. Inactive clinics are not returned to non-admins (404).
- **Errors:** `400` invalid id, `401`, `403` (non-admin includeInactive), `404`.

#### `PATCH /api/clinics/:clinicId`
- **Auth:** Required (`admin` only).
- **Body (JSON object, at least one field):** mutable fields only: `name`, `address`, `timezone`, `phone`, `email`, `holidays`, `isActive`. Unknown fields rejected. Omitted = unchanged. `phone`/`email` may be `null` to clear. `holidays` is a complete replacement array when provided. `address` is replaced as a whole object when provided (not null). No hard delete; use `isActive=false`.
- **Success (200):** `{ "clinic": Clinic }`.
- **Errors:** `400`, `401`, `403`, `404`, `409` duplicate name+city+country.

**Clinic shape:** `{ "id", "name", "address": { "line1", "line2"?, "city", "region"?, "postalCode", "countryCode" }, "timezone", "phone": string|null, "email": string|null, "holidays": [{ "date", "name", "isActive" }], "isActive", "createdAt", "updatedAt" }`.

### Departments (clinic/department foundation, provisional)

#### `GET /api/clinics/:clinicId/departments`
- **Auth:** Required (any authenticated role).
- **Query:** `page`, `limit` (max 100), `includeInactive` (`true` admin-only). Clinic must exist and be visible (inactive clinic hidden from non-admins as 404).
- **Success (200):** `{ "departments": [Department], "pagination": { "page", "limit", "total", "totalPages" } }`.

#### `POST /api/clinics/:clinicId/departments`
- **Auth:** Required (`admin` only).
- **Body (JSON object):** `name` (required, trimmed, max 120), `description` (optional, trimmed, max 1000), `isActive` (optional boolean). Unknown fields and client-supplied `clinicId` rejected.
- **Success (201):** `{ "department": Department }`.
- **Errors:** `400`, `401`, `403`, `404` (clinic not found), `409` duplicate name within clinic.

#### `GET /api/clinics/:clinicId/departments/:departmentId`
- **Auth:** Required (any authenticated role). Department must belong to the clinic path; mismatches/not-found return 404.
- **Success (200):** `{ "department": Department }`.

#### `PATCH /api/clinics/:clinicId/departments/:departmentId`
- **Auth:** Required (`admin` only).
- **Body (JSON object, at least one field):** mutable fields only: `name`, `description`, `isActive`. `description` may be `null` to clear. Unknown fields rejected. No hard delete; use `isActive=false`.
- **Success (200):** `{ "department": Department }`.
- **Errors:** `400`, `401`, `403`, `404`, `409`.

**Department shape:** `{ "id", "clinicId", "name", "description": string|null, "isActive", "createdAt", "updatedAt" }`.

### Doctors (Stage 06C backend provider onboarding, provisional)

**Authorization/scope (06C):** Admin-only for all doctor management endpoints. No doctor self-service and no clinic_admin doctor management in 06C. No hard-delete API.

**Trusted role/onboarding rules (server-enforced):**
- `role` is never accepted from request bodies.
- Target must be an existing Better Auth user with canonical role `patient` and no existing DoctorModel profile for normal onboarding.
- Onboarding creates the Doctor profile first, then promotes the Better Auth user role to `doctor` via trusted Better Auth 1.7.31 `internalAdapter.updateUser()` (isolated in service layer). No direct DB role mutation.
- After promotion update, the service re-reads canonical Better Auth role and only reports success when role is confirmed as `doctor`.
- If promotion fails or outcome is ambiguous, the service re-reads the target role before any cleanup. If role is already `doctor`, the newly created profile is preserved and a controlled `503` is returned (state needs inspection/retry). If role is still `patient`, compensation deletes only the Doctor profile created by that onboarding request. If role cannot be verified (infrastructure failure), the profile is preserved and a safe `503` is returned. No role grant is performed by compensation.
- Existing DoctorModel + patient role is treated as incomplete onboarding; API returns `409` and does **not** auto-promote. Use explicit retry endpoint.
- `POST /api/doctors/:doctorId/onboarding/retry-promotion` promotes only when the linked Better Auth user role is `patient`; returns idempotent success (`promoted:false`) when already `doctor`; returns `409` for `admin`/`clinic_admin` or other non-promotable roles.
- Never overwrites `admin` or `clinic_admin` roles. Never auto-promotes existing doctor profiles.
- Deactivation (`isActive:false`) does not change Better Auth roles.
- Future doctor-specific authorization must require both canonical `doctor` role and an active `DoctorModel` profile. The server-side helper (`requireActiveDoctorProfileByUserId`) enforces both checks by verifying canonical role via trusted Better Auth server-side source and confirming an active `DoctorModel` exists for the same trusted authenticated user ID; it is not exposed as a public endpoint in 06C.

#### `POST /api/doctors`
- **Auth:** Required (`admin` only).
- **Body (JSON object):** `targetUserId` (required string), `licenseNumber` (required, trimmed, max 64), `licenseCountry` (required ISO 3166-1 alpha-2, normalized uppercase), `clinicAssignments` (required non-empty array), `qualifications` (optional array), `bio` (optional string, max 2000), `yearsOfExperience` (optional non-negative integer), `consultationFee` (required `{ minor: non-negative int, currency: ISO 4217 alpha-3 }`, currency normalized uppercase), `slotDurationMinutes` (required int 1-480), `isActive` (optional boolean, default model `true`). Unknown fields rejected.
- **Clinic assignment item:** `clinicId` (ObjectId string), `departmentIds` (non-empty ObjectId string array, unique), `primary` (boolean), `isActive` (boolean, default `true`), `effectiveFrom`/`effectiveTo` (optional ISO 8601 date-time strings; `effectiveTo` must be after `effectiveFrom` when both present). Unknown fields rejected. Assignments must have unique `clinicId`s and at most one active primary assignment.
- **Assignment integrity (server-enforced):** clinic/department IDs must exist; each department must belong to the assignment clinic; active assignments require active clinic and active departments.
- **Success (201):** `{ "doctor": Doctor, "promoted": true }`.
- **Errors:** `400` invalid/unknown fields or invalid assignment references, `401` unauthenticated, `403` non-admin, `404` target user not found, `409` target role/profile not onboardable (including existing profile + patient role requiring retry) or license/profile conflict, `503` auth service unavailable / promotion failure (with compensation attempt for newly created profile).

#### `POST /api/doctors/:doctorId/onboarding/retry-promotion`
- **Auth:** Required (`admin` only).
- **Params:** `doctorId` must be a valid ObjectId.
- **Body:** empty object or omitted. Unknown fields rejected.
- **Success (200):** `{ "doctor": Doctor, "promoted": boolean }` (`promoted:false` when already doctor).
- **Errors:** `400` invalid id/body, `401`, `403`, `404` doctor profile or linked Better Auth user not found, `409` linked role is non-promotable (`admin`/`clinic_admin`/other), `503` auth service unavailable/promotion failure.

#### `GET /api/doctors`
- **Auth:** Required (`admin` only).
- **Query:** `page` (default 1), `limit` (default 20, max 100), `includeInactive` (`true`/`false`, default `false`; admin-only semantics preserved).
- **Success (200):** `{ "doctors": [Doctor], "pagination": { "page", "limit", "total", "totalPages" } }`.

#### `GET /api/doctors/:doctorId`
- **Auth:** Required (`admin` only).
- **Params:** `doctorId` must be a valid ObjectId.
- **Query:** `includeInactive=true` allows inactive profile retrieval for admin.
- **Success (200):** `{ "doctor": Doctor }`.
- **Errors:** `400`, `401`, `403`, `404`.

#### `PATCH /api/doctors/:doctorId`
- **Auth:** Required (`admin` only).
- **Body (JSON object, at least one field):** mutable fields only: `licenseNumber`, `licenseCountry`, `clinicAssignments`, `qualifications`, `bio`, `yearsOfExperience`, `consultationFee`, `slotDurationMinutes`, `isActive`. Unknown fields rejected. `bio`/`yearsOfExperience` may be `null` to clear. `clinicAssignments` is a complete replacement array when provided (same validation/integrity rules as create). No hard delete; use `isActive=false`. Role changes are not accepted.
- **Success (200):** `{ "doctor": Doctor }`.
- **Errors:** `400`, `401`, `403`, `404`, `409` license/profile conflict.

**Doctor shape:** `{ "id", "userId", "licenseNumber", "licenseCountry", "clinicAssignments": [{ "clinicId", "departmentIds": [string], "primary", "isActive", "effectiveFrom": string|null, "effectiveTo": string|null }], "qualifications": [{ "degree", "institution", "year", "documentUrl"? }], "bio": string|null, "yearsOfExperience": number|null, "consultationFee": { "minor", "currency" }, "slotDurationMinutes", "isActive", "createdAt", "updatedAt" }`.

**Audit logging (Stage 06C minimum):** structured console events are emitted for onboarding attempts/conflicts/creation, promotion attempt/success/failure, compensation deletion/failure, retry requests, profile updates/deactivation, and authorization-denied active-profile checks. Logs include IDs/field names/reason codes only (no PII, tokens, secrets, or request bodies).

## Candidate Resource Groups (Not Finalized)

| Resource group (provisional) | Purpose (provisional) | Operations | Auth requirement | Status |
| --- | --- | --- | --- | --- |
| Users / Profiles | Account profile data | Self profile read/update implemented; admin/user management TBD | Protected | Partial (Stage 06A) |
| Clinics / Departments | Clinic and department catalog for provider/booking foundations | Admin CRUD (no hard delete), authenticated read/list with pagination; active-only by default | Read: authenticated; Write: admin | Partial (foundation milestone) |
| Doctors / Providers | Doctor/provider onboarding and profile management | Admin-only onboarding, retry-promotion, list/detail, patch/deactivate (no hard delete, no self-service) | Admin (Stage 06C) | Partial (Stage 06C backend) |
| Appointments | Booking, rescheduling, cancellation, and lookup | To be defined | Protected (proposed) | Planning only |
| Consultations | Telehealth consultation records | To be defined | Protected (proposed) | Planning only |
| Payments | Stripe payment flows and status | To be defined | Protected (proposed) | Planning only |
| AI features | Endpoints using the Google Gemini API | To be defined | Protected (proposed) | Planning only |

## Endpoint Template (For Future Use)

Each endpoint should eventually document:

- **Method and path**
- **Description**
- **Authentication requirements**
- **Request parameters, body, and headers**
- **Success response**
- **Error responses**
- **Notes on business rules and side effects**

Only the endpoints listed above are currently implemented; all other endpoint contracts remain provisional.

## Architectural Notes

- Routes must stay thin: they define paths, middleware, and delegate to controllers.
- Controllers handle request/response concerns only and delegate business logic to services.
- Services contain business logic and may call Stripe, the Gemini API, or models.
- Models handle persistence against MongoDB Atlas.
- JWT validation must occur before protected controller logic runs.

## Open Questions

- Which routes are public versus protected?
- What are the exact request and response shapes for each resource?
- What error codes and messages should clients expect?
- How are role-based permissions modeled for patients and providers?
- How should webhook events (for example, Stripe) be handled and secured?

## Change Log

- Initial placeholder document created; no finalized endpoints.
- 2026-12-21: Noted the operational health endpoint and its MongoDB status reporting.
- 2026-12-23: Documented Stage 06A provisional profile self-service endpoints (`GET/PATCH /api/profile`) and current implemented auth/health endpoints.
- 2026-12-23: Documented clinic/department foundation endpoints (admin-managed CRUD without hard delete; authenticated paginated reads; admin-only `includeInactive` management view). No role-assignment endpoints added.
- 2026-12-23: Documented Stage 06C doctor management/provider onboarding backend (admin-only). Added `POST /api/doctors`, `POST /api/doctors/:doctorId/onboarding/retry-promotion`, `GET/PATCH/GET-by-id /api/doctors` with trusted server-side Better Auth role promotion, explicit retry (no auto-promotion), compensation on promotion failure, assignment integrity validation, structured audit logging, and no hard-delete/role-mutation-on-deactivation. Atlas doctor indexes remain unprovisioned/unverified.
- 2026-12-23: Stage 06C correction: documented post-promotion canonical-role verification, safer ambiguous-outcome compensation (preserve profile when role is already doctor or role cannot be verified), and corrected the future doctor-only authorization helper contract (requires canonical `doctor` role verified server-side + active Doctor profile). Atlas unique-index production gate and non-atomic role-promotion limitation remain.
