import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  FileText,
  MessageSquareText,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import type {
  AiConversationMessage,
  CaseRecord,
  CaseStatus,
  ConfidenceLevel,
  DocumentRecord,
  HumanApprovalItem,
  TaskRecord,
} from '../../shared/types';
import { INDUSTRY_THEME } from '../components/ui/DataCharts';
import {
  ApprovalStatusTag,
  CaseStatusTag,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PriorityLabel,
  ProvenanceMarker,
  TaskStatusTag,
  ValidationSeverityTag,
} from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function CaseDetailView({
  caseId,
  onBack,
  onOpenDocument,
  onOpenAiWorkspace,
  onDataChanged,
}: {
  caseId: string;
  onBack: () => void;
  onOpenDocument: (docId: string) => void;
  onOpenAiWorkspace: (caseId: string) => void;
  onDataChanged: () => void;
}) {
  const [caseRecord, setCaseRecord] = useState<CaseRecord | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [approvals, setApprovals] = useState<HumanApprovalItem[]>([]);
  const [messages, setMessages] = useState<AiConversationMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [validating, setValidating] = useState(false);

  const [escalateOpen, setEscalateOpen] = useState(false);
  const [actionType, setActionType] = useState('');
  const [proposedResolution, setProposedResolution] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('moderate');
  const [submittingEsc, setSubmittingEsc] = useState(false);

  async function loadDetail() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getCaseDetail(caseId);
      setCaseRecord(data.caseRecord);
      setDocuments(data.documents);
      setTasks(data.tasks);
      setApprovals(data.approvals);
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load case detail.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDetail();
  }, [caseId]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !caseRecord) return;
    setUploading(true);
    setError(null);
    try {
      const base64 = await readFileAsBase64(file);
      const res = await apiClient.uploadDocument({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: base64,
        industry: caseRecord.industry,
        caseId: caseRecord.id,
        autoExtract: true,
      });
      if (res.extractionWarning) {
        setError(`Document saved, but extraction returned a notice: ${res.extractionWarning}`);
      }
      await loadDetail();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleRunValidation() {
    if (!caseRecord) return;
    setValidating(true);
    setError(null);
    try {
      const res = await apiClient.validateCase(caseRecord.id);
      setCaseRecord(res.caseRecord);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation check failed.');
    } finally {
      setValidating(false);
    }
  }

  async function handleStatusUpdate(status: CaseStatus) {
    if (!caseRecord) return;
    setError(null);
    try {
      const res = await apiClient.updateCase(caseRecord.id, { status });
      setCaseRecord(res.caseRecord);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update denied.');
    }
  }

  async function handleSubmitEscalation(e: React.FormEvent) {
    e.preventDefault();
    if (!caseRecord) return;
    setSubmittingEsc(true);
    setError(null);
    try {
      const citations = documents.map((d) => `${d.fileName} (${d.classification})`);
      await apiClient.requestApproval({
        caseId: caseRecord.id,
        actionType,
        aiSummary: caseRecord.summary || 'Case escalated for regulated human decision.',
        proposedResolution,
        confidence,
        evidenceCitations: citations,
      });
      setEscalateOpen(false);
      setActionType('');
      setProposedResolution('');
      await loadDetail();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Escalation request failed.');
    } finally {
      setSubmittingEsc(false);
    }
  }

  if (loading) return <LoadingBlock rows={8} />;
  if (!caseRecord) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#111827]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>
        <ErrorBanner message={error || 'Case not found.'} />
      </div>
    );
  }

  const industryDef = INDUSTRY_DEFINITIONS[caseRecord.industry];
  const theme = INDUSTRY_THEME[caseRecord.industry];
  const allFacts = documents.flatMap((d) => d.extractedFacts);

  return (
    <div className="space-y-8">
      {/* Header & Controls */}
      <div className="border-b border-slate-200/75 pb-6">
        <button
          type="button"
          onClick={onBack}
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] transition-colors hover:text-[#111827]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to {industryDef.name}</span>
        </button>

        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className={`font-mono font-semibold ${theme.iconText}`}>
                {caseRecord.referenceCode}
              </span>
              <span aria-hidden="true">·</span>
              <span>{industryDef.name}</span>
              <span aria-hidden="true">·</span>
              <span>{caseRecord.workflowType}</span>
              {caseRecord.isSyntheticEvaluation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-amber-700">Synthetic Evaluation Case</span>
                </>
              )}
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-bold text-[#111827]">
              {caseRecord.title}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#64748B]">
              <span>Counterparty: {caseRecord.counterpartyName}</span>
              <span>Jurisdiction: {caseRecord.jurisdiction}</span>
              <span>Assignee: {caseRecord.assignedUserName || 'Unassigned'}</span>
              <span>Due: {caseRecord.dueDate || 'Not set'}</span>
              <CaseStatusTag status={caseRecord.status} />
              <PriorityLabel priority={caseRecord.priority} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Case status"
              value={caseRecord.status}
              onChange={(e) => handleStatusUpdate(e.target.value as CaseStatus)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#111827]"
            >
              <option value="intake">Intake</option>
              <option value="in_review">In Review</option>
              <option value="exception_flagged">Exception Flagged</option>
              <option value="awaiting_approval">Awaiting Approval</option>
              <option value="closed">Closed</option>
            </select>

            <button
              type="button"
              onClick={() => onOpenAiWorkspace(caseRecord.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
            >
              <MessageSquareText className="h-3.5 w-3.5 text-[#059669]" />
              <span>AI Expert Guidance ({messages.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActionType(`${industryDef.shortName} Review & Sign-Off`);
                setEscalateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Request Human Approval</span>
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {/* 1. Deterministic Validation Results */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Deterministic Validation Checks
            </h2>
            <ProvenanceMarker kind="deterministic_check" />
          </div>
          <button
            type="button"
            onClick={handleRunValidation}
            disabled={validating}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${validating ? 'animate-spin' : ''}`} />
            <span>Re-run Rules</span>
          </button>
        </div>

        <div className="surface-card divide-y divide-slate-100 rounded-2xl">
          {caseRecord.validationResults.map((val) => (
            <div
              key={val.id}
              className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-start"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#64748B]">
                    {val.ruleId}
                  </span>
                  <span className="text-sm font-semibold text-[#111827]">{val.ruleTitle}</span>
                  <ValidationSeverityTag severity={val.severity} />
                </div>
                <p className="text-sm text-[#111827]">{val.message}</p>
                <p className="text-xs text-[#64748B]">{val.details}</p>
                {val.sourceEvidence.length > 0 && (
                  <p className="font-mono text-[11px] text-[#64748B]">
                    Evidence: {val.sourceEvidence.join(' | ')}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Source Documents & 3. Extracted Facts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="space-y-3 xl:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Source Documents ({documents.length})
            </h2>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]">
              <Upload className="h-3.5 w-3.5 text-[#059669]" />
              <span>{uploading ? 'Uploading & Extracting...' : 'Upload to Case'}</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.tsv,.txt,.json"
                onChange={handleFileUpload}
                disabled={uploading}
                className="sr-only"
              />
            </label>
          </div>

          {documents.length === 0 ? (
            <div className="surface-card rounded-2xl p-6 text-xs leading-relaxed text-[#64748B]">
              No source documents attached. Upload a PDF, image, or CSV spreadsheet to extract
              structured facts and run cross-document checks.
            </div>
          ) : (
            <div className="surface-card divide-y divide-slate-100 rounded-2xl">
              {documents.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id)}
                      className="flex items-center gap-2 text-left text-sm font-medium text-[#059669] hover:underline"
                    >
                      <FileText className="h-4 w-4 shrink-0" />
                      <span className="truncate">{doc.fileName}</span>
                    </button>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      {doc.classification} · {doc.extractedFacts.length} facts ·{' '}
                      {doc.extractionStatus}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(doc.id)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC] whitespace-nowrap"
                  >
                    Inspect
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 xl:col-span-7">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Extracted Facts & Evidence Provenance ({allFacts.length})
            </h2>
            <ProvenanceMarker kind="extracted_fact" />
          </div>

          {allFacts.length === 0 ? (
            <div className="surface-card rounded-2xl p-6 text-xs leading-relaxed text-[#64748B]">
              Extracted fields linked to document pages and table rows will appear here once source
              documents are processed.
            </div>
          ) : (
            <div className="surface-card overflow-x-auto rounded-2xl">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Field</th>
                    <th className="px-4 py-2.5 font-medium">Extracted Value</th>
                    <th className="px-4 py-2.5 font-medium">Source Document & Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allFacts.map((fact) => (
                    <tr key={fact.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 text-xs font-medium text-[#111827]">
                        {fact.fieldLabel}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-[#111827] tabular-nums">
                        {fact.value}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B]">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(fact.sourceDocumentId)}
                          className="text-[#059669] hover:underline"
                        >
                          {fact.sourceDocumentName}
                        </button>{' '}
                        · {fact.sourceLocation}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* 4. Human Approval History & Case Tasks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Human Approval History ({approvals.length})
            </h2>
            <ProvenanceMarker kind="human_decision" />
          </div>
          {approvals.length === 0 ? (
            <div className="surface-card rounded-2xl p-6 text-xs text-[#64748B]">
              No human approval requests logged on this case yet. Regulated actions require
              escalation.
            </div>
          ) : (
            <div className="surface-card divide-y divide-slate-100 rounded-2xl">
              {approvals.map((apr) => (
                <div key={apr.id} className="space-y-1.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#111827]">{apr.actionType}</span>
                    <ApprovalStatusTag status={apr.status} />
                  </div>
                  <p className="text-xs text-[#475569]">{apr.proposedResolution}</p>
                  {apr.decisionRationale && (
                    <p className="text-xs text-[#64748B]">
                      Reviewer ({apr.reviewedByName}): {apr.decisionRationale}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Associated Tasks ({tasks.length})
          </h2>
          {tasks.length === 0 ? (
            <div className="surface-card rounded-2xl p-6 text-xs text-[#64748B]">
              No tasks linked to this case. Create tasks from Tasks & Cases.
            </div>
          ) : (
            <div className="surface-card divide-y divide-slate-100 rounded-2xl">
              {tasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <p className="text-sm font-medium text-[#111827]">{t.title}</p>
                    <p className="text-xs text-[#64748B]">
                      {t.assignedUserName || 'Unassigned'} {t.dueDate ? `· Due ${t.dueDate}` : ''}
                    </p>
                  </div>
                  <TaskStatusTag status={t.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Escalation Modal */}
      <Modal
        open={escalateOpen}
        onClose={() => setEscalateOpen(false)}
        title="Request Human Specialist Approval"
        subtitle={industryDef.humanControlBoundary}
      >
        <form onSubmit={handleSubmitEscalation} className="space-y-4">
          <div>
            <label htmlFor="esc-action" className="block text-xs font-medium text-[#111827]">
              Regulated Decision / Action Type
            </label>
            <input
              id="esc-action"
              type="text"
              required
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              placeholder="e.g., Approve Amended Commercial Invoice & Release Shipment"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
            />
          </div>

          <div>
            <label htmlFor="esc-resolution" className="block text-xs font-medium text-[#111827]">
              Proposed Resolution & Operator Notes
            </label>
            <textarea
              id="esc-resolution"
              rows={4}
              required
              value={proposedResolution}
              onChange={(e) => setProposedResolution(e.target.value)}
              placeholder="Summarize findings, deterministic validation checks, and recommended next action for the qualified reviewer."
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
            />
          </div>

          <div>
            <label htmlFor="esc-conf" className="block text-xs font-medium text-[#111827]">
              Operator / AI Confidence Assessment
            </label>
            <select
              id="esc-conf"
              value={confidence}
              onChange={(e) => setConfidence(e.target.value as ConfidenceLevel)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
            >
              <option value="high">High — All cross-checks verified</option>
              <option value="moderate">Moderate — Minor gaps or manual check required</option>
              <option value="low">Low — Discrepancy or policy ambiguity flagged</option>
            </select>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-200/75 pt-4">
            <button
              type="button"
              onClick={() => setEscalateOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingEsc}
              className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-60"
            >
              {submittingEsc ? 'Submitting...' : 'Send to Review Queue'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
