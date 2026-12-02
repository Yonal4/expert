# EXPERTOS architecture

## Goal

Build one multi-tenant platform for Global Trade, Insurance Claims, Medical Billing, and Tax/Finance operations. Keep a modular monolith until scale or team boundaries justify service extraction. Domain workflows share identity, organizations, documents, audit, AI orchestration, review, and evaluation foundations.

## Repository assessment (2026-12-02)

The default branch contains a React 19 + TypeScript + Vite frontend and a Node.js + Express API. Existing folders include `src/`, `server/config`, `server/data`, `server/domain`, `server/intelligence`, `server/routes`, `server/services`, and `shared/`. It also has two architecture/intelligence documents and an optional synthetic evaluation fixture.

The app has useful generated UI, four-industry contracts, deterministic validators, AI integration code, and route/service boundaries. Its persistence layer currently reads and writes `data/expertos-db.json`; it is not a PostgreSQL/Prisma implementation. The current environment config permits an ephemeral session secret, and the existing upload path is local disk. The package manifest uses Express and does not yet declare Fastify, Prisma, Supabase, BullMQ, or Zod. Existing documentation sometimes describes production-grade capabilities that still need implementation and verification.

## Target runtime

- Web: React + TypeScript, served by Vite during development and a static build in production.
- API: Node.js + TypeScript, Fastify, modular monolith.
- Database: PostgreSQL with Prisma migrations; pgvector for tenant-scoped approved knowledge retrieval.
- Identity and object storage: Supabase Auth and private Supabase Storage, with server-side authorization and short-lived signed access.
- Jobs: Redis + BullMQ for retryable extraction, indexing, and evaluation work.
- AI: official `@google/genai` SDK, server-side only; Zod validation at every model output boundary.
- Deployment: Google Cloud Run with managed PostgreSQL, Redis, and secret injection.

## Proposed module boundaries

`identity`, `organizations`, `memberships`, `permissions`, `cases`, `tasks`, `documents`, `extraction`, `knowledge`, `ai-orchestration`, `trade`, `claims`, `medical-billing`, `tax-finance`, `human-review`, `feedback`, `evaluations`, `audit`, `billing`, `notifications`, and `integrations`. Each module owns its domain rules and persistence operations; routes should remain thin adapters.

## Request and data flow

1. Authenticate the caller and resolve organization membership.
2. Validate path, query, headers, and body at the API boundary.
3. Apply role and tenant authorization before reading or writing records.
4. Persist the operation and an audit event in a transaction.
5. For files, validate size/type, quarantine and scan, then store privately. Queue extraction; never trust MIME metadata or extracted text alone.
6. AI orchestration receives only authorized context and approved knowledge. Validate the model response, attach source evidence, and keep deterministic checks outside the model.
7. Route consequential work through a human approval state machine. Record the reviewer, decision, and evidence.
8. Return a typed response that omits secrets and internal storage paths.

## Migration approach

1. Document baseline and risks (this phase).
2. Add production configuration validation, request schemas, consistent errors, rate limits, and security headers without breaking the existing UI.
3. Introduce PostgreSQL/Prisma and migrations; move domain repositories behind interfaces, then migrate tenant-owned data with reconciliation and rollback.
4. Integrate Supabase Auth and private storage; remove local production credentials and filesystem fallbacks.
5. Add durable queue workers, document quarantine and scanning, and idempotent retries.
6. Consolidate AI schemas/evidence, knowledge authorization, human review, feedback and offline evaluations.
7. Add deployment, operational telemetry, backup/restore, and security verification.
8. Complete domain workflows for all four industries behind shared controls.

## Architecture decisions

- Start as a modular monolith to keep transactions and deployment simple.
- A tenant-owned database row must carry an organization identifier and be accessed through a tenant-scoped repository.
- AI suggestions do not perform external actions or approve work.
- Keep the four industry modules in scope; stage their build-out on shared foundations.
- No customer data is used to train models automatically.
