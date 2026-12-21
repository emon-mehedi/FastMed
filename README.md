# FastMed

FastMed is a full-stack healthcare appointment booking and telehealth platform. This repository is a monorepo containing both the frontend and backend applications.

## Repository Structure

```
FastMed/
├── client/   # Next.js App Router frontend (Tailwind CSS, shadcn/ui)
├── server/   # Express.js + TypeScript backend
└── docs/     # Project documentation
```

## Documentation

- [AGENTS.md](./AGENTS.md) — Permanent development rules for this repository.
- [docs/PROJECT_OVERVIEW.md](./docs/PROJECT_OVERVIEW.md) — Product requirements and proposed architecture.
- [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) — Database schema planning (initial).
- [docs/API_DOCUMENTATION.md](./docs/API_DOCUMENTATION.md) — API planning (initial).
- [docs/DEVELOPMENT_PROGRESS.md](./docs/DEVELOPMENT_PROGRESS.md) — Development stages and status.
- [docs/SESSION_HANDOFF.md](./docs/SESSION_HANDOFF.md) — How to resume work in a new session.

## Status

Frontend and backend scaffolding is complete. The backend includes a health endpoint and MongoDB Atlas connection handling via `MONGODB_URI`; application models, authentication, payments, and AI features are not implemented yet. See `docs/DEVELOPMENT_PROGRESS.md` for the current stage status.
