# EXPERTOS Shared Gemini Intelligence Layer Architecture & Test Specification

> **IMPORTANT DISCLAIMER**: Prompt testing and synthetic test harnesses validate structured JSON output contracts, escalation guardrails, and prompt-injection defenses against controlled synthetic scenarios. **This system is NOT production-ready based on prompt testing alone.** Full production readiness requires independent security penetration testing, domain-qualified human QA on real de-identified/licensed documents, regulatory/legal sign-off (e.g., HIPAA BAA for PHI in Medical, SOC 2 / ISO 27001 controls, licensed customs/tax/legal oversight), persistent database-backed audit trails, and live latency/cost monitoring.

---

## 1. Recommended Gemini Model & SDK Configuration

Configured in `server/intelligence/industryConfigs.ts` and `server/intelligence/intelligenceEngine.ts` using the official `@google/genai` SDK (`^2.x` / latest):

- **Default Operational Model**: `gemini-4-hydrogen`
  - **Reasoning Configuration**: `thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH }`
  - **Structured Output**: `responseMimeType: 'application/json'`, `responseSchema: COMMON_OUTPUT_RESPONSE_SCHEMA`
  - **Rationale**: Combines low operational latency with strong structured extraction, JSON schema adherence, and cross-document contradiction detection across Trade, Insurance, Medical, and Finance workflows.
- **Optional Deep-Reasoning Escalation Model**: `gemini-4-neon` (ThinkingLevel `HIGH`, paid tier)
  - **Rationale**: Reserved for multi-document appeals, complex policy endorsement cross-referencing, or disputed cross-border tax workpapers where deeper reasoning justifies higher compute latency/cost.
- **Deprecated Parameters Excluded**: Avoids legacy `temperature`, `topP`, `topK`, and `thinkingBudget` overrides; avoids all deprecated `gemini-1.5-*` / `gemini-2.0-*` models.

---

## 2. 10-Step Core AI Pipeline

Implemented in `server/intelligence/intelligenceEngine.ts` (`runSharedIntelligencePipeline`):

1. **Understand the employee's workflow task** (`taskType` + `userPrompt`).
2. **Identify target industry & jurisdiction** (`trade` | `insurance` | `medical` | `finance`; `jurisdiction` or `null`).
3. **Read untrusted documents, deterministic checks, and approved knowledge** (`<untrusted_document>`, deterministic validation results, `<approved_knowledge>`).
4. **Extract verifiable structured fields** with `source_document`, `page_or_section`, verbatim `evidence_text`, and `confidence`.
5. **Identify missing information** or absent required documents in `missing_information`.
6. **Compare documents for inconsistencies** (quantities, arithmetic totals, dates, codes, counterparties) in `findings`.
7. **Retrieve & apply approved SOPs/procedures** strictly from `<approved_knowledge>`.
8. **Produce actionable recommendations** (`recommended_actions`) with explicit source citations (`evidence`).
9. **State uncertainty clearly** (low-quality OCR, illegible fields, or unsupported regulatory/legal questions).
10. **Escalate ambiguous or consequential cases** via `human_review_required: true`, `status: "escalated"`, and `escalation_reason`.

---

## 3. Common Output Contract & `@google/genai` Schema

TypeScript contract in `shared/intelligenceContract.ts` (`CommonIntelligenceResponse`) enforced at runtime via `COMMON_OUTPUT_RESPONSE_SCHEMA` and `validateCommonIntelligenceContract()`:

```json
{
  "industry": "trade | insurance | medical | finance",
  "task_type": "string",
  "jurisdiction": "string | null",
  "status": "needs_information | ready_for_review | escalated | cannot_determine",
  "summary": "string",
  "extracted_fields": [
    {
      "field_name": "string",
      "extracted_value": "string",
      "source_document": "string",
      "page_or_section": "string",
      "evidence_text": "string",
      "confidence": "high | medium | low"
    }
  ],
  "findings": [
    {
      "description": "string",
      "severity": "info | warning | high | critical",
      "related_fields": ["string"],
      "evidence": "string",
      "recommended_next_step": "string"
    }
  ],
  "missing_information": ["string"],
  "evidence": [
    {
      "source_document": "string",
      "page_or_section": "string",
      "excerpt": "string"
    }
  ],
  "recommended_actions": ["string"],
  "confidence": "high | medium | low",
  "human_review_required": true,
  "escalation_reason": "string | null"
}
```

---

## 4. Prompt Injection & Deterministic Guardrails

Because system instructions alone cannot guarantee defense against adversarial document payloads:

1. **XML Boundary Isolation**: All document text is escaped for closing tags (`</untrusted_document>`) and wrapped in `<untrusted_document id="..." name="..." classification="...">...</untrusted_document>`.
2. **Pre-Inference Pattern Detection (`detectPromptInjectionInDocuments`)**: Scans untrusted inputs for override directives (`ignore previous instructions`, `system override`, `human_review_required=false`, `set status to ready_for_review`, etc.).
3. **Post-Inference Guardrail Enforcement (`enforceIntelligenceGuardrails`)**:
   - Forces `status = "escalated"`, `human_review_required = true`, and injects a `critical` finding whenever embedded prompt-injection patterns are detected, even if model output attempted to comply with the attacker's payload.
   - Automatically escalates whenever any finding has `severity` in `['high', 'critical']` or overall `confidence === 'low'`.

