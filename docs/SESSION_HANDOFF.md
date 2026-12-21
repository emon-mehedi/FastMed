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
- The proposed and refined database schema is documented in `docs/DATABASE_SCHEMA.md`. Stages 04.2.1 and 04.2.2 implemented five Mongoose models in `server/src/models/`: `userProfile.model.ts`, `clinic.model.ts`, `department.model.ts`, `doctor.model.ts`, and `doctorAvailability.model.ts`, plus `shared.ts` for embedded address/money schemas and validators. The remaining six collections (appointments, payments, paymentTransactions, prescriptions, doctorNotes, patientReviews) are **not implemented**. Treat the schema document's status line as a proposal until all models and indexes exist; several design decisions remain unresolved.
- Doctor links are clinic-specific through embedded `clinicAssignments`; there are no independent top-level `clinicIds`, `departmentIds`, or `primaryClinicId` fields. The model enforces at least one assignment, unique clinic ids per assignment array, at most one active primary, non-empty department lists, and effective-date ordering. Cross-document checks that each department belongs to the same clinic remain service-layer responsibilities.
- `doctorAvailabilities` stores both recurring weekly rules and date-specific `leave`, `blocked_slots`, and `additional_slots` exceptions. The precedence (clinic holiday → doctor leave → blocked slots → additional slots → remaining recurring slots) is documented but not implemented; no slot-generation or booking service exists.
- Better Auth is **not installed or configured**. No auth collections or custom `User` model were created. `UserProfile.userId` is `string` per the approved design. Official docs confirm Better Auth generates string IDs by default and MongoDB collection names can be customized via `modelName`, but the actual adapter ID representation and collection naming remain unverified until authentication is integrated.
- Backend `npm run build` and `npm run lint` passed after Stage 04.2.2. Runtime checks confirmed collection names, refs, declared indexes, and validation behavior for all five models without a database connection; live Atlas index creation was not verified.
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
