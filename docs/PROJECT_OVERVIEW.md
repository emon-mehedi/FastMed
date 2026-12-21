# Project Overview

## Purpose

FastMed is a full-stack healthcare appointment booking and telehealth platform. It is intended to let patients discover healthcare providers, book and manage appointments, consult with providers remotely, and pay for services through a single application.

This document records the project requirements and the proposed architecture at a planning level. Detailed schemas and endpoints are intentionally kept as drafts in `DATABASE_SCHEMA.md` and `API_DOCUMENTATION.md`.

## Requirements

### Functional Requirements (Proposed)

> These are candidates for scoping and are not yet finalized or implemented.

- **Accounts and authentication**
  - Patient and provider accounts with role-based access.
  - Secure sign-up, sign-in, and session handling using Better Auth.
  - JWT-based protection for backend API routes.
- **Provider discovery and scheduling**
  - Provider profiles with specialty, availability, and relevant details.
  - Appointment booking, rescheduling, and cancellation.
  - Conflict prevention so a time slot is not double-booked.
- **Telehealth**
  - Remote consultation support (to be detailed during planning).
  - Consultation notes and history, subject to access controls.
- **Payments**
  - Payment collection for consultations using Stripe.
  - Payment status tracking and basic records for transactions.
- **AI features**
  - Google Gemini API integration for support features (specific use cases to be defined during planning).
- **User experience**
  - Responsive web interface with support for dark and light themes.
  - Accessible in-app feedback and confirmation flows (no browser dialogs).

### Non-Functional Requirements (Proposed)

- TypeScript across frontend and backend to share types and reduce errors.
- Modular, reusable code with clear boundaries between layers.
- Secrets supplied through environment variables only; never committed to source.
- No fake or nonfunctional features; features are delivered end to end or deferred.
- Avoid unnecessary dependencies and duplicated logic.

## Proposed Architecture

### Monorepo Layout

```
FastMed/
├── client/   # Next.js App Router frontend
├── server/   # Express.js + TypeScript backend
└── docs/     # Documentation
```

The frontend and backend live in the same repository to keep shared types, tooling, and documentation close together. Each application owns its own configuration and dependencies. Both applications are scaffolded; backend database connectivity is configured through `MONGODB_URI`.

### Frontend (`client/`)

- **Framework:** Next.js with the App Router.
- **Styling:** Tailwind CSS with shadcn/ui components.
- **Themes:** Dark and light mode support.
- **Responsibilities:** Rendering pages, handling user interactions, calling the backend API, and managing client-side state. All user feedback and confirmations use in-app components rather than `alert()`, `confirm()`, or `prompt()`.

### Backend (`server/`)

- **Runtime:** Express.js with TypeScript.
- **Layering:** Strict **Route → Controller → Service → Model** flow.
  - **Route:** Defines paths and attaches middleware (including JWT protection).
  - **Controller:** Handles request/response details and delegates to services.
  - **Service:** Contains business logic and orchestration.
  - **Model:** Handles data access and persistence concerns.
- **Responsibilities:** Authentication enforcement, business rules, data validation, integrations (Stripe, Gemini API), and database access.

### Authentication and Security

- **Better Auth** handles authentication flows.
- **JWT** protects backend API routes; protected routes validate tokens before reaching controller logic.
- All secrets (database credentials, API keys, JWT secrets) are read from environment variables and are never stored in source code.

### Data and Integrations

- **Database:** MongoDB Atlas, accessed through Mongoose from the backend model layer. The connection is established at startup using `MONGODB_URI`, closed during graceful shutdown, and its state is reported by `GET /api/health`. No application models exist yet.
- **Payments:** Stripe, integrated from the backend service layer.
- **AI:** Google Gemini API, integrated from the backend service layer.

### Data Flow (Proposed)

```
Browser (Next.js)  ──HTTP──▶  Routes (Express, JWT middleware)
                               │
                               ▼
                          Controllers
                               │
                               ▼
                           Services  ──▶ Stripe / Gemini API
                               │
                               ▼
                            Models   ──▶ MongoDB Atlas
```

## Scope Notes

- This is an initial plan; schemas, endpoints, and feature details are intentionally unresolved.
- Implementation stages and their current status are tracked in `DEVELOPMENT_PROGRESS.md`.
- A new session should begin by reading `AGENTS.md` and `SESSION_HANDOFF.md` before making changes.