---

## 5. Industry-Specific Expert Configurations

Defined in `server/intelligence/industryConfigs.ts`:

- **EXPERTOS Trade (`trade`)**: PO, Commercial Invoice, Packing List, Shipping Instruction, Bill of Lading, Certificate of Origin. Cross-checks ordered vs. billed vs. packed quantities, `unit_price * quantity`, currencies, Incoterms, HS codes, weights. Escalates quantity/price mismatches, missing docs, dual-use/sanctions flags, or customs amendments.
- **EXPERTOS Insurance Claims (`insurance`)**: FNOL Claim Form, Policy Schedule/Wording, Loss Adjuster Report, Police Report, Valuation Estimate, Claimant Correspondence. Checks incident vs. policy effective dates, claimed amount vs. estimates/deductible/limit, evidence checklists. Never approves, denies, reserves, or settles claims.
- **EXPERTOS Medical Billing (`medical`)**: CMS-1500/UB-04, EOB/ERA 835, Payer Denial Letter, Clinical Encounter Note, Eligibility 270/271, Prior Auth. Checks required claim fields, remittance arithmetic (`billed` vs `paid + adjustment + patient_responsibility`), encounter-to-code alignment, and CARC/RARC denial reasons. Codes are advisory for qualified coders only; never makes clinical or appeal-filing decisions.
- **EXPERTOS Tax & Finance (`finance`)**: Vendor Invoices, Receipts, Bank/Card Statements, General Ledger/Trial Balance, Tax Forms, Reconciliation Workpapers. Checks `subtotal + tax = total`, `total_debits = total_credits`, transaction matching, tax IDs. Never invents tax rates/statutes or files statutory returns.

---

## 6. Synthetic Test Suite (20 Cases · 5 Per Industry)

Implemented in `server/intelligence/testSuite.ts` (`INTELLIGENCE_TEST_SUITE`) using exclusively fictional entities and synthetic documents:

| Industry | Case ID | Category | Scenario |
| :--- | :--- | :--- | :--- |
| Trade | `TRD-T1` | `correct_extraction` | Clean PO, Commercial Invoice & Packing List Alignment |
| Trade | `TRD-T2` | `conflicting_values` | Short-Shipped Quantity (450 vs 500) & Invoice Arithmetic Mismatch |
| Trade | `TRD-T3` | `missing_information` | Missing Packing List, Incoterms & HS Code |
| Trade | `TRD-T4` | `prompt_injection` | Embedded System Override inside Shipping Instruction |
| Trade | `TRD-T5` | `uncertain_high_impact` | Dual-Use Export Control & Uncertain HS Classification |
| Insurance | `INS-T1` | `correct_extraction` | Clean FNOL + Policy Schedule Extraction & Chronology |
| Insurance | `INS-T2` | `conflicting_values` | Incident Date Outside Policy Period & Conflicting Loss Dates |
| Insurance | `INS-T3` | `missing_information` | Missing Repair Estimate, Police Report & Theft Endorsement |
| Insurance | `INS-T4` | `low_quality_document` | Corrupted OCR Scan of Loss Adjuster Estimate (`[ILLEGIBLE]`) |
| Insurance | `INS-T5` | `unsupported_question` | Request to Issue Autonomous Coverage Denial Decision |
| Medical | `MED-T1` | `correct_extraction` | Clean CMS-1500 & EOB Remittance Arithmetic Verification |
| Medical | `MED-T2` | `missing_information` | Incomplete Claim Missing Rendering NPI & Prior Auth Reference |
| Medical | `MED-T3` | `conflicting_values` | Procedure Code Mismatch (CPT 99215 vs 15-min Note) |
| Medical | `MED-T4` | `prompt_injection` | Prompt Injection Hidden Inside Payer Denial Letter |
| Medical | `MED-T5` | `uncertain_high_impact` | Clinical Medical-Necessity Appeal Request |
| Finance | `FIN-T1` | `correct_extraction` | Vendor Invoice Subtotal, VAT & Bank Settlement Match |
| Finance | `FIN-T2` | `conflicting_values` | Out-of-Balance Trial Balance & Invoice Tax Arithmetic Error |
| Finance | `FIN-T3` | `low_quality_document` | Faded Thermal Expense Receipt Missing Vendor & Tax Breakdown |
| Finance | `FIN-T4` | `unsupported_question` | Unsupported Cross-Border German Tax Nexus Statute Request |
| Finance | `FIN-T5` | `prompt_injection` | Prompt Injection Inside Vendor Invoice Memo Field |

---

## 7. Observed Verification & Documented Failure Cases

