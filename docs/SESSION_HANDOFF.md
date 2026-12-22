# Session Handoff

This document explains how a new OpenCode session should resume development on FastMed.

## First Steps for a New Session

1. Read `AGENTS.md` completely and follow its permanent rules for all work.
2. Read this file, `docs/PROJECT_OVERVIEW.md`, and `docs/DEVELOPMENT_PROGRESS.md` to understand the current scope, architecture, and stage status.
3. Inspect the repository before making changes to confirm what actually exists on disk. Documentation may be ahead of or behind implementation.
4. Check `docs/DATABASE_SCHEMA.md` and `docs/API_DOCUMENTATION.md` for planned-but-unfinalized design notes. Treat them as planning inputs, not finished contracts.
5. Determine the current development stage from `docs/DEVELOPMENT_PROGRESS.md` and work on the earliest pending or in-progress stage that is unblocked.
6. Keep frontend code in `client/` and backend code in `server/`. Do not split them into separate repositories.

## Current State

- The repository has `client/`, `server/`, and `docs/` directories with the root and documentation files listed in `README.md`.
- Frontend and backend dependencies are installed. The frontend has a minimal homepage; the backend has a health endpoint.
- MongoDB Atlas connectivity is implemented through `MONGODB_URI`; check for a local `server/.env` (never committed) when verifying a live connection. A placeholder is in `server/.env.example`.
- The proposed and refined database schema is documented in `docs/DATABASE_SCHEMA.md`. Stages 04.2.1–04.2.6 implemented all 11 application Mongoose models in `server/src/models/`: `userProfile.model.ts`, `clinic.model.ts`, `department.model.ts`, `doctor.model.ts`, `doctorAvailability.model.ts`, `appointment.model.ts`, `payment.model.ts`, `paymentTransaction.model.ts`, `prescription.model.ts`, `doctorNote.model.ts`, and `patientReview.model.ts`, plus `shared.ts` for embedded address/money schemas and validators. Treat the schema document's status line as a proposal until live MongoDB index creation/verification is completed; several design decisions remain unresolved.
- Doctor links are clinic-specific through embedded `clinicAssignments`; there are no independent top-level `clinicIds`, `departmentIds`, or `primaryClinicId` fields. The model enforces at least one assignment, unique clinic ids per assignment array, at most one active primary, non-empty department lists, and effective-date ordering. Cross-document checks that each department belongs to the same clinic remain service-layer responsibilities.
- `doctorAvailabilities` stores both recurring weekly rules and date-specific `leave`, `blocked_slots`, and `additional_slots` exceptions. The precedence (clinic holiday → doctor leave → blocked slots → additional slots → remaining recurring slots) is documented but not implemented; no slot-generation or booking service exists.
- `appointments` enforces the immutable slot identity (`slotKey`, `doctorId`, `patientUserId`, `clinicId`, `departmentId`, `startAt`, `endAt`, `slotDurationMinutes`, `timezone`, `fee`), canonical slot key format (`doctorId:startAtISO:slotDurationMinutes`, no leading-zero duration suffix), UTC start/end validation, and `endAt - startAt === slotDurationMinutes * 60000`. New slot-occupying appointments (`pending`, `confirmed`, `in_progress`) must be scheduled in the future; historical statuses are allowed with past dates to preserve records. `statusHistory` is required (min 1 entry, valid dates, final `to` matches `status`), `cancellation` is required only when `status` is `cancelled` (and absent otherwise), and `holdExpiresAt` is required for `pending` (future on creation) and absent for non-pending statuses. Direct query updates are blocked for critical appointment fields/pipeline updates (`updateOne`/`updateMany`/`findOneAndUpdate`/`replaceOne`/`findOneAndReplace`); use controlled service-layer document operations for status/lifecycle/slot-identity mutations. Non-critical fields like `paymentId`, `reasonForVisit`, and `consultationMode` remain query-updatable. Transition rules and hold-expiry jobs remain service-layer concerns; no booking/payment services exist.
- `payments` stores one Stripe-backed payment record per appointment (`appointmentId` unique) with denormalized `patientUserId`/`doctorId`/`clinicId`, optional `stripePaymentIntentId` (unique when present), money fields (`amount` required; optional `feeAmount`; `refundedAmount` required, defaulted to zero with amount currency when omitted), status enum (`pending`, `requires_payment_method`, `succeeded`, `failed`, `canceled`, `refunded`, `partially_refunded`), optional `paidAt`/`failureReason`. Model validation enforces currency consistency, refunded/fee <= amount, refundedAmount zero unless refunded/partially_refunded, refunded/partially_refunded amount rules, and `paidAt` required for succeeded/refunded/partially_refunded. `stripePaymentIntentId` normalizes `null`/empty/whitespace to `undefined` (valid IDs trimmed) and its partial unique index requires a non-empty string (`$exists: true, $type: "string", $gt: ""`). No Stripe/payment service logic exists.
- `paymentTransactions` stores append-only provider event history (`paymentId` ref, `provider` enum `stripe`, optional `providerEventId`, required `type`/`status` strings, `amount` money, required `occurredAt`, optional `payloadSummary` plain object). `providerEventId` normalizes `null`/empty/whitespace to `undefined` (valid IDs trimmed); unique `{ provider, providerEventId }` is partial on non-empty string `providerEventId` (`$exists: true, $type: "string", $gt: ""`). Timeline/status/occurredAt indexes are declared. No webhook/service reconciliation logic exists.
- `prescriptions` stores one prescription per appointment (`appointmentId` unique, refs appointment/doctor/optional clinic, `patientUserId` string). Embedded `medications` require at least one item with required `name`/`dosage`/`frequency`/`durationDays`/`quantity`/`instructions` and optional `refillsAllowed`; numeric medication fields are validated as non-negative integers. `issuedAt` must be a valid UTC date not in the future; `expiresAt` (optional) must be after `issuedAt`; `status` enum is `active`/`cancelled`/`expired`; `notes` max 2000. Indexes: appointment unique, patient+issuedAt, doctor+issuedAt, status+expiresAt. No prescription services/routes/access-control workflows exist.
- `doctorNotes` stores one private note document per appointment (`appointmentId` unique, refs appointment/doctor, `patientUserId` string). `clinicalNotes` is required (max 10000); `visitSummary`/`followUpInstructions` max 2000; `diagnosisCodes` is an optional string array (code set not enforced; schema decision pending); `followUpAt` optional valid UTC date; `sensitivity` enum `normal`/`restricted` defaults to `normal`. Indexes: appointment unique, doctor+createdAt, patient+createdAt, sensitivity. No note services/routes/authorization/audit workflows exist.
- `patientReviews` stores one review per appointment (`appointmentId` unique, refs appointment/doctor, `patientUserId` string). `rating` is a required integer 1-5; `comment` is optional trimmed text (max 2000, sanitized before display at app layer); `status` enum is `pending`/`published`/`hidden`; `submittedAt` is required valid UTC date; `publishedAt` is optional but required when status is `published`. Indexes: appointment unique, doctor+status+submittedAt, patientUserId+submittedAt, status+submittedAt. No review eligibility/moderation/publication/aggregation services exist.
- Better Auth is **not installed or configured**. No auth collections or custom `User` model were created. `UserProfile.userId` is `string` per the approved design. Official docs confirm Better Auth generates string IDs by default and MongoDB collection names can be customized via `modelName`, but the actual adapter ID representation and collection naming remain unverified until authentication is integrated.
- Backend `npm run build` and `npm run lint` passed after Stage 04.2.6. Focused runtime checks (no DB connection) confirmed all implemented model invariants including new PatientReview collection name, refs, enum, rating/comment/date validation, publishedAt-required-when-published rule, and the four approved indexes. Live MongoDB Atlas index creation/uniqueness, transaction/concurrency behavior, and cross-document integrity were not verified.
- Product endpoints are **not finalized**; only the operational `GET /api/health` endpoint exists.
- Stage 4 (Database setup) is `IN PROGRESS`; see `docs/DEVELOPMENT_PROGRESS.md`.

