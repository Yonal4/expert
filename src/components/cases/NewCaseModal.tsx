import React, { useState } from 'react';
import { INDUSTRY_DEFINITIONS, INDUSTRY_LIST } from '../../../shared/industries';
import type { CaseRecord, IndustryId, PriorityLevel, TeamMemberView } from '../../../shared/types';
import { ErrorBanner, Modal } from '../ui/Primitives';
import { apiClient } from '../../services/apiClient';

export function NewCaseModal({
  open,
  defaultIndustry,
  members,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultIndustry: IndustryId;
  members: TeamMemberView[];
  onClose: () => void;
  onCreated: (c: CaseRecord) => void;
}) {
  const [industry, setIndustry] = useState<IndustryId>(defaultIndustry);
  const [title, setTitle] = useState('');
  const [workflowType, setWorkflowType] = useState(
    INDUSTRY_DEFINITIONS[defaultIndustry].workflows[0]
  );
  const [priority, setPriority] = useState<PriorityLevel>('medium');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [jurisdiction, setJurisdiction] = useState('United States');
  const [dueDate, setDueDate] = useState('');
  const [assignedUserId, setAssignedUserId] = useState('');
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleIndustryChange(next: IndustryId) {
    setIndustry(next);
    setWorkflowType(INDUSTRY_DEFINITIONS[next].workflows[0]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await apiClient.createCase({
        title,
        industry,
        workflowType,
        priority,
        counterpartyName: counterpartyName || 'Unspecified Counterparty',
        jurisdiction,
        dueDate: dueDate || undefined,
        assignedUserId: assignedUserId || undefined,
        summary,
      });
      setTitle('');
      setSummary('');
      setCounterpartyName('');
      onCreated(res.caseRecord);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create case.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Open New Operational Case"
      subtitle="Create a structured case with industry-specific deterministic rules and human review gates."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="case-industry" className="block text-xs font-medium text-[#111827]">
              Industry Workspace
            </label>
            <select
              id="case-industry"
              value={industry}
              onChange={(e) => handleIndustryChange(e.target.value as IndustryId)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            >
              {INDUSTRY_LIST.map((ind) => (
                <option key={ind.id} value={ind.id}>
                  {ind.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="case-workflow" className="block text-xs font-medium text-[#111827]">
              Workflow Template
            </label>
            <select
              id="case-workflow"
              value={workflowType}
              onChange={(e) => setWorkflowType(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            >
              {INDUSTRY_DEFINITIONS[industry].workflows.map((wf) => (
                <option key={wf} value={wf}>
                  {wf}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="case-title" className="block text-xs font-medium text-[#111827]">
            Case Title
          </label>
          <input
            id="case-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Container MSKU-4821 PO vs Commercial Invoice Review"
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="case-counterparty" className="block text-xs font-medium text-[#111827]">
              Counterparty / Account / Claimant
            </label>
            <input
              id="case-counterparty"
              type="text"
              value={counterpartyName}
              onChange={(e) => setCounterpartyName(e.target.value)}
              placeholder="Supplier, Insured, Payer, or Client"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="case-jurisdiction" className="block text-xs font-medium text-[#111827]">
              Jurisdiction
            </label>
            <input
              id="case-jurisdiction"
              type="text"
              value={jurisdiction}
              onChange={(e) => setJurisdiction(e.target.value)}
              placeholder="United States / EU / SG"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="case-priority" className="block text-xs font-medium text-[#111827]">
              Priority
            </label>
            <select
              id="case-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            >
              <option value="low">Low</option>
              <option value="medium">Standard</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div>
            <label htmlFor="case-due" className="block text-xs font-medium text-[#111827]">
              Due Date
            </label>
            <input
              id="case-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="case-assignee" className="block text-xs font-medium text-[#111827]">
              Assigned Employee
            </label>
            <select
              id="case-assignee"
              value={assignedUserId}
              onChange={(e) => setAssignedUserId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            >
              <option value="">Assign to me</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.fullName} ({m.role})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="case-summary" className="block text-xs font-medium text-[#111827]">
            Operational Context / Notes
          </label>
          <textarea
            id="case-summary"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Describe key references, shipment deadlines, claim details, or accounting period."
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200/75 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] disabled:opacity-60"
          >
            {saving ? 'Creating...' : 'Create Case'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
