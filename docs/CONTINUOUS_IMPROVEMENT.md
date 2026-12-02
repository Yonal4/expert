# Continuous Improvement and Evaluation

## Feedback lifecycle

Employees and specialists submit corrections, approved suggestions, or rejected suggestions against an AI run, case, workflow, and optional task. The API checks that the referenced AI run belongs to the selected organization and case, and that the chosen field exists in its output. A feedback record starts in `submitted`; its value is not treated as truth.

Only an organization admin or supervisor can approve or reject pending feedback. Review decisions are recorded with the reviewer, rationale, timestamp, and an audit event. A database trigger creates a reusable evaluation case only for approved corrections or approved suggestions. Rejected suggestions remain in feedback history and never become expected answers.

Evaluation cases retain the original workflow input snapshot inside the same organization’s RLS boundary. Inputs reference the tenant’s original private documents; the evaluation API rechecks organization, case, and clean scan state before reading them. Medical evaluation also rechecks the organization’s healthcare privacy verification. No cross-organization export or training path is implemented.

## Prompt and domain configuration versions

Draft versions are scoped to an organization and industry and store the system prompt plus a JSON domain configuration. Drafts do not change production behavior. Industry analysis uses the organization’s active version when one exists and otherwise uses the platform default. Safety instructions are appended after tenant-authored prompt/configuration content.

Version records are kept when retired. Release is a database RPC restricted to organization admins. It requires a passing evaluation run for the same draft and industry. Evaluation rows can only be inserted by the server using `SUPABASE_SERVICE_ROLE_KEY`; direct inserts by signed-in users are revoked. The release RPC also requires the `server_verified` marker. Existing evaluation rows from before this hardening migration remain unverified and must be rerun before release. At least five approved evaluation cases must exist; the candidate must not lower exact-field accuracy or increase validation/cannot-determine errors compared with the active version. Each release records approver, rationale, previous version, and evaluation. An admin can explicitly roll back to a previously released version; rollback is also audited. A single correction cannot satisfy the minimum evaluation sample requirement.

## Evaluation behavior

A regression run evaluates at most 20 approved cases for the selected industry. For each case it invokes the configured provider against the current active prompt (or platform default) and the draft prompt, then compares the expected corrected field value. Results include old/new accuracy, accuracy delta, validation/cannot-determine error rates, escalation rates, average latency, token totals, and per-case outcomes. Runs with fewer than five cases are marked `insufficient_cases` and cannot be released. A provider error prevents a partial report from being saved.

Evaluation calls use the configured model and incur model usage costs. Evaluation reports store token totals; standard analysis runs keep provider/model/token/latency data in `industry_ai_runs`. Avoid repeated evaluation runs when the case set and draft have not changed.

## Dashboard metrics

The Continuous Improvement workspace reports per-industry:

- Extraction accuracy from approved evaluation labels only; it displays “Not enough approved evaluation cases” when no evaluation denominator exists.
- Validation error, human correction, escalation, and task completion rates.
- Average processing time.
- Evaluation reports by prompt version, release approvals, and rollback history.

Rates include sample sizes so small or empty datasets are visible. These operational metrics are not a claim of independently validated model accuracy.

## API surface

All endpoints require an authenticated member and organization context:

- `GET /organizations/:orgId/improvement` — tenant-scoped feedback, prompt versions, evaluation reports, approvals, and metrics.
- `GET /organizations/:orgId/improvement/ai-runs` — recent run choices for feedback capture.
- `POST /organizations/:orgId/improvement/feedback` — submit employee feedback.
- `PATCH /organizations/:orgId/improvement/feedback/:feedbackId` — supervisor/admin review.
- `POST /organizations/:orgId/improvement/prompts` — create a versioned draft.
- `POST /organizations/:orgId/improvement/evaluations` — compare a draft with its active baseline.
- `POST /organizations/:orgId/improvement/prompts/:promptId/release` — admin-authorized release after a passing evaluation.
- `POST /organizations/:orgId/improvement/prompts/:promptId/rollback` — admin-authorized restore of a released version.

Request payloads are validated with strict Zod schemas. Database policies enforce tenant membership and role checks in addition to API authorization.

## Testing

`scripts/run-continuous-improvement-tests.ts` uses synthetic values to test strict feedback/prompt schemas, approval rationale requirements, empty evaluation handling, dashboard metric calculations, and old/new comparison. CI also applies all PostgreSQL migrations and runs the tenant-isolation suite. The security test verifies authenticated users cannot directly insert evaluation-run rows.

## Limitations and data handling

Feedback approval is a human quality-control step, not an automatic guarantee of correctness. Use source evidence and qualified review before approval. The evaluation metric currently uses exact normalized field-value matching and does not assess semantic equivalence or domain-specific legal correctness. Scores should be interpreted alongside sample sizes and human review.

Evaluation snapshots may contain tenant business data, and medical data may be sensitive. Access remains organization-scoped, and the medical workflow is blocked unless the organization’s healthcare privacy verification is active. Apply the organization’s retention and privacy policy to snapshots and logs. The system does not train a model on feedback or move feedback between tenants.
