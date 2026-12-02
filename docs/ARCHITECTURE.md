# EXPERTOS architecture and implementation status

Updated 2026-12-02 from the current `main` source.

## Runtime and boundaries

EXPERTOS is a React/TypeScript frontend with an Express/TypeScript server. Production routes use Supabase Auth, PostgreSQL REST/RPC and Supabase Storage. The legacy JSON-backed API is mounted only outside production. Frontend platform calls go through the typed API client under `src/services`; authorization is checked in server routes and again by PostgreSQL RLS and role-aware RPCs.

Industry workflows share the same organization, case, task, document, AI run, review, knowledge, audit and improvement infrastructure. Domain contracts and deterministic rules live in `shared/industryDomains.ts`. Gemini calls use the server-side `@google/genai` provider abstraction under `server/intelligence`; outputs are parsed against strict schemas and industry safety boundaries. Medical, claims and tax decisions remain subject to qualified human review.

## Database

Ordered migrations under `supabase/migrations` create shared platform tables, industry-specific tables, AI usage records, improvement/evaluation records, and evaluation release hardening. Tenant-owned rows include an organization reference, with composite tenant foreign keys where related records must share an organization. RLS policies and authorization helpers scope reads and writes. CI applies the migrations to PostgreSQL and runs tenant-isolation and improvement-security SQL suites.

## Document access status

Documents use the private `expertos-documents` Storage bucket and tenant-scoped metadata. Access and AI processing require `scan_status=clean`; uploads start pending. In the reviewed source there is no malware scanner, scan-result callback, or worker that changes pending documents to clean/rejected. As a result, newly uploaded files stay quarantined and signed download/AI paths fail closed until a trusted scanning integration is added. The bucket itself must also be provisioned in the Supabase project. The upload endpoint accepts a declared media type; file-signature inspection was not found.

Medical actions and storage processing additionally require an active healthcare privacy verification row. Normal authenticated APIs cannot create that privileged verification; configure it through an approved operator path only after privacy/security controls are in place. Do not process real patient information until the required healthcare privacy and compliance review is complete.

## Continuous improvement

Employee corrections are untrusted until reviewed by an organization supervisor/admin. Only approved corrections or approved suggestions become tenant-scoped evaluation cases. Prompts are organization and industry versioned; draft versions do not affect live runs. Evaluation runs are server-written and marked `server_verified`; signed-in users cannot insert them directly. The release RPC requires a server-verified passing result and an admin decision. Earlier evaluation rows are unverified after migration 005 and cannot authorize release; rerun them.

The metric uses exact normalized field matching and should be interpreted with sample sizes and human review. The system does not train across customer data.

## Automated verification and limits

GitHub Actions runs TypeScript lint/type checks, a Vite build, synthetic intelligence/domain/improvement checks, PostgreSQL migrations, tenant isolation SQL, and improvement security SQL. Live Gemini API behavior is not verified by the default CI run when `GEMINI_API_KEY` is absent. These checks do not provide a security audit, penetration test, or compliance certification.

## Required configuration and operational blockers

- `SUPABASE_URL` and `SUPABASE_ANON_KEY` for the platform API.
- `SUPABASE_SERVICE_ROLE_KEY` for the server-only improvement evaluation report write. Never expose this key to browser code.
- `GEMINI_API_KEY` and model configuration for live AI requests; costs depend on provider model, input size, and evaluation runs.
- Create the private `expertos-documents` Supabase Storage bucket and apply the repository’s storage policies.
- Add a trusted malware scanning integration and a server-authenticated status update path before uploaded documents can be released from quarantine.
- Configure healthcare privacy verification only after organizational privacy/security review; it does not by itself establish regulatory compliance.

## Adding an industry

Add a typed industry contract, strict output schema, isolated prompt/configuration, deterministic validation, workflow and human approval policy; register it through the shared workspace and platform APIs; add synthetic evaluation fixtures and regression tests; then add tenant-scoped migrations only when the domain requires new persistent entities. Preserve organization scoping, evidence references, audit events and human decision boundaries.


## Customer workflow implementation update (2026-12-02)

The shared case workspace now reloads saved AI runs and evidence, can copy supported extracted fields into a reviewable industry workflow draft, supports reasoned approve/approve-with-edits/return decisions, assigns review tasks to active organization members, and exports an escaped, downloadable HTML report. Completing all case tasks moves a case to `awaiting_approval`; adding or reopening work returns it to `in_review`. Final approval is blocked until tasks are complete.

Document uploads now verify basic file signatures before storage. A signed scanner/OCR callback can mark a matching pending version clean and persist extracted text/page count. Analysis reads that server-side text, and source excerpts and extracted values are checked against it. See [document processing setup](DOCUMENT_PROCESSING.md). The application does not include an antivirus or OCR worker; these files remain quarantined until an external service is deployed and configured.

Industry integration adapters now have a typed registry and health-status endpoint. The registry reports unconfigured adapters honestly. No shipping, insurer, payer, bank, ledger, or tax authority adapter is connected. See [industry integration setup](INDUSTRY_INTEGRATIONS.md).

CI includes migration and synthetic tests for citation verification, report escaping, integration status, case/task progression, and human approval gating. Live AI, scanner, and vendor-provider behavior still requires configured services and dedicated integration tests.


## Integration framework update (2026-12-02)

The organization workspace now has a searchable integrations marketplace backed by tenant-scoped connection, sync, event, activity and normalized-record tables. Connector adapters declare provider-approved scopes and PKCE support; the shared server flow records one-use OAuth state, stores tokens only as AES-256-GCM envelopes, and requires adapter-confirmed provider revocation before local disconnect. Webhooks are raw-body bounded, rate-limited, adapter-signature checked and idempotently persisted. Human approval helpers guard consequential integration actions.

The marketplace catalog covers the requested provider categories, but no third-party business adapter or background synchronization worker is registered. OAuth connect attempts remain unavailable until a provider adapter and customer credentials/approvals are configured. See [integration setup and provider requirements](INTEGRATIONS_FRAMEWORK.md).
