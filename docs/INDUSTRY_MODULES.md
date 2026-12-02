# Industry modules

EXPERTOS uses one identity, organization, case, task, private-document, approved-knowledge, AI, human-review, and audit platform. Industry code is a set of domain modules inside that shared platform. It is not four separate apps.

## Extension points

- `shared/industryDomains.ts` is the industry registry. It defines workflow types, required document classes, human-control boundaries, jurisdiction rules, AI instructions, and deterministic rule identifiers.
- `supabase/migrations/202612020002_industry_domains.sql` adds typed tenant-owned workflow tables for trade shipments, insurance claim operations, medical billing, and finance workpapers. The shared knowledge and AI-run tables are tenant-scoped too.
- `server/platform/coreRoutes.ts` validates membership, role, enabled industry, case ownership, jurisdiction, document scan state, source IDs, and request fields at the API boundary.
- `server/intelligence/intelligenceEngine.ts` combines the existing shared AI contract with the selected domain's safety instructions. Exact-jurisdiction approved knowledge is included; an unknown jurisdiction never falls back to US rules.
- `src/screens/IndustryWorkspace.tsx` renders each domain workflow using the shared case, document, review, and task records.
- `scripts/run-industry-domain-tests.ts` checks domain-specific safety rules and deterministic validation.

To add an industry, add a typed industry ID, its module registry definition and rule pack, a tenant-owned database model and RLS policies, validated routes using the shared services, a workspace screen, and synthetic regression cases. Never let domain modules introduce independent identity, storage, AI credentials, or audit paths.

## Current module behavior

- **Trade:** shipment intake and document checklist, purchase order/invoice/packing list comparison, invoice amount and quantity variance, and human exception review. Customs, tariffs, sanctions, and declarations remain human decisions.
- **Insurance:** claim intake, policy references, missing evidence, and claim summaries. Claim workflow stages contain no approve/reject outcome. Human claims staff retain coverage and settlement decisions.
- **Medical billing:** packet completeness, remittance arithmetic, eligibility/denial workflow support, coding suggestions, and appeal preparation. Clinical diagnosis and medical-necessity decisions are forbidden. Medical processing is denied at both API and database layers unless a trusted database operator records an active verification in `healthcare_privacy_verifications`.
- **Finance:** invoice/receipt workpapers, categorization, reconciliation, tax source references, and reporting drafts. No API submits returns or authorizes transactions.

## Jurisdiction and knowledge

Every saved workflow and AI run carries an explicit jurisdiction. The sentinel `UNSPECIFIED` allows evidence organization but supplies no jurisdiction-specific approved sources and instructs AI to say it cannot determine the applicable rule. Approved sources are selected by exact organization, industry, and jurisdiction match. No US fallback exists.

Knowledge begins as pending. Only an organization admin or supervisor can approve it. The versioned source reference and full text are tenant-owned and audit logged. Do not mark a source approved until its jurisdiction, effective period, and source have been checked by a qualified person.

## Document and AI flow

Documents must be attached to the selected shared case and have scan status `clean` before analysis. The workspace currently asks staff to paste verified extracted text; an OCR/extraction worker is not connected yet. The AI response and deterministic checks are stored in an immutable, tenant-scoped `industry_ai_runs` row. Evidence references include source document IDs, file names, and page/section citations. A database trigger creates a shared pending human review and a task requiring approval for every AI run.

## Deployment and privacy limits

Medical processing requires a trusted database operator to record verification in `healthcare_privacy_verifications` after reviewing the organization’s privacy controls. There is no customer-facing self-approval path. Database policies also hide medical cases, workflows, documents, tasks, reviews, and private storage until verification is active. Do not process real patient data in the non-production SQL fixtures or before this verification. This control is a deployment gate, not a certification of legal or regulatory compliance.

The private document pipeline still requires a production malware scanner to move quarantined versions to `clean`. Until then, uploads remain private and unavailable to analysis. Live Supabase and AI credentials are deployment configuration and are not included in this repository.
