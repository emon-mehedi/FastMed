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

## Candidate Resource Groups (Not Finalized)

| Resource group (provisional) | Purpose (provisional) | Operations | Auth requirement | Status |
| --- | --- | --- | --- | --- |
| Users / Profiles | Account profile data | Self profile read/update implemented; admin/user management TBD | Protected | Partial (Stage 06A) |
| Clinics / Departments | Clinic and department catalog for provider/booking foundations | Admin CRUD (no hard delete), authenticated read/list with pagination; active-only by default | Read: authenticated; Write: admin | Partial (foundation milestone) |
| Providers | Provider profiles and availability | To be defined | To be defined | Planning only |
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
