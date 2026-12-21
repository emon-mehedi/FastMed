# API Documentation

## Status

**Initial planning document — no product endpoints are finalized.** The backend is an Express.js + TypeScript application following the Route → Controller → Service → Model architecture, with JWT protection planned for protected API routes. An operational `GET /api/health` endpoint reports application and MongoDB connection status; it is not a product API endpoint.

## Conventions to Confirm

- Base path and API versioning strategy (for example `/api/v1`).
- Request and response content types (expected: JSON).
- Error response shape and status code usage.
- Authentication scheme, token delivery, and which routes are public.
- Validation approach and where validation runs (route middleware or service layer).
- Pagination, filtering, and sorting conventions for list endpoints.

## Candidate Resource Groups (Not Finalized)

| Resource group (provisional) | Purpose (provisional) | Operations | Auth requirement | Status |
| --- | --- | --- | --- | --- |
| Auth | Account registration, sign-in, and session support via Better Auth | To be defined | To be defined | Planning only |
| Users | Account profile data | To be defined | Protected (proposed) | Planning only |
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

No concrete endpoint entries exist yet.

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
