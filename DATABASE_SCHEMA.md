# Database schema plan

This document describes the target PostgreSQL/Prisma model. The current app stores JSON in `data/expertos-db.json`; these tables are not yet implemented.

## Conventions

Use UUID primary keys, UTC timestamps, explicit status enums, foreign keys, and indexes for tenant-scoped access. Every tenant-owned entity includes `organization_id`. Use soft deletion only where retention policy permits; otherwise define verifiable deletion and audit behavior. Store files in private object storage, not database blobs.

## Core entities

- `User`: identity-provider subject, normalized email, display profile, lifecycle timestamps. Passwords remain with the identity provider.
- `Organization`: name, legal country, plan and lifecycle state.
- `Membership`: organization, user, role, status; unique (organization_id, user_id).
- `Invitation`: organization, normalized email, role, hashed token, expiry, acceptance/revocation timestamps.
- `Case`: organization, industry, workflow, title, status, priority, jurisdiction, assignee, due date.
- `Task`: organization, case, assignee, status, due date, completion metadata.
- `Document`: organization, case, opaque storage key, media type, byte size, checksum, scan state, processing state, retention metadata.
- `Extraction`: organization, document, schema version, provider/model metadata, validated result, status, error category.
- `Evidence`: organization, source document/extraction, page/section, excerpt or span, confidence, provenance.
- `KnowledgeArticle`: organization or explicitly global approved scope, jurisdiction, version, approval state, source and effective dates.
- `KnowledgeChunk`: article, organization scope, embedding vector, content span; retrieval must enforce scope before similarity search.
- `ValidationResult`: organization, case, rule/version, result, evidence references, created timestamp.
- `Recommendation`: organization, case, validated output, model/prompt/schema version, evidence, uncertainty, review state.
- `HumanReview`: organization, recommendation/task, reviewer, decision, rationale, timestamps.
- `Feedback`: organization, task/case, submitter, correction, approval state, privacy classification.
- `EvaluationCase`: approved, sanitized regression case with expected assertions and provenance.
- `AuditEvent`: organization, actor, action, target, request/correlation ID, minimal metadata, timestamp; append-only.
- `UsageRecord` and `Subscription`: organization, metered event, period, provider identifiers and status.

## Tenant isolation

- Add a composite key or foreign key strategy that prevents cross-organization references.
- Set transaction-scoped tenant context and enforce PostgreSQL row-level security for tenant tables.
- Avoid unscoped generic reads. Repository methods require organization ID and return only tenant-owned rows.
- Global knowledge requires a separate explicit scope and approval path; tenant retrieval may include it only when policy allows.
- Test cross-tenant denial for reads, writes, object access, queue jobs, and search.

## Migration plan

Create a baseline migration, then migrate JSON records with stable ID mapping, validation, counts, checksums, and a rollback/restore plan. Do not delete the existing data file until reconciliation and backup are verified.
