# API documentation

## Current implementation

The API is currently mounted by Express in `server.ts`. Route modules are `server/routes/authRoutes.ts`, `orgRoutes.ts`, and `workspaceRoutes.ts`. The UI uses `src/services/apiClient.ts` and sends an in-memory bearer token plus an `x-org-id` header when configured.

The route modules are the source of truth for current endpoint paths and request fields. Keep this document synchronized with route changes; do not infer an endpoint from a UI screen. API access requires authentication except for health and explicitly public auth operations. Organization-scoped calls must verify membership and role on the server.

## API contract requirements

- Version future external APIs under `/api/v1`; preserve current routes during migration.
- Validate path, query, headers, and JSON bodies with strict schemas.
- Return consistent JSON errors: `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`.
- Return safe errors without stack traces, secrets, file paths, or raw provider output.
- Require idempotency keys for retryable create/upload/processing actions.
- Use pagination and bounded page sizes for lists.
- Return explicit status and provenance for async document and AI jobs.

## Route families

- `/api/health`: service health endpoint.
- `/api/auth/*`: registration/login/session operations.
- `/api/orgs/*`: organization settings, membership, and invitations.
- `/api/*`: workspace routes for cases, tasks, documents, knowledge, AI guidance, approvals, analytics, and integration status. Consult `workspaceRoutes.ts` for exact paths.

## Target API groups

Identity and organizations; cases/tasks; document upload/status/download; extraction jobs; approved knowledge; recommendations/evidence; human review; feedback/evaluation; audit; usage/billing; operational health/readiness. Each route group must declare auth, tenant, role, input schema, output schema, audit events, and rate limits.
