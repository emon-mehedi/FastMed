# Development Progress

Stage statuses are tracked below. Update a stage's status only when its acceptance criteria are met, and record the date of any change.

Status values: `PENDING` → `IN PROGRESS` → `COMPLETE` (or `BLOCKED` with a note).

## Stages

| # | Stage | Scope | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | Repository and documentation initialization | Create `client/`, `server/`, `docs/`, root files, and planning documents | PENDING | Initial structure is being created; verify before marking complete. |
| 2 | Frontend scaffolding | Next.js App Router, Tailwind CSS, shadcn/ui, dark/light theme support | PENDING | No dependencies installed yet. |
| 3 | Backend scaffolding | Express.js + TypeScript, Route → Controller → Service → Model structure, config and error handling | PENDING | No dependencies installed yet. |
| 4 | Database setup | MongoDB Atlas connection, model layer, validation and indexes | IN PROGRESS | Mongoose connection, graceful shutdown, health DB status, full schema design/refinement, and UserProfile/Clinic/Department/Doctor/DoctorAvailability/Appointment/Payment/PaymentTransaction/Prescription/DoctorNote models completed 2026-12-22 (Appointment corrected for slot-duration/identity consistency, query-update guard, and stronger hold/status validations; Payment/Transaction identifier normalization/index correction applied); remaining one application model (patientReviews) and live database index verification still pending. |
| 5 | Authentication | Better Auth integration and JWT protection for backend API routes | PENDING | Secrets must come from environment variables. |
| 6 | User and provider profiles | Account roles, patient and provider profile management | PENDING | Depends on stages 4 and 5. |
| 7 | Appointment booking and scheduling | Booking, rescheduling, cancellation, conflict prevention | PENDING | Endpoint details pending in `API_DOCUMENTATION.md`. |
| 8 | Telehealth consultations | Consultation records and access controls | PENDING | Scope to be defined during planning. |
| 9 | Payments | Stripe integration, payment records and status handling | PENDING | Secrets must come from environment variables. |
| 10 | AI features | Google Gemini API integration and defined use cases | PENDING | Use cases to be defined during planning. |
| 11 | Testing and quality assurance | Automated tests, type checks, linting, and manual verification | PENDING | No fake or nonfunctional features. |
| 12 | Deployment and launch preparation | Production configuration, environment setup, and release checks | PENDING | No secrets committed to source. |

## Change Log

- Initial progress tracker created with all stages marked `PENDING`.
- 2026-12-21: Stage 4 moved to `IN PROGRESS` after MongoDB Atlas connectivity work.
- 2026-12-21: Stage 4 schema design documented in `DATABASE_SCHEMA.md`; model implementation still pending.
- 2026-12-21: Stage 4 schema refinement documented (clinic-specific assignments, availability exceptions, medical data security, booking status semantics, role guidance, index review); models, validation, and index creation still pending.
- 2026-12-21: Stage 04.2.1 implemented `UserProfile`, `Clinic`, and `Department` Mongoose models with validation, timestamps, and documented indexes. Backend build and ESLint passed. Better Auth is not installed/configured, so `userId` remains `string` per the approved design; adapter verification is unresolved.
- 2026-12-21: Stage 04.2.2 implemented `Doctor` and `DoctorAvailability` Mongoose models with embedded clinic-specific assignments, recurring/exception availability rules, validation, timestamps, and documented indexes. Shared money, local-time, currency, and integer validators were added to `server/src/models/shared.ts`. Backend build, ESLint, and focused runtime validation checks passed.
- 2026-12-22: Stage 04.2.3 implemented the `Appointment` Mongoose model with immutable `slotKey` (`doctorId:startAtISO:slotDurationMinutes`), slot-occupying/historical status enums, status history, cancellation/hold fields, UTC date validation, future-start validation for new slot-occupying appointments, and the approved indexes including partial unique slot and pending-hold indexes. Backend build, ESLint, and focused runtime validation checks passed.
- 2026-12-22: Stage 04.2.3 follow-up corrections applied: added required immutable `slotDurationMinutes` with canonical slotKey suffix/endAt-duration consistency checks; strengthened slot-identity immutability (including `endAt`/`timezone`/`fee`) and document-level invariant validation; added query-update guard blocking critical-field/pipeline updates for `updateOne`/`updateMany`/`findOneAndUpdate`/`replaceOne`/`findOneAndReplace` (non-critical fields like `paymentId`/`reasonForVisit`/`consultationMode` remain query-updatable); tightened statusHistory/cancellation/hold validation; and made shared `moneySchema.minor` non-negative (compatible with existing Doctor/Appointment usage). Focused runtime checks, build, and ESLint passed; real MongoDB index/concurrency verification remains pending.
- 2026-12-22: Stage 04.2.4 implemented `Payment` and `PaymentTransaction` Mongoose models (`server/src/models/payment.model.ts`, `server/src/models/paymentTransaction.model.ts`) per approved schema: payment status enum, Stripe provider enum, money/ref/currency validation, refundedAmount default-zero handling (currency follows amount), status/amount/paidAt consistency checks, transaction provider-event idempotency index, and timeline/lookup indexes. No Stripe integration/services/routes/controllers added. Backend build, ESLint, and focused runtime validation checks passed; live MongoDB index/transaction verification not performed.
- 2026-12-22: Stage 04.2.4 follow-up correction (model-only): `stripePaymentIntentId` and `providerEventId` now normalize `null`/empty/whitespace-only values to `undefined` (valid IDs trimmed) and their partial unique indexes were strengthened with `partialFilterExpression` requiring `$exists: true, $type: "string", $gt: ""` (compound provider+providerEventId structure preserved). Focused runtime checks and server build/lint passed; actual MongoDB uniqueness enforcement not verified.
- 2026-12-22: Stage 04.2.5 implemented `Prescription` and `DoctorNote` Mongoose models (`server/src/models/prescription.model.ts`, `server/src/models/doctorNote.model.ts`) per approved schema: appointment/patient/doctor/clinic refs, prescription medication embedded validation (non-negative integer numeric fields), issuedAt/expiresAt/status validation, doctor-note sensitivity enum/default, clinical-note max lengths, and schema indexes. No services/controllers/routes/authorization workflows added. Backend build, ESLint, and focused runtime validation/index-metadata checks passed; live MongoDB index creation and cross-document integrity were not verified.
