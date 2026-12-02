# EXPERTOS — Architecture & Engineering Documentation

## 1. Product Overview

EXPERTOS is a multi-tenant B2B **AI Expert Workforce Platform** designed around one shared intelligence engine serving four distinct industry workspaces:

1. **EXPERTOS Trade (`trade`)** — Import/export documentation, PO/Commercial Invoice/Packing List cross-checking, HS code & Incoterms verification, and customs discrepancy escalation.
2. **EXPERTOS Claims (`claims`)** — Insurance claim intake (FNOL), policy coverage period verification, deductible exposure arithmetic, missing evidence checklists, and claims-handler approval gates.
3. **EXPERTOS Medical (`medical`)** — Medical billing packet completeness checks, CPT/ICD-10 syntax validation, EOB/ERA arithmetic reconciliation, denial analysis, and qualified coder/clinician review gates.
4. **EXPERTOS Finance (`finance`)** — Invoice/receipt arithmetic validation, ledger debit/credit balancing, tax ID evidence verification, workpaper preparation, and licensed tax/accounting professional sign-off.

---

## 2. Codebase Module Layout

### Shared Domain Contracts (`shared/`)
- `shared/types.ts` — Strong TypeScript interfaces and union types shared across client and server (`User`, `Organization`, `Membership`, `CaseRecord`, `DocumentRecord`, `ExtractedFact`, `DeterministicValidationResult`, `TaskRecord`, `AiConversationMessage`, `HumanApprovalItem`, `KnowledgeArticle`, `EvaluationCase`, `AuditEvent`, `IntegrationStatusItem`).
- `shared/industries.ts` — Authoritative domain packs for all 4 industries: workflow templates, document classifications, deterministic rule descriptors, regulatory readiness notes, and human accountability boundaries.

### Backend Server Runtime (`server.ts` & `server/`)
- `server.ts` — Express server entry point serving `/api/*` endpoints and Vite dev middleware (or production `dist/` static bundle) on port `3000`.
- `server/config/env.ts` — Environment configuration and live external-credential inspection (`getIntegrationStatuses()`).
- `server/services/auth.ts` — Password hashing via Node `crypto.scrypt` + per-user random salts + `crypto.timingSafeEqual`; HMAC-SHA256 signed `Authorization: Bearer` tokens; `requireAuth`, `requireOrgMember`, and `requireRole` RBAC middleware.
- `server/data/store.ts` — Tenant-scoped persistence layer (`data/expertos-db.json`) with atomic writes and path-confined file storage (`data/uploads/<orgId>/`). Every query filters strictly by `req.activeOrgId`.
- `server/domain/validators.ts` — Server-side deterministic validation engine executed in code (not left to free-form LLM output) for arithmetic, cross-document quantity matching, policy date windows, CPT/ICD syntax, and required-document completeness.
- `server/domain/syntheticPack.ts` — Explicit, optional synthetic evaluation fixture generator (`SYNTH-TRD-001`), never loaded automatically into customer workspaces.
- `server/services/gemini.ts` — Server-side `@google/genai` client (`gemini-4-hydrogen`, `User-Agent: aistudio-build`) providing structured JSON document extraction (`extractDocumentWithAI`) and grounded expert guidance (`runExpertGuidance`) with source citations and explicit uncertainty disclosures.
- `server/routes/authRoutes.ts` — Account registration, login, and session verification (`/api/auth/*`).
- `server/routes/orgRoutes.ts` — Organization onboarding, settings updates, team directory, invite token generation/acceptance, and role assignment (`/api/orgs/*`).
- `server/routes/workspaceRoutes.ts` — Cases, documents (upload/extract/authenticated preview), tasks, AI expert guidance, human approval queue, knowledge center, analytics, and integration status (`/api/*`).

### Frontend Application (`src/`)
- `src/services/apiClient.ts` — Typed HTTP client holding the Bearer token strictly in JavaScript memory (never `localStorage` or `sessionStorage`).
- `src/components/ui/Primitives.tsx` — Reusable enterprise UI primitives separating provenance (`Extracted Fact`, `Deterministic Validation`, `AI Suggestion`, `Human Decision`), status indicators, modals, empty states, and error banners.
- `src/components/layout/AppShell.tsx` — Global sidebar navigation, multi-organization switcher, and 3-zone top bar.
- `src/components/cases/NewCaseModal.tsx` — Structured case creation across all four industry verticals.
- `src/screens/` — Complete authenticated 15-screen experience:
  1. `AuthScreen.tsx` (Login & Account Creation)
  2. `OnboardingScreen.tsx` (Organization Onboarding & Invite Acceptance)
  3. `OverviewDashboard.tsx` (Main Operations Dashboard)
  4. `WorkspaceSelectionScreen.tsx` (Industry Workspace Selection)
  5. `IndustryDashboard.tsx` (Trade, Insurance, Medical, and Finance Dashboards)
  6. `TasksAndCasesScreen.tsx` (Unified Tasks & Cases Directory)
  7. `CaseDetailView.tsx` (Case Detail, Provenance, Deterministic Checks & Escalation)
  8. `DocumentCenterView.tsx` (Document Center, PDF/Image/CSV Viewer & Extraction)
  9. `AiExpertWorkspaceView.tsx` (Evidence-Linked AI Expert Conversation)
  10. `ApprovalQueueView.tsx` (Role-Gated Human Review & Evaluation Capture)
  11. `KnowledgeCenterView.tsx` (Approved SOPs, Rules & Evaluation Cases)
  12. `AnalyticsView.tsx` (Operational Metrics, Evaluation Suite & Audit Log)
  13. `SettingsView.tsx` (Team, Organization, Billing & Credentials Status)

---

## 3. Human Accountability & Non-Autonomous Guardrails

- **No Autonomous Regulated Actions**: Customs declarations, insurance coverage/settlement determinations, medical coding/clinical decisions, and tax filings cannot be finalized autonomously by AI or by `operator` roles.
- **Role-Enforced Human Review Gate**: `POST /api/approvals/:approvalId/decide` requires `admin`, `supervisor`, or `specialist` membership and a mandatory written rationale.
- **Continuous Evaluation Loop**: Any approval marked `approved_with_edits` or `rejected` automatically creates a regression `EvaluationCase` linking the AI proposal, human correction, and reviewer rationale.

---

## 4. Infrastructure Integrations Requiring External Credentials

The current foundation runs on the Node.js Express runtime with server-side file persistence (`data/`) and `@google/genai` when `GEMINI_API_KEY` is present. For multi-node production deployment, configure the following external credentials in server environment variables (never exposed to browser code):

| Integration | Required Environment Variables | Current Foundation Mode |
|---|---|---|
| Gemini AI Runtime | `GEMINI_API_KEY` | Active when `GEMINI_API_KEY` is configured in server environment |
| PostgreSQL + pgvector | `DATABASE_URL` | Local JSON persistence (`data/expertos-db.json`) |
| Encrypted Object Storage (S3/GCS) | `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY` | Path-confined server filesystem (`data/uploads/`) |
| Enterprise SSO (OIDC/SAML) | `SSO_ISSUER_URL`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` | Server-side `scrypt` email/password + HMAC Bearer sessions |
| Transactional Email (SMTP) | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | In-app invitation tokens |
| Subscription Billing (Stripe) | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Plan selection & local usage telemetry |
| Industry Connectors (EDI, Claims Admin, FHIR/X12, Accounting ERP) | `TRADE_EDI_API_KEY`, `CLAIMS_ADMIN_API_URL`, `FHIR_CLIENT_ID`, `ACCOUNTING_ERP_CLIENT_ID` | Manual document upload & export |
