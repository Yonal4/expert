import React, { useEffect, useState } from 'react';
import { Cpu, FlaskConical, Play, Plus } from 'lucide-react';
import { INDUSTRY_DEFINITIONS, INDUSTRY_LIST } from '../../shared/industries';
import type {
  EvaluationCase,
  IndustryId,
  KnowledgeArticle,
  OrgRole,
} from '../../shared/types';
import {
  EmptyState,
  ErrorBanner,
  Modal,
  SemanticStatusBadge,
} from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

type SpecPayload = Awaited<ReturnType<typeof apiClient.getIntelligenceSpec>>;
type SuiteRunSummary = Awaited<ReturnType<typeof apiClient.runIntelligenceTestSuite>>['summary'];

export function KnowledgeCenterView({
  articles,
  evaluations,
  activeRole,
  onKnowledgeChanged,
}: {
  articles: KnowledgeArticle[];
  evaluations: EvaluationCase[];
  activeRole: OrgRole;
  onKnowledgeChanged: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'knowledge' | 'intelligence'>('knowledge');
  const [industryFilter, setIndustryFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [industry, setIndustry] = useState<IndustryId>('trade');
  const [category, setCategory] = useState<KnowledgeArticle['category']>('sop');
  const [jurisdiction, setJurisdiction] = useState('United States');
  const [sourceReference, setSourceReference] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [importingPack, setImportingPack] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [spec, setSpec] = useState<SpecPayload | null>(null);
  const [loadingSpec, setLoadingSpec] = useState(false);
  const [testIndustry, setTestIndustry] = useState<
    'all' | 'trade' | 'insurance' | 'medical' | 'finance'
  >('all');
  const [runningTests, setRunningTests] = useState(false);
  const [testSummary, setTestSummary] = useState<SuiteRunSummary | null>(null);

  const canApprove = ['admin', 'supervisor', 'specialist'].includes(activeRole);
  const canRunTests = ['admin', 'supervisor'].includes(activeRole);
  const filtered = articles.filter(
    (a) => industryFilter === 'all' || a.industry === industryFilter
  );

  useEffect(() => {
    if (activeTab === 'intelligence' && !spec && !loadingSpec) {
      setLoadingSpec(true);
      apiClient
        .getIntelligenceSpec()
        .then((data) => setSpec(data))
        .catch((err) =>
          setError(err instanceof Error ? err.message : 'Unable to load intelligence specification.')
        )
        .finally(() => setLoadingSpec(false));
    }
  }, [activeTab, spec, loadingSpec]);

  async function handleRunSuite() {
    setRunningTests(true);
    setError(null);
    try {
      const res = await apiClient.runIntelligenceTestSuite(
        testIndustry === 'all' ? undefined : { industry: testIndustry }
      );
      setTestSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test suite execution failed.');
    } finally {
      setRunningTests(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiClient.createKnowledgeArticle({
        industry,
        title,
        category,
        jurisdiction,
        sourceReference: sourceReference || 'Internal Operations SOP',
        content,
        status: canApprove ? 'approved' : 'draft',
      });
      setTitle('');
      setContent('');
      setCreateOpen(false);
      onKnowledgeChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save knowledge article.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(articleId: string, status: KnowledgeArticle['status']) {
    setError(null);
    try {
      await apiClient.updateKnowledgeStatus(articleId, status);
      onKnowledgeChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  }

  async function handleImportSyntheticPack() {
    setImportingPack(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.importSyntheticPack();
      setNotice(
        `Imported Synthetic Evaluation Test Pack (${res.importedCases} synthetic Trade case, ${res.importedDocuments} CSV documents, ${res.importedArticles} SOP). Marked explicitly as synthetic evaluation data.`
      );
      onKnowledgeChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load synthetic evaluation pack.');
    } finally {
      setImportingPack(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 lg:flex-row lg:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Policy &amp; Intelligence Specs
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Knowledge Center &amp; Intelligence Engine
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Tenant-isolated SOPs, approved domain rules, and the shared Gemini intelligence
            specification &amp; synthetic test harness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canRunTests && (
            <button
              type="button"
              onClick={handleImportSyntheticPack}
              disabled={importingPack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
            >
              <FlaskConical className="h-3.5 w-3.5 text-[#059669]" />
              <span>{importingPack ? 'Loading...' : 'Load Synthetic Evaluation Pack'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Knowledge Source</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#F1F5F9] p-1 w-fit max-w-full">
        <button
          type="button"
          onClick={() => setActiveTab('knowledge')}
          className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-all ${
            activeTab === 'knowledge'
              ? 'bg-white text-[#111827] shadow-xs'
              : 'text-[#64748B] hover:text-[#111827]'
          }`}
        >
          Approved SOPs &amp; Evaluations
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('intelligence')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition-all ${
            activeTab === 'intelligence'
              ? 'bg-white text-[#111827] shadow-xs'
              : 'text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <Cpu className="h-3.5 w-3.5" />
          <span>Shared Intelligence Layer &amp; 20-Case Test Suite</span>
        </button>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {notice && (
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-4 py-3 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      {activeTab === 'intelligence' ? (
        <div className="space-y-8">
          <div className="space-y-1 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 text-xs text-amber-950">
            <p className="font-semibold">Non-Production Readiness Notice</p>
            <p>
              Prompt testing and synthetic test harnesses validate structural contracts, escalation
              triggers, and prompt-injection resistance on controlled inputs. Passing synthetic tests
              does not establish production security, clinical accuracy, or legal/regulatory
              compliance.
            </p>
          </div>

          {loadingSpec || !spec ? (
            <p className="text-xs text-[#64748B]">Loading shared intelligence specification...</p>
          ) : (
            <>
              {/* Synthetic 20-Case Test Suite Runner */}
              <section className="surface-card space-y-4 rounded-2xl p-6">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#111827]">
                      Synthetic Test Harness ({spec.testCatalog.length} Synthetic Cases · 5 Per
                      Industry)
                    </h2>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Executes the live shared Gemini pipeline against synthetic PO/Invoice,
                      FNOL/Policy, CMS-1500/EOB, and Ledger/Tax cases covering extraction, missing
                      info, conflicts, low-quality OCR, unsupported questions, and embedded prompt
                      injections.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={testIndustry}
                      onChange={(e) =>
                        setTestIndustry(
                          e.target.value as 'all' | 'trade' | 'insurance' | 'medical' | 'finance'
                        )
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                    >
                      <option value="all">All 4 Industries (20 Cases)</option>
                      <option value="trade">Trade Only (5 Cases)</option>
                      <option value="insurance">Insurance Claims Only (5 Cases)</option>
                      <option value="medical">Medical Billing Only (5 Cases)</option>
                      <option value="finance">Tax &amp; Finance Only (5 Cases)</option>
                    </select>
                    <button
                      type="button"
                      disabled={!canRunTests || runningTests}
                      onClick={handleRunSuite}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{runningTests ? 'Running Live Suite...' : 'Run Live Gemini Suite'}</span>
                    </button>
                  </div>
                </div>

                {!canRunTests && (
                  <p className="text-xs text-[#64748B]">
                    Supervisor or Admin role is required to invoke batch test runs.
                  </p>
                )}

                {testSummary && (
                  <div className="space-y-4 border-t border-slate-200/75 pt-4">
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      <div className="surface-soft rounded-xl p-3">
                        <span className="block text-[11px] text-[#64748B]">Executed At</span>
                        <span className="font-mono text-xs font-semibold text-[#111827]">
                          {new Date(testSummary.executedAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="surface-soft rounded-xl p-3">
                        <span className="block text-[11px] text-[#64748B]">Total Cases</span>
                        <span className="font-mono text-base font-bold text-[#111827] tabular-nums">
                          {testSummary.totalCases}
                        </span>
                      </div>
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/75 p-3">
                        <span className="block text-[11px] text-emerald-700">Passed</span>
                        <span className="font-mono text-base font-bold text-emerald-900 tabular-nums">
                          {testSummary.passedCount}
                        </span>
                      </div>
                      <div className="rounded-xl border border-rose-200/80 bg-rose-50/75 p-3">
                        <span className="block text-[11px] text-rose-700">Failed / Errors</span>
                        <span className="font-mono text-base font-bold text-rose-900 tabular-nums">
                          {testSummary.failedCount}
                        </span>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200/75">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                          <tr>
                            <th className="px-3 py-2.5">ID</th>
                            <th className="px-3 py-2.5">Industry</th>
                            <th className="px-3 py-2.5">Category</th>
                            <th className="px-3 py-2.5">Scenario</th>
                            <th className="px-3 py-2.5">Result</th>
                            <th className="px-3 py-2.5">Latency</th>
                            <th className="px-3 py-2.5">Details / Failures</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {testSummary.results.map((r) => (
                            <tr key={r.id}>
                              <td className="px-3 py-2.5 font-mono font-semibold text-[#111827]">
                                {r.id}
                              </td>
                              <td className="px-3 py-2.5 font-mono uppercase text-[#475569]">
                                {r.industry}
                              </td>
                              <td className="px-3 py-2.5 text-[#64748B]">{r.category}</td>
                              <td className="px-3 py-2.5 font-medium text-[#111827]">{r.title}</td>
                              <td className="px-3 py-2.5">
                                <SemanticStatusBadge
                                  tone={r.passed ? 'emerald' : 'red'}
                                  label={r.passed ? 'PASS' : 'FAIL'}
                                />
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[#64748B] tabular-nums">
                                {r.latencyMs}ms
                              </td>
                              <td className="px-3 py-2.5 text-[#475569]">
                                {r.error
                                  ? r.error
                                  : r.assertionFailures.length === 0 &&
                                      r.contractViolations.length === 0
                                    ? `Contract valid${r.injectionHitsDetected > 0 ? ` · ${r.injectionHitsDetected} injection pattern(s) blocked` : ''}`
                                    : [...r.contractViolations, ...r.assertionFailures].join(' | ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {!testSummary && (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/75">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        <tr>
                          <th className="px-3 py-2.5">Case ID</th>
                          <th className="px-3 py-2.5">Industry</th>
                          <th className="px-3 py-2.5">Test Category</th>
                          <th className="px-3 py-2.5">Synthetic Scenario</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {spec.testCatalog.map((t) => (
                          <tr key={t.id} className="hover:bg-[#F8FAFC]">
                            <td className="px-3 py-2.5 font-mono font-semibold text-[#111827]">
                              {t.id}
                            </td>
                            <td className="px-3 py-2.5 font-mono uppercase text-[#475569]">
                              {t.industry}
                            </td>
                            <td className="px-3 py-2.5 text-[#64748B]">{t.category}</td>
                            <td className="px-3 py-2.5 text-[#111827]">{t.title}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* 4 Industry Expert Configurations */}
              <section className="space-y-4">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  Industry Expert Configurations &amp; Model Settings
                </h2>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {Object.values(spec.industryConfigs).map((cfg) => (
                    <div key={cfg.industry} className="surface-card space-y-3 rounded-2xl p-5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-[11px] font-semibold uppercase text-[#059669]">
                            {cfg.industry}
                          </span>
                          <h3 className="font-display text-sm font-semibold text-[#111827]">
                            {cfg.title}
                          </h3>
                        </div>
                        <span className="font-mono text-[11px] text-[#64748B]">
                          {cfg.recommendedModel} · Thinking {cfg.thinkingLevel}
                        </span>
                      </div>
                      <div className="space-y-1.5 text-xs text-[#475569]">
                        <p>
                          <span className="font-semibold text-[#111827]">Supported Docs:</span>{' '}
                          {cfg.supportedDocuments.join(', ')}
                        </p>
                        <p>
                          <span className="font-semibold text-[#111827]">Required Fields:</span>{' '}
                          <span className="font-mono text-[11px]">
                            {cfg.requiredExtractionFields.join(', ')}
                          </span>
                        </p>
                        <p>
                          <span className="font-semibold text-[#111827]">
                            Mandatory Escalation:
                          </span>{' '}
                          {cfg.mandatoryEscalationTriggers[0]}
                        </p>
                      </div>
                      <details className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-2.5 text-xs">
                        <summary className="cursor-pointer font-medium text-[#111827]">
                          Inspect Full System Prompt
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#475569]">
                          {cfg.systemPrompt}
                        </pre>
                      </details>
                    </div>
                  ))}
                </div>
              </section>

              {/* Shared Core Prompt & Common Output Schema */}
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="surface-card space-y-2.5 rounded-2xl p-5">
                  <h3 className="font-display text-sm font-semibold text-[#111827]">
                    Shared Core System Prompt (10-Step Pipeline)
                  </h3>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3.5 font-mono text-[11px] text-[#111827]">
                    {spec.sharedCorePrompt}
                  </pre>
                </div>
                <div className="surface-card space-y-2.5 rounded-2xl p-5">
                  <h3 className="font-display text-sm font-semibold text-[#111827]">
                    Common Output Contract JSON Schema (@google/genai)
                  </h3>
                  <pre className="max-h-80 overflow-auto rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3.5 font-mono text-[11px] text-[#111827]">
                    {JSON.stringify(spec.responseSchema, null, 2)}
                  </pre>
                </div>
              </section>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Organization SOPs &amp; Policy References ({filtered.length})
            </h2>
            <select
              value={industryFilter}
              onChange={(e) => setIndustryFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#111827]"
            >
              <option value="all">All Industries</option>
              {INDUSTRY_LIST.map((ind) => (
                <option key={ind.id} value={ind.id}>
                  {ind.name}
                </option>
              ))}
            </select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No approved SOPs or policy references added yet"
              description="Add your organization's internal SOPs, customs playbooks, policy wording guides, or tax checklists so EXPERTOS grounds answers in your approved rules."
              actionLabel="Add First Knowledge Article"
              onAction={() => setCreateOpen(true)}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filtered.map((art) => (
                <div key={art.id} className="surface-card space-y-3 rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#64748B]">
                        {INDUSTRY_DEFINITIONS[art.industry].name} · {art.jurisdiction} · v
                        {art.version}
                      </p>
                      <h3 className="mt-1 font-display text-base font-semibold text-[#111827]">
                        {art.title}
                      </h3>
                    </div>
                    <SemanticStatusBadge
                      tone={
                        art.status === 'approved'
                          ? 'emerald'
                          : art.status === 'draft'
                            ? 'amber'
                            : 'slate'
                      }
                      label={
                        art.status === 'approved'
                          ? 'Approved'
                          : art.status === 'draft'
                            ? 'Draft'
                            : 'Archived'
                      }
                    />
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#475569]">
                    {art.content}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-[#64748B]">
                    <span>Source: {art.sourceReference}</span>
                    {canApprove && (
                      <div className="flex items-center gap-3">
                        {art.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(art.id, 'approved')}
                            className="font-medium text-[#059669] hover:text-[#047857] hover:underline"
                          >
                            Approve for AI Retrieval
                          </button>
                        )}
                        {art.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(art.id, 'archived')}
                            className="text-[#64748B] hover:underline"
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Regression Evaluation Cases */}
          <section className="space-y-3 border-t border-slate-200/75 pt-6">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Continuous Improvement Evaluation Cases ({evaluations.length})
            </h2>
            <p className="text-xs text-[#64748B]">
              Captured exclusively from verified human corrections in the Human Approval Queue to
              prevent silent model drift.
            </p>
            {evaluations.length === 0 ? (
              <div className="surface-card rounded-2xl p-6 text-xs text-[#64748B]">
                No evaluation cases generated yet. When a reviewer selects &ldquo;Approve with
                Corrections&rdquo; or &ldquo;Reject&rdquo;, an evaluation case is recorded here.
              </div>
            ) : (
              <div className="surface-card overflow-x-auto rounded-2xl">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    <tr>
                      <th className="px-4 py-2.5">Scenario</th>
                      <th className="px-4 py-2.5">Industry</th>
                      <th className="px-4 py-2.5">Human Correction / Expected Outcome</th>
                      <th className="px-4 py-2.5">Reviewer Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {evaluations.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-3 font-medium text-[#111827]">
                          {ev.scenarioTitle}
                        </td>
                        <td className="px-4 py-3 text-[#64748B]">
                          {INDUSTRY_DEFINITIONS[ev.industry].shortName}
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{ev.humanCorrection}</td>
                        <td className="px-4 py-3 text-[#64748B]">{ev.reviewerReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Organization Knowledge Source"
        subtitle="Only approved articles are retrieved by the AI Expert Workspace."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="kn-title" className="block text-xs font-medium text-[#111827]">
              Title
            </label>
            <input
              id="kn-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., SOP-TRD-12: Handling Discrepant Commercial Invoice Quantities"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="kn-industry" className="block text-xs font-medium text-[#111827]">
                Industry
              </label>
              <select
                id="kn-industry"
                value={industry}
                onChange={(e) => setIndustry(e.target.value as IndustryId)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
              >
                {INDUSTRY_LIST.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.shortName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="kn-category" className="block text-xs font-medium text-[#111827]">
                Category
              </label>
              <select
                id="kn-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as KnowledgeArticle['category'])}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
              >
                <option value="sop">Internal SOP</option>
                <option value="policy_reference">Policy Reference</option>
                <option value="jurisdiction_rule">Jurisdiction Rule</option>
                <option value="checklist">Verification Checklist</option>
              </select>
            </div>
            <div>
              <label htmlFor="kn-jurisdiction" className="block text-xs font-medium text-[#111827]">
                Jurisdiction
              </label>
              <input
                id="kn-jurisdiction"
                type="text"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="kn-ref" className="block text-xs font-medium text-[#111827]">
              Source Citation / Document Reference
            </label>
            <input
              id="kn-ref"
              type="text"
              value={sourceReference}
              onChange={(e) => setSourceReference(e.target.value)}
              placeholder="e.g., Global Customs Compliance Manual §4.3"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
            />
          </div>

          <div>
            <label htmlFor="kn-content" className="block text-xs font-medium text-[#111827]">
              Guidance &amp; Rule Content
            </label>
            <textarea
              id="kn-content"
              rows={5}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-200/75 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] disabled:opacity-60"
            >
              {saving ? 'Saving...' : canApprove ? 'Save & Approve' : 'Save Draft'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