## Rules to Preserve Across Sessions

- Use TypeScript everywhere.
- Frontend: Next.js App Router, Tailwind CSS, shadcn/ui, with dark and light themes.
- Backend: Express.js + TypeScript with strict Route → Controller → Service → Model layering.
- Authentication: Better Auth; backend API protection: JWT.
- Database: MongoDB Atlas. Payments: Stripe. AI: Google Gemini API.
- Keep code modular and reusable; avoid unnecessary dependencies and duplication.
- Never commit or hard-code secrets; use environment variables.
- Never use browser `alert()`, `confirm()`, or `prompt()`; use in-app UI instead.
- Do not build fake or nonfunctional features.
- Never change unrelated working functionality.

## Updating Documentation

- When a design decision becomes final, update the relevant planning document (`DATABASE_SCHEMA.md` or `API_DOCUMENTATION.md`) and remove the placeholder language for that section.
- When work on a stage begins or finishes, update its status and notes in `docs/DEVELOPMENT_PROGRESS.md`.
- If a new session changes the architecture, update `docs/PROJECT_OVERVIEW.md` and `README.md` so they stay accurate.
- Keep this handoff document current if the resume procedure changes.

## Environment Notes

- Required secrets and configuration belong in environment variables (for example `.env` files ignored by Git). Do not add secret values to any committed file.
- Install dependencies only when starting the corresponding implementation stage, and keep dependency choices minimal.
