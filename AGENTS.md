# AGENTS.md

Permanent development rules for the FastMed repository. These rules apply to all work performed in this repository and must be followed by every AI agent and contributor.

## Technology Stack

- **TypeScript** must be used throughout the entire project (frontend and backend).
- The **frontend and backend must remain in the same repository** (monorepo).
- The frontend uses **Next.js App Router**, **Tailwind CSS**, and **shadcn/ui**.
- The backend uses **Express.js** with **TypeScript**.
- The backend must follow the **Route → Controller → Service → Model** architecture. Keep each layer separate and do not skip layers.
- Use **Better Auth** for authentication and **JWT** for protecting backend API routes.
- Use **MongoDB Atlas** as the database.
- Use **Stripe** for payments.
- Use the **Google Gemini API** for AI features.
- Support both **dark and light themes** across the UI.

## Code Standards

- Keep code **modular and reusable**.
- **Never expose secrets in source code.** Use environment variables for all credentials and configuration.
- **Never use browser `alert()`, `confirm()`, or `prompt()`.** Use in-app UI components for all user feedback and confirmations.
- **Do not create fake or nonfunctional features.** Every feature must work end to end or be left unimplemented.
- **Avoid unnecessary dependencies and code duplication.** Prefer existing utilities over adding new packages.
- **Never modify unrelated working functionality.** Limit changes to the scope of the current task.

## Repository Layout

- `client/` — Next.js frontend application.
- `server/` — Express.js backend application.
- `docs/` — Project documentation.

See `docs/PROJECT_OVERVIEW.md` for requirements and proposed architecture, and `docs/SESSION_HANDOFF.md` for instructions on resuming development in a new session.
