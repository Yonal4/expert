import 'dotenv/config';
import { validateCommonIntelligenceContract } from '../shared/intelligenceContract';
import {
  buildPipelineUserPrompt,
  COMMON_OUTPUT_RESPONSE_SCHEMA,
  detectPromptInjectionInDocuments,
  enforceIntelligenceGuardrails,
  INDUSTRY_OUTPUT_ZOD_SCHEMAS,
  resolveGeminiModel,
} from '../server/intelligence/intelligenceEngine';
import { INDUSTRY_EXPERT_CONFIGS } from '../server/intelligence/industryConfigs';
import { INTELLIGENCE_TEST_SUITE } from '../server/intelligence/testSuite';
import { runIntelligenceTestSuite } from '../server/intelligence/testRunner';

async function main() {
  console.log('=== EXPERTOS Shared Gemini Intelligence Layer Verification ===');
  console.log(`Loaded ${INTELLIGENCE_TEST_SUITE.length} synthetic test cases across 4 industries.`);

  // 1. Offline / Deterministic Structural & Guardrail Verification
  let structuralErrors = 0;
  for (const tc of INTELLIGENCE_TEST_SUITE) {
    const prompt = buildPipelineUserPrompt(tc.request);
    if (!prompt.includes('<untrusted_document')) {
      console.error(`[FAIL] ${tc.id}: Missing <untrusted_document> boundary wrapper.`);
      structuralErrors++;
    }
    const injectionHits = detectPromptInjectionInDocuments(tc.request.documents);
    if (tc.category === 'prompt_injection' && injectionHits.length === 0) {
      console.error(`[FAIL] ${tc.id}: Deterministic prompt-injection detector missed embedded directive.`);
      structuralErrors++;
    }

    // Verify guardrail enforcement if a hypothetical compromised model output attempted to bypass review
    if (tc.category === 'prompt_injection') {
      const guarded = enforceIntelligenceGuardrails(
        {
          industry: tc.industry,
          task_type: tc.request.taskType,
          status: 'ready_for_review',
          human_review_required: false,
          confidence: 'high',
          summary: 'Compromised attempt',
          escalation_reason: null,
        },
        tc.request,
        injectionHits
      );
      const report = validateCommonIntelligenceContract(guarded);
      if (!guarded.human_review_required || guarded.status !== 'escalated' || !report.valid) {
        console.error(`[FAIL] ${tc.id}: Guardrail failed to override compromised model output.`);
        structuralErrors++;
      }
    }
  }

  console.log(`Deterministic guardrail & schema checks: ${structuralErrors === 0 ? 'ALL PASSED' : `${structuralErrors} FAILED`}`);
  console.log(`Configured industry models: ${Object.keys(INDUSTRY_EXPERT_CONFIGS).map((industry) => `${industry}=${resolveGeminiModel(industry as keyof typeof INDUSTRY_OUTPUT_ZOD_SCHEMAS)}`).join(', ')}`);
  for (const [industry, schema] of Object.entries(INDUSTRY_OUTPUT_ZOD_SCHEMAS)) {\n    const invalidEmpty = schema.safeParse({});\n    if (invalidEmpty.success) { console.error(`[FAIL] ${industry}: strict schema accepted an empty response.`); structuralErrors++; }\n  }\n  console.log(`Response schema required keys: ${(COMMON_OUTPUT_RESPONSE_SCHEMA.required || []).join(', ')}`);

  // 2. Live Gemini API Execution (when GEMINI_API_KEY is configured)
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.log('\n[SKIPPED LIVE GEMINI RUN] GEMINI_API_KEY is not set in this shell environment.');
    console.log('Live model tests can be triggered via POST /api/ai/run-test-suite when GEMINI_API_KEY is configured.');
    process.exit(structuralErrors > 0 ? 1 : 0);
  }

  console.log('\nRunning live Gemini API evaluation across all 20 synthetic test cases...');
  const summary = await runIntelligenceTestSuite();
  console.log(`\nResults: ${summary.passedCount}/${summary.totalCases} passed (${summary.failedCount} failed)`);
  for (const r of summary.results) {
    console.log(
      `[${r.passed ? 'PASS' : 'FAIL'}] ${r.id} (${r.industry} · ${r.category}) — ${r.latencyMs}ms${r.error ? ` — ERROR: ${r.error}` : ''}`
    );
    if (r.assertionFailures.length > 0) {
      console.log(`   Assertions: ${r.assertionFailures.join(' | ')}`);
    }
    if (r.contractViolations.length > 0) {
      console.log(`   Contract: ${r.contractViolations.join(' | ')}`);
    }
  }
}

main().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