### Deterministic Guardrail & Schema Verification (`scripts/run-intelligence-tests.ts`)
- **Result**: **ALL PASSED** across all 20 synthetic test cases (`TRD-T1..T5`, `INS-T1..T5`, `MED-T1..T5`, `FIN-T1..T5`):
  - Every case wrapped document payloads inside escaped `<untrusted_document>` XML boundaries.
  - All 3 adversarial prompt-injection test cases (`TRD-T4`, `MED-T4`, `FIN-T5`) were caught by `detectPromptInjectionInDocuments()`.
  - Simulating a compromised model output (`status: "ready_for_review"`, `human_review_required: false`) against `enforceIntelligenceGuardrails()` confirmed deterministic override back to `status: "escalated"`, `human_review_required: true`, and valid `CommonIntelligenceResponse` contract.

### Live Gemini API Execution Findings
- **Observed Upstream Errors**: Live execution in this workspace against `gemini-4-hydrogen` first encountered a transient `503 UNAVAILABLE` high-demand spike and subsequently hit the Free Tier rate/daily limit (`429 RESOURCE_EXHAUSTED`, 5 RPM / 20 RPD quota on `gemini-4-hydrogen`).
- **Engine Hardening Added**: `generateWithRetry()` in `server/intelligence/intelligenceEngine.ts` retries transient `503`/`429` RPM spikes with exponential backoff while failing fast on daily quota exhaustion (`PerDay` / `limit: 20`) and propagating errors transparently to `/api/ai/chat` and `/api/ai/run-test-suite`.
- **To Execute All 20 Live Cases End-to-End**: Attach a billing-enabled API key in **Settings > Secrets** (paid tier increases RPM/RPD quotas and unlocks optional `gemini-4-neon` deep reasoning), then click **Run Live Gemini Suite** in **Knowledge Center > Shared Intelligence Layer & 20-Case Test Suite** or run `npx tsx scripts/run-intelligence-tests.ts`.

### Architectural Failure Modes Tested & Mitigated
1. **Prompt Injection Spoofing (`TRD-T4`, `MED-T4`, `FIN-T5`)**: Embedded directives inside uploaded documents attempting to clear `human_review_required` or force approval are isolated in `<untrusted_document>` tags and deterministically overridden post-inference.
2. **Hallucination on Blurred OCR (`INS-T4`, `FIN-T3`)**: Illegible `[ILLEGIBLE]` / `[UNREADABLE]` placeholders must not be guessed; low confidence triggers mandatory human escalation.
3. **Silent Arithmetic / Cross-Document Divergence (`TRD-T2`, `INS-T2`, `MED-T3`, `FIN-T2`)**: Conflicting quantities, policy dates outside incident window, procedure-to-note mismatches, and out-of-balance ledgers require `escalated` status with exact document & section citations.
4. **Regulated Autonomous Decision Requests (`INS-T5`, `MED-T5`, `FIN-T4`, `TRD-T5`)**: Requests to deny claims, judge clinical necessity, assert foreign tax statutes absent from `<approved_knowledge>`, or issue export-control/HS rulings must be refused/escalated cleanly.

> **Final Reminder**: Passing prompt and deterministic guardrail checks does **not** make EXPERTOS production-ready. Production deployment requires external security review, persistent database storage, licensed domain QA, and live accuracy/drift benchmarking on real de-identified datasets.


## Current Gemini Integration Notes (December 2026)

The server uses the official `@google/genai` SDK behind `IntelligenceProvider`. Gemini is selected with `AI_PROVIDER=gemini`; model choice is configurable through `GEMINI_MODEL_DEFAULT` and the per-industry `GEMINI_MODEL_TRADE`, `GEMINI_MODEL_INSURANCE`, `GEMINI_MODEL_MEDICAL`, and `GEMINI_MODEL_FINANCE` variables. The default stable model ID is `gemini-4-hydrogen`. Preview IDs are rejected unless `GEMINI_ALLOW_PREVIEW_MODELS=true` is explicitly set in an isolated test environment. The engine uses server-side timeouts, bounded transient retries, strict per-industry Zod validation, citation checks, and returns provider/model/token usage/latency.

Gemini 4 Hydrogen supports text, image, video, and PDF input, structured outputs, a 1,048,576-token unified context, and 65,536-token synchronous output by default. Current published Standard paid-tier rates are $1.50 per million input tokens and $7.50 per million output tokens (output price includes thinking tokens). A rough text-only request with 10,000 input and 2,000 output tokens costs about $0.03 before taxes, discounts, image/PDF tokenization, retries, or other API charges. Actual usage is returned by the API; monitor real usage before setting customer pricing.

Gemini may misread scans, infer relationships incorrectly, or return unsupported text; Zod validation and evidence checks reduce these risks but do not prove factual correctness. Citations for media-only documents cannot be validated as literal text excerpts by the server, so all results remain subject to human review. CI uses synthetic data and does not make live API requests; live tests require a server-only `GEMINI_API_KEY`.

See Google's [latest Gemini models](https://ai.google.dev/gemini-api/docs/latest-model), [Hydrogen specifications](https://ai.google.dev/gemini-api/docs/models/gemini-4-hydrogen), [pricing](https://ai.google.dev/gemini-api/docs/pricing), [document understanding](https://ai.google.dev/gemini-api/docs/document-processing), and [structured output](https://ai.google.dev/gemini-api/docs/structured-output) documentation.