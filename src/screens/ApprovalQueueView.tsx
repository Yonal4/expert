import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import type { HumanApprovalItem, OrgRole } from '../../shared/types';
import {
  ApprovalStatusTag,
  ConfidenceIndicator,
  EmptyState,
  ErrorBanner,
  Modal,
  ProvenanceMarker,
  ValidationSeverityTag,
} from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

export function ApprovalQueueView({
  approvals,
  activeRole,
  onSelectCase,
  onApprovalsChanged,
}: {
  approvals: HumanApprovalItem[];
  activeRole: OrgRole;
  onSelectCase: (caseId: string) => void;
  onApprovalsChanged: () => void;
}) {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [reviewTarget, setReviewTarget] = useState<HumanApprovalItem | null>(null);
  const [decision, setDecision] = useState<'approved' | 'approved_with_edits' | 'rejected'>(
    'approved'
  );
  const [rationale, setRationale] = useState('');
  const [correctedResolution, setCorrectedResolution] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canReview = ['admin', 'supervisor', 'specialist'].includes(activeRole);
  const visible = approvals.filter((a) => (filter === 'pending' ? a.status === 'pending' : true));

  async function handleSubmitDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiClient.decideApproval(reviewTarget.id, {
        decision,
        rationale,
        correctedResolution: decision === 'approved_with_edits' ? correctedResolution : undefined,
      });
      setReviewTarget(null);
      setRationale('');
      setCorrectedResolution('');
      onApprovalsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record decision.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Human Accountability
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Human Review Queue
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Authorized specialists review escalated regulated actions. Reviewer corrections
            automatically create regression evaluation test cases.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
              filter === 'pending'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Pending Review ({approvals.filter((a) => a.status === 'pending').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
              filter === 'all'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            All Decisions ({approvals.length})
          </button>
        </div>
      </div>

      {!canReview && (
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/75 px-4 py-3 text-xs text-amber-900">
          Your current role is <strong className="capitalize">{activeRole}</strong>. Only
          Supervisors, Specialists, or Administrators may approve or reject regulated decisions.
        </div>
      )}

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {visible.length === 0 ? (
        <EmptyState
          title="No human approvals in this view"
          description="When an operator escalates a customs amendment, insurance claim determination, medical coding submission, or tax filing from Case Detail or AI Expert Workspace, it appears here."
        />
      ) : (
        <div className="space-y-4">
          {visible.map((item) => (
            <div key={item.id} className="surface-card space-y-4 rounded-2xl p-6">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                    <button
                      type="button"
                      onClick={() => onSelectCase(item.caseId)}
                      className="font-mono font-semibold text-[#059669] hover:text-[#047857] hover:underline"
                    >
                      {item.caseReferenceCode}
                    </button>
                    <span aria-hidden="true">·</span>
                    <span>{INDUSTRY_DEFINITIONS[item.industry].name}</span>
                    <span aria-hidden="true">·</span>
                    <span>Requested by {item.requestedByName}</span>
                  </div>
                  <h2 className="mt-1 font-display text-lg font-semibold text-[#111827]">
                    {item.actionType}
                  </h2>
                  <p className="text-xs text-[#64748B]">{item.caseTitle}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <ConfidenceIndicator level={item.confidence} />
                  <ApprovalStatusTag status={item.status} />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#111827]">
                      Proposed Resolution
                    </span>
                    <ProvenanceMarker kind="ai_suggestion" />
                  </div>
                  <p className="text-sm leading-relaxed text-[#111827]">
                    {item.proposedResolution}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    <strong className="text-[#111827]">Regulated Boundary:</strong>{' '}
                    {item.regulatedDomainBoundary}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#111827]">
                      Deterministic Validation Snapshot
                    </span>
                    <ProvenanceMarker kind="deterministic_check" />
                  </div>
                  {item.validationSnapshot.length === 0 ? (
                    <p className="text-xs text-[#64748B]">No deterministic checks attached.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {item.validationSnapshot.map((v) => (
                        <div key={v.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-[#475569]">
                            <span className="font-mono font-semibold text-[#111827]">
                              {v.ruleId}
                            </span>
                            : {v.message}
                          </span>
                          <ValidationSeverityTag severity={v.severity} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {item.status !== 'pending' ? (
                <div className="surface-soft space-y-1 rounded-xl p-3.5 text-xs text-[#475569]">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#059669]" />
                    <span className="font-semibold text-[#111827]">
                      Reviewed by {item.reviewedByName} ({item.reviewedByRole})
                    </span>
                  </div>
                  <p>Rationale: {item.decisionRationale}</p>
                  {item.correctedResolution && (
                    <p>
                      <strong className="text-[#111827]">
                        Human Correction (Saved to Evaluation Suite):
                      </strong>{' '}
                      {item.correctedResolution}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => onSelectCase(item.caseId)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
                  >
                    Inspect Case Evidence
                  </button>
                  {canReview && (
                    <button
                      type="button"
                      onClick={() => {
                        setReviewTarget(item);
                        setCorrectedResolution(item.proposedResolution);
                      }}
                      className="rounded-xl bg-[#059669] px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857]"
                    >
                      Record Specialist Decision
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Decision Modal */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Record Human Specialist Decision"
        subtitle={reviewTarget ? `${reviewTarget.caseReferenceCode} · ${reviewTarget.actionType}` : ''}
      >
        <form onSubmit={handleSubmitDecision} className="space-y-4">
          <div>
            <label htmlFor="dec-choice" className="block text-xs font-medium text-[#111827]">
              Decision Outcome
            </label>
            <select
              id="dec-choice"
              value={decision}
              onChange={(e) =>
                setDecision(e.target.value as 'approved' | 'approved_with_edits' | 'rejected')
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            >
              <option value="approved">Approve As Proposed</option>
              <option value="approved_with_edits">
                Approve with Corrections (Creates Evaluation Case)
              </option>
              <option value="rejected">
                Reject &amp; Return to Operator (Creates Evaluation Case)
              </option>
            </select>
          </div>

          {decision === 'approved_with_edits' && (
            <div>
              <label htmlFor="dec-corrected" className="block text-xs font-medium text-[#111827]">
                Corrected Resolution
              </label>
              <textarea
                id="dec-corrected"
                rows={3}
                required
                value={correctedResolution}
                onChange={(e) => setCorrectedResolution(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="dec-rationale" className="block text-xs font-medium text-[#111827]">
              Audit Rationale (Mandatory)
            </label>
            <textarea
              id="dec-rationale"
              rows={3}
              required
              minLength={5}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Document policy basis, verified evidence, and reason for approval or rejection."
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-200/75 pt-4">
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Confirm Decision'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
