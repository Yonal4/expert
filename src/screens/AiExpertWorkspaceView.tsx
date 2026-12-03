import React, { useEffect, useState } from 'react';
import { ArrowUpRight, FileCode2, Send, ShieldAlert } from 'lucide-react';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import type {
  AiConversationMessage,
  CaseRecord,
  DocumentRecord,
  KnowledgeArticle,
} from '../../shared/types';
import {
  ConfidenceIndicator,
  EmptyState,
  ErrorBanner,
  ProvenanceMarker,
  SemanticStatusBadge,
  ValidationSeverityTag,
} from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

export function AiExpertWorkspaceView({
  cases,
  documents,
  knowledgeArticles,
  initialCaseId,
  onOpenNewCase,
  onOpenDocument,
  onApprovalRequested,
}: {
  cases: CaseRecord[];
  documents: DocumentRecord[];
  knowledgeArticles: KnowledgeArticle[];
  initialCaseId: string | null;
  onOpenNewCase: () => void;
  onOpenDocument: (docId: string) => void;
  onApprovalRequested: () => void;
}) {
  const [selectedCaseId, setSelectedCaseId] = useState<string>(
    initialCaseId || cases[0]?.id || ''
  );
  const [messages, setMessages] = useState<AiConversationMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [escalatedMsgId, setEscalatedMsgId] = useState<string | null>(null);
  const [expandedContractId, setExpandedContractId] = useState<string | null>(null);

  useEffect(() => {
    if (initialCaseId) {
      setSelectedCaseId(initialCaseId);
    } else if (!selectedCaseId && cases[0]) {
      setSelectedCaseId(cases[0].id);
    }
  }, [initialCaseId, cases, selectedCaseId]);

  const activeCase = cases.find((c) => c.id === selectedCaseId) || null;
  const caseDocs = documents.filter((d) => d.caseId === selectedCaseId);
  const relevantKnowledge = activeCase
    ? knowledgeArticles.filter(
        (k) => k.industry === activeCase.industry && k.status === 'approved'
      )
    : [];

  useEffect(() => {
    if (!selectedCaseId) {
      setMessages([]);
      return;
    }
    setLoadingHistory(true);
    apiClient
      .getAiMessages(selectedCaseId)
      .then((res) => setMessages(res.messages))
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Unable to load conversation history.')
      )
      .finally(() => setLoadingHistory(false));
  }, [selectedCaseId]);

  async function submitPrompt() {
    if (!activeCase || !prompt.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiClient.sendAiMessage(activeCase.id, prompt.trim());
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI expert guidance request failed.');
    } finally {
      setSending(false);
    }
  }

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    void submitPrompt();
  }

  async function handleEscalateFromMessage(msg: AiConversationMessage) {
    if (!activeCase) return;
    setError(null);
    try {
      await apiClient.requestApproval({
        caseId: activeCase.id,
        actionType: `${INDUSTRY_DEFINITIONS[activeCase.industry].shortName} AI-Assisted Decision Review`,
        aiSummary: msg.content,
        proposedResolution:
          msg.recommendedActions && msg.recommendedActions.length > 0
            ? msg.recommendedActions.join(' · ')
            : msg.content,
        confidence: msg.confidence || 'moderate',
        evidenceCitations: (msg.evidenceReferences || []).map(
          (r) => `${r.title} (${r.location})`
        ),
      });
      setEscalatedMsgId(msg.id);
      onApprovalRequested();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to escalate to approval queue.');
    }
  }

  if (cases.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200/75 pb-6">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Grounded Guidance
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            AI Expert Workspace
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Context-aware expert guidance grounded in case documents, deterministic validations, and
            approved SOPs.
          </p>
        </div>
        <EmptyState
          title="Open a case to start AI expert guidance"
          description="EXPERTOS AI operates inside structured cases rather than ungrounded general chat. Open a case and attach source documents first."
          actionLabel="Open First Case"
          onAction={onOpenNewCase}
        />
      </div>
    );
  }

  const industryDef = activeCase ? INDUSTRY_DEFINITIONS[activeCase.industry] : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Grounded Intelligence
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            AI Expert Workspace
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Evidence-linked workflow guidance with explicit uncertainty disclosure and regulated
            human approval gates.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="ai-case-select" className="text-xs font-medium text-[#64748B]">
            Active Case:
          </label>
          <select
            id="ai-case-select"
            value={selectedCaseId}
            onChange={(e) => setSelectedCaseId(e.target.value)}
            className="max-w-xs rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#111827]"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.referenceCode} — {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Context Rail */}
        <aside className="space-y-4 xl:col-span-4">
          {activeCase && industryDef && (
            <>
              <div className="surface-card space-y-2 rounded-2xl p-4">
                <p className="font-mono text-xs font-semibold text-[#059669]">
                  {activeCase.referenceCode} · {industryDef.name}
                </p>
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  {activeCase.title}
                </h2>
                <p className="text-xs leading-relaxed text-[#64748B]">
                  {industryDef.humanControlBoundary}
                </p>
              </div>

              <div className="surface-card rounded-2xl p-4">
                <h3 className="font-display text-xs font-semibold text-[#111827]">
                  Case Documents in Context ({caseDocs.length})
                </h3>
                {caseDocs.length === 0 ? (
                  <p className="mt-2 text-xs text-[#64748B]">
                    No documents attached to this case yet.
                  </p>
                ) : (
                  <ul className="mt-2.5 space-y-2 text-xs">
                    {caseDocs.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id)}
                          className="truncate text-left font-medium text-[#059669] hover:underline"
                        >
                          {doc.fileName}
                        </button>
                        <span className="shrink-0 text-[#64748B]">{doc.classification}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="surface-card rounded-2xl p-4">
                <h3 className="font-display text-xs font-semibold text-[#111827]">
                  Deterministic Checks ({activeCase.validationResults.length})
                </h3>
                <div className="mt-2.5 space-y-2.5">
                  {activeCase.validationResults.map((v) => (
                    <div
                      key={v.id}
                      className="border-b border-slate-100 pb-2 text-xs last:border-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#64748B]">{v.ruleId}</span>
                        <ValidationSeverityTag severity={v.severity} />
                      </div>
                      <p className="mt-1 text-[#111827]">{v.message}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="surface-card rounded-2xl p-4">
                <h3 className="font-display text-xs font-semibold text-[#111827]">
                  Approved Knowledge Sources ({relevantKnowledge.length})
                </h3>
                {relevantKnowledge.length === 0 ? (
                  <p className="mt-2 text-xs text-[#64748B]">
                    No approved SOPs in Knowledge Center for {industryDef.shortName}.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs text-[#64748B]">
                    {relevantKnowledge.map((k) => (
                      <li key={k.id}>· {k.title}</li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </aside>

        {/* Right Conversation Workspace */}
        <div className="surface-card flex flex-col rounded-2xl xl:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200/75 px-5 py-3.5">
            <span className="font-display text-xs font-semibold text-[#111827]">
              Guided Case Reasoning & Evidence Citations
            </span>
            <ProvenanceMarker kind="ai_suggestion" />
          </div>

          <div className="min-h-[420px] max-h-[620px] flex-1 space-y-4 overflow-y-auto p-5">
            {loadingHistory ? (
              <p className="text-xs text-[#64748B]">Loading case conversation history...</p>
            ) : messages.length === 0 ? (
              <div className="surface-soft space-y-3 rounded-xl p-5 text-sm text-[#475569]">
                <p className="font-semibold text-[#111827]">
                  Ask the EXPERTOS Guidance Engine about {activeCase?.referenceCode}
                </p>
                <p className="text-xs leading-relaxed">
                  Guidance is grounded in attached source documents, deterministic validation
                  results, and approved organization SOPs.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {[
                    'Summarize all cross-document discrepancies and cite exact source locations.',
                    'What missing evidence or counterparty clarifications should I request next?',
                    'Draft a neutral escalation summary for specialist human review.',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setPrompt(sample)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-left text-xs text-[#111827] transition-colors hover:bg-[#F8FAFC]"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-2xl border p-4 ${
                    msg.role === 'user'
                      ? 'ml-8 border-slate-200/80 bg-[#F8FAFC]'
                      : 'mr-4 border-slate-200/80 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span className="font-semibold text-[#111827]">{msg.authorName}</span>
                    <div className="flex items-center gap-2">
                      {msg.confidence && <ConfidenceIndicator level={msg.confidence} />}
                      <span className="font-mono text-[11px] tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>

                  <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[#111827]">
                    {msg.content}
                  </p>

                  {msg.uncertaintyNote && (
                    <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                      <span className="font-semibold">Uncertainty & Verification Note: </span>
                      <span>{msg.uncertaintyNote}</span>
                    </div>
                  )}

                  {msg.evidenceReferences && msg.evidenceReferences.length > 0 && (
                    <div className="mt-3 border-t border-slate-100 pt-3">
                      <p className="text-xs font-semibold text-[#111827]">Evidence References</p>
                      <ul className="mt-1.5 space-y-1.5 text-xs text-[#475569]">
                        {msg.evidenceReferences.map((ref, idx) => (
                          <li key={idx} className="flex items-start justify-between gap-2">
                            <span>
                              <strong className="text-[#111827]">{ref.title}</strong> ({ref.location}
                              ): {ref.excerpt}
                            </span>
                            {ref.sourceType === 'document' && ref.sourceId && (
                              <button
                                type="button"
                                onClick={() => onOpenDocument(ref.sourceId)}
                                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[#059669] hover:underline"
                              >
                                <span>View</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.recommendedActions && msg.recommendedActions.length > 0 && (
                    <div className="mt-3 border-t border-slate-100 pt-3">
                      <p className="text-xs font-semibold text-[#111827]">Recommended Next Steps</p>
                      <ul className="mt-1.5 space-y-1 text-xs text-[#475569]">
                        {msg.recommendedActions.map((act, idx) => (
                          <li key={idx}>
                            {idx + 1}. {act}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.role === 'expert_ai' && (
                    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-[11px] text-[#64748B]">
                          {msg.regulatedBoundaryNotice}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {msg.structuredOutput && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedContractId((prev) => (prev === msg.id ? null : msg.id))
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC] whitespace-nowrap"
                            >
                              <FileCode2 className="h-3.5 w-3.5 text-[#64748B]" />
                              <span>
                                {expandedContractId === msg.id
                                  ? 'Hide Output Contract'
                                  : 'Inspect Output Contract'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={escalatedMsgId === msg.id}
                            onClick={() => handleEscalateFromMessage(msg)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/60 px-2.5 py-1 text-xs font-medium text-[#047857] hover:bg-emerald-50 disabled:opacity-60 whitespace-nowrap"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>
                              {escalatedMsgId === msg.id
                                ? 'Sent to Review Queue'
                                : 'Escalate to Human Review'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {msg.structuredOutput && expandedContractId === msg.id && (
                        <div className="surface-soft space-y-4 rounded-xl p-4 text-xs">
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            <div>
                              <span className="block text-[11px] text-[#64748B]">
                                Contract Industry
                              </span>
                              <span className="font-mono font-semibold uppercase text-[#111827]">
                                {msg.structuredOutput.industry}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11px] text-[#64748B]">Jurisdiction</span>
                              <span className="font-medium text-[#111827]">
                                {msg.structuredOutput.jurisdiction || 'Not specified'}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11px] text-[#64748B]">
                                Pipeline Status
                              </span>
                              <SemanticStatusBadge
                                tone={
                                  msg.structuredOutput.status === 'ready_for_review'
                                    ? 'emerald'
                                    : msg.structuredOutput.status === 'escalated'
                                      ? 'red'
                                      : 'amber'
                                }
                                label={msg.structuredOutput.status}
                              />
                            </div>
                            <div>
                              <span className="block text-[11px] text-[#64748B]">Task Type</span>
                              <span className="font-medium text-[#111827]">
                                {msg.structuredOutput.task_type}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11px] text-[#64748B]">
                                Human Review Required
                              </span>
                              <span className="font-semibold text-[#111827]">
                                {msg.structuredOutput.human_review_required ? 'Yes' : 'No'}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11px] text-[#64748B]">Confidence</span>
                              <span className="font-mono font-semibold uppercase text-[#111827]">
                                {msg.structuredOutput.confidence}
                              </span>
                            </div>
                          </div>

                          {msg.structuredOutput.escalation_reason && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50/75 px-3 py-2 text-rose-900">
                              <span className="font-semibold">Escalation Reason: </span>
                              {msg.structuredOutput.escalation_reason}
                            </div>
                          )}

                          {msg.structuredOutput.extracted_fields.length > 0 && (
                            <div>
                              <p className="mb-1.5 font-semibold text-[#111827]">
                                Extracted Fields ({msg.structuredOutput.extracted_fields.length})
                              </p>
                              <div className="overflow-x-auto rounded-lg border border-slate-200/80 bg-white">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[#64748B]">
                                    <tr>
                                      <th className="px-2.5 py-1.5 font-medium">Field</th>
                                      <th className="px-2.5 py-1.5 font-medium">Value</th>
                                      <th className="px-2.5 py-1.5 font-medium">
                                        Source &amp; Section
                                      </th>
                                      <th className="px-2.5 py-1.5 font-medium">Confidence</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {msg.structuredOutput.extracted_fields.map((f, idx) => (
                                      <tr key={idx}>
                                        <td className="px-2.5 py-1.5 font-mono text-[#111827]">
                                          {f.field_name}
                                        </td>
                                        <td className="px-2.5 py-1.5 font-medium text-[#111827]">
                                          {f.extracted_value}
                                        </td>
                                        <td className="px-2.5 py-1.5 text-[#64748B]">
                                          {f.source_document} ({f.page_or_section})
                                          {f.evidence_text ? (
                                            <span className="block text-[10px] text-[#94A3B8]">
                                              &ldquo;{f.evidence_text}&rdquo;
                                            </span>
                                          ) : null}
                                        </td>
                                        <td className="px-2.5 py-1.5 font-mono uppercase text-[#475569]">
                                          {f.confidence}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                          {msg.structuredOutput.findings.length > 0 && (
                            <div>
                              <p className="mb-1.5 font-semibold text-[#111827]">
                                Structured Findings ({msg.structuredOutput.findings.length})
                              </p>
                              <div className="space-y-2">
                                {msg.structuredOutput.findings.map((finding, idx) => (
                                  <div
                                    key={idx}
                                    className="space-y-1 rounded-lg border border-slate-200/80 bg-white p-2.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-medium text-[#111827]">
                                        {finding.description}
                                      </span>
                                      <SemanticStatusBadge
                                        tone={
                                          finding.severity === 'critical' ||
                                          finding.severity === 'high'
                                            ? 'red'
                                            : finding.severity === 'warning'
                                              ? 'amber'
                                              : 'slate'
                                        }
                                        label={finding.severity}
                                      />
                                    </div>
                                    <p className="text-[11px] text-[#64748B]">
                                      <span className="font-semibold text-[#111827]">Evidence:</span>{' '}
                                      {finding.evidence}
                                    </p>
                                    <p className="text-[11px] text-[#059669]">
                                      <span className="font-semibold">Next step:</span>{' '}
                                      {finding.recommended_next_step}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {msg.structuredOutput.missing_information.length > 0 && (
                            <div>
                              <p className="mb-1 font-semibold text-[#111827]">
                                Missing Information
                              </p>
                              <ul className="list-disc space-y-0.5 pl-4 text-[#475569]">
                                {msg.structuredOutput.missing_information.map((m, idx) => (
                                  <li key={idx}>{m}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          <details className="rounded-lg border border-slate-200/80 bg-white p-2.5">
                            <summary className="cursor-pointer font-medium text-[#111827]">
                              Raw Common Output Contract JSON
                            </summary>
                            <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-[#F1F5F9] p-3 font-mono text-[11px] text-[#111827]">
                              {JSON.stringify(msg.structuredOutput, null, 2)}
                            </pre>
                          </details>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSend} className="border-t border-slate-200/75 p-4">
            <div className="flex items-end gap-3">
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitPrompt();
                  }
                }}
                placeholder="Ask for discrepancy analysis, policy interpretation with citations, or next workflow steps..."
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !prompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#047857] disabled:opacity-60 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sending ? 'Analyzing...' : 'Ask Expert'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
