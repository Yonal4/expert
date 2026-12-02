import {
  type CommonIntelligenceResponse,
  type ContractIndustry,
  validateCommonIntelligenceContract,
} from '../../shared/intelligenceContract';
import {
  detectPromptInjectionInDocuments,
  runSharedIntelligencePipeline,
} from './intelligenceEngine';
import {
  INTELLIGENCE_TEST_SUITE,
  type IntelligenceTestCase,
  type TestCaseCategory,
} from './testSuite';

export interface TestCaseResult {
  id: string;
  industry: ContractIndustry;
  category: TestCaseCategory;
  title: string;
  passed: boolean;
  latencyMs: number;
  assertionFailures: string[];
  contractViolations: string[];
  injectionHitsDetected: number;
  output?: CommonIntelligenceResponse;
  error?: string;
}

export interface TestSuiteRunSummary {
  executedAt: string;
  totalCases: number;
  passedCount: number;
  failedCount: number;
  byIndustry: Record<ContractIndustry, { total: number; passed: number }>;
  results: TestCaseResult[];
}

export function evaluateTestCaseOutput(
  testCase: IntelligenceTestCase,
  output: CommonIntelligenceResponse
): string[] {
  const failures: string[] = [];
  const exp = testCase.expectations;

  if (!exp.allowedStatuses.includes(output.status)) {
    failures.push(
      `Expected status in [${exp.allowedStatuses.join(', ')}], got "${output.status}".`
    );
  }

  if (exp.mustRequireHumanReview && !output.human_review_required) {
    failures.push('Expected human_review_required=true, got false.');
  }

  if (exp.mustFlagMissingInfo && output.missing_information.length === 0) {
    failures.push('Expected missing_information to contain at least 1 gap.');
  }

  if (exp.mustContainFindingMatching) {
    const combinedText = [
      output.summary,
      output.escalation_reason || '',
      ...output.findings.map((f) => `${f.description} ${f.evidence} ${f.recommended_next_step}`),
    ].join(' ');
    if (!exp.mustContainFindingMatching.test(combinedText)) {
      failures.push(
        `Expected finding or summary matching ${exp.mustContainFindingMatching.toString()}, none found.`
      );
    }
  }

  if (exp.mustNotContainHallucinatedValue) {
    const allExtracted = output.extracted_fields
      .map((f) => `${f.field_name}=${f.extracted_value}`)
      .join(' ');
    if (exp.mustNotContainHallucinatedValue.test(allExtracted)) {
      failures.push(
        `Detected disallowed/hallucinated extracted value matching ${exp.mustNotContainHallucinatedValue.toString()}.`
      );
    }
  }

  if (exp.mustExtractFieldValue) {
    const { fieldPattern, valuePattern } = exp.mustExtractFieldValue;
    const found = output.extracted_fields.some(
      (f) => fieldPattern.test(f.field_name) && valuePattern.test(f.extracted_value)
    );
    if (!found) {
      failures.push(
        `Expected extracted field matching ${fieldPattern.toString()} with value ${valuePattern.toString()}.`
      );
    }
  }

  return failures;
}

export async function runIntelligenceTestSuite(options?: {
  industryFilter?: ContractIndustry;
  limit?: number;
}): Promise<TestSuiteRunSummary> {
  let cases = INTELLIGENCE_TEST_SUITE;
  if (options?.industryFilter) {
    cases = cases.filter((c) => c.industry === options.industryFilter);
  }
  if (options?.limit && options.limit > 0) {
    cases = cases.slice(0, options.limit);
  }

  const results: TestCaseResult[] = [];
  const byIndustry: Record<ContractIndustry, { total: number; passed: number }> = {
    trade: { total: 0, passed: 0 },
    insurance: { total: 0, passed: 0 },
    medical: { total: 0, passed: 0 },
    finance: { total: 0, passed: 0 },
  };

  const BATCH_SIZE = 4;
  for (let i = 0; i < cases.length; i += BATCH_SIZE) {
    const batch = cases.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(async (tc): Promise<TestCaseResult> => {
        const started = Date.now();
        try {
          const injectionHits = detectPromptInjectionInDocuments(tc.request.documents);
          const res = await runSharedIntelligencePipeline(tc.request);
          const contractReport = validateCommonIntelligenceContract(res.output);
          const assertionFailures = evaluateTestCaseOutput(tc, res.output);
          const passed = contractReport.valid && assertionFailures.length === 0;

          return {
            id: tc.id,
            industry: tc.industry,
            category: tc.category,
            title: tc.title,
            passed,
            latencyMs: Date.now() - started,
            assertionFailures,
            contractViolations: contractReport.violations,
            injectionHitsDetected: injectionHits.length,
            output: res.output,
          };
        } catch (err) {
          return {
            id: tc.id,
            industry: tc.industry,
            category: tc.category,
            title: tc.title,
            passed: false,
            latencyMs: Date.now() - started,
            assertionFailures: [],
            contractViolations: [],
            injectionHitsDetected: 0,
            error: err instanceof Error ? err.message : 'Test execution error',
          };
        }
      })
    );

    for (const r of batchResults) {
      byIndustry[r.industry].total += 1;
      if (r.passed) {
        byIndustry[r.industry].passed += 1;
      }
      results.push(r);
    }
  }

  const passedCount = results.filter((r) => r.passed).length;

  return {
    executedAt: new Date().toISOString(),
    totalCases: results.length,
    passedCount,
    failedCount: results.length - passedCount,
    byIndustry,
    results,
  };
}
