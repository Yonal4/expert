# EXPERTOS product requirements

## Product

EXPERTOS gives employees AI-assisted guidance for complex operational work. It is a multi-tenant B2B platform with industry-specific workspaces, evidence, deterministic checks, and human-controlled decisions.

## Industry modules

1. Global Trade Operations: document completeness and cross-document consistency for import/export operations.
2. Insurance Claims Operations: intake, policy/document checks, missing evidence, and claims review.
3. Medical Billing Operations: billing packet checks, code-format validation, reconciliation, and qualified review.
4. Tax and Finance Operations: invoice and ledger checks, workpaper support, and qualified professional review.

All domains use shared identity, organizations, roles, cases/tasks, private documents, approved knowledge, audit, human review, evaluation, analytics, and usage controls.

## Functional requirements

- Organization onboarding, memberships, role-based access, and tenant isolation.
- Case/task lifecycle with assignment, due dates, and status history.
- Private document upload, quarantine, extraction, evidence references, and retention controls.
- Industry-specific schemas, approved knowledge, jurisdiction context, and deterministic validators.
- AI output validated against versioned schemas; evidence and uncertainty visible to users.
- Human approval for consequential actions, with immutable decision history.
- Authorized employee feedback, reviewed conversion to regression evaluation cases, and release gates.
- Analytics and subscription/usage records with clear tenant boundaries.

## Quality and safety requirements

- Validate every API input; use least privilege and server-side secrets.
- Fail closed when auth, tenant membership, or required production infrastructure is unavailable.
- Jobs must be idempotent, retryable, observable, and safe to replay.
- Never auto-train on customer information or mix tenant knowledge.
- Never claim legal, tax, medical, insurance, or customs determinations beyond evidence and approved guidance.
- No compliance certification claims without independent verification.

## Delivery phases

1. Architecture and repository assessment.
2. Secure API and configuration foundation.
3. PostgreSQL schema, migrations, repository layer, and tenant isolation.
4. Identity and organization authorization.
5. Private document pipeline and async extraction.
6. Approved knowledge and evidence-grounded AI.
7. Human review, feedback, evaluation, and audit.
8. Trade, claims, medical billing, and finance workflows.
9. Analytics, billing/usage, deployment, and operational readiness.

## Acceptance gates

Each phase requires implementation, automated tests, migration/rollback notes where relevant, updated documentation, and a review of security implications. Production data must not be used until privacy and operational controls are verified.
