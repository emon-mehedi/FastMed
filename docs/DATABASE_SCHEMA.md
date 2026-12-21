# Database Schema

## Status

**Initial planning document — no schema is finalized.** MongoDB Atlas will be used as the database. The entries below are placeholders to guide future design work and must not be treated as implemented collections, fields, indexes, or relationships. Mongoose connectivity through `MONGODB_URI` is implemented; no application models, validation, or indexes have been created yet.

## Conventions to Confirm

- Naming style for databases, collections, and fields.
- ID strategy (for example, MongoDB `ObjectId` versus application-level IDs).
- Timestamp fields (for example, `createdAt` / `updatedAt`).
- How references between collections are represented.
- Validation approach and where it is enforced (backend model or service layer).

## Candidate Collections (Not Finalized)

| Collection (provisional) | Purpose (provisional) | Fields | Status |
| --- | --- | --- | --- |
| Users | Store account identity and role information | To be defined | Planning only |
| Sessions / Auth records | Support Better Auth authentication | To be defined by Better Auth integration | Planning only |
| Providers | Store provider profiles and practice details | To be defined | Planning only |
| Appointments | Store booking, scheduling, and status information | To be defined | Planning only |
| Consultations | Store telehealth consultation records | To be defined | Planning only |
| Payments | Store Stripe payment references and status | To be defined | Planning only |
| AI interactions | Store records related to Gemini API features | To be defined | Planning only |

## Relationships (To Be Designed)

- User ↔ Provider profile linkage.
- User ↔ Appointments (as patient and possibly as provider).
- Appointments ↔ Consultations.
- Appointments / Users ↔ Payments.
- Access rules for who may read or write consultation data.

## Indexes and Constraints (To Be Designed)

- Unique constraints needed for account identity.
- Indexes supporting appointment lookup by participant, date, and status.
- Constraints preventing conflicting appointment bookings.
- Indexes supporting payment lookup by Stripe identifiers.

## Open Questions

- Which fields are required versus optional for each collection?
- What lifecycle states apply to appointments, consultations, and payments?
- What data retention and privacy rules apply to consultation records?
- How will schema validation be shared between backend layers?

## Change Log

- Initial placeholder document created; no finalized schema.
- 2026-12-21: Recorded that Mongoose connectivity is implemented while the schema remains unplanned.
