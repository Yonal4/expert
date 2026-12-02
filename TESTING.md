# Testing strategy

## Current baseline

The repository includes `scripts/run-intelligence-tests.ts` and an intelligence test suite. The package manifest's `lint` script runs TypeScript checking. The current test runner and fixtures do not by themselves verify production security, tenant isolation, or provider behavior. The new in-memory auth limiter has not been exercised in an automated test yet; add coverage when the API test harness is established.

## Required test layers

- Unit: validators, schemas, state transitions, permission rules, evidence mapping.
- API integration: auth, request validation, RBAC, tenant boundaries, audit events, safe errors.
- Database: Prisma migrations, transaction behavior, row-level security, cross-tenant denial.
- Document pipeline: file type/size boundaries, malicious input, scan failures, retries, cleanup.
- AI: Zod output validation, missing evidence, refusal/failure handling, prompt injection, jurisdiction scoping.
- Evaluation: approved sanitized regression cases and release thresholds; no customer data in unapproved fixtures.
- Frontend: key workflows, loading/error/empty states, accessibility, API contract compatibility.
- Operations: readiness, dependency outages, queue retry/dead-letter, backup restore, limits, telemetry.

## Release gates

Run relevant tests and TypeScript checks after each change. Require migration verification and security review for data/auth changes. Record commands, results, and limitations in the change summary. Never state a test passed unless it was actually run; never treat passing synthetic prompt tests as production approval.
