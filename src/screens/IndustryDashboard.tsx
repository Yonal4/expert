import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  FileText,
  FolderKanban,
  MessageSquareText,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import type {
  CaseRecord,
  DocumentRecord,
  HumanApprovalItem,
  IndustryId,
  KnowledgeArticle,
} from '../../shared/types';
import type { NavRoute } from '../components/layout/AppShell';
import { INDUSTRY_THEME, StackedProportionBar } from '../components/ui/DataCharts';
import { CaseStatusTag, EmptyState, PriorityLabel } from '../components/ui/Primitives';

export function IndustryDashboard({
  industry,
  cases,
  documents,
  approvals,
  knowledgeArticles,
  onOpenNewCase,
  onSelectCase,
  onOpenDocuments,
  onOpenKnowledge,
  onNavigate,
}: {
  industry: IndustryId;
  cases: CaseRecord[];
  documents: DocumentRecord[];
  approvals: HumanApprovalItem[];
  knowledgeArticles: KnowledgeArticle[];
  onOpenNewCase: (industry: IndustryId) => void;
  onSelectCase: (caseId: string) => void;
  onOpenDocuments: () => void;
  onOpenKnowledge: () => void;
  onNavigate?: (route: NavRoute) => void;
}) {
  const def = INDUSTRY_DEFINITIONS[industry];
  const theme = INDUSTRY_THEME[industry];
  const IndustryIcon = theme.icon;

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const indCases = cases.filter((c) => c.industry === industry);
  const indDocs = documents.filter((d) => d.industry === industry);
  const indApprovals = approvals.filter((a) => a.industry === industry && a.status === 'pending');
  const indKnowledge = knowledgeArticles.filter(
    (k) => k.industry === industry && k.status === 'approved'
  );

  const filteredCases = indCases.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        c.referenceCode.toLowerCase().includes(q) ||
        c.counterpartyName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const flaggedCount = indCases.filter((c) =>
    c.validationResults.some((v) => v.severity === 'fail')
  ).length;

  const statusBreakdown = useMemo(
    () => [
      {
        label: 'Approved',
        value: indCases.filter((c) => c.status === 'approved' || c.status === 'closed').length,
        colorHex: '#059669',
      },
      {
        label: 'In Review',
        value: indCases.filter((c) => c.status === 'in_review').length,
        colorHex: theme.accentHex,
      },
      {
        label: 'Awaiting Approval',
        value: indCases.filter((c) => c.status === 'awaiting_approval').length,
        colorHex: '#D97706',
      },
      {
        label: 'Exception Flagged',
        value: indCases.filter((c) => c.status === 'exception_flagged').length,
        colorHex: '#E11D48',
      },
      {
        label: 'Intake',
        value: indCases.filter((c) => c.status === 'intake').length,
        colorHex: '#94A3B8',
      },
    ],
    [indCases, theme.accentHex]
  );

  return (
    <div className="space-y-7">
      {/* Industry Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 lg:flex-row lg:items-end">
        <div className="flex max-w-3xl items-start gap-4">
          <span
            className={`mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${theme.softBg} ${theme.softBorder} ${theme.iconText}`}
          >
            <IndustryIcon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className={`font-mono font-semibold ${theme.iconText}`}>{def.code}</span>
              <span aria-hidden="true">·</span>
              <span>Rule Pack {def.deterministicRulePackVersion}</span>
              <span aria-hidden="true">·</span>
              <span>{def.buyerProfiles.join(', ')}</span>
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
              {def.name}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">{def.summary}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenDocuments}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Upload Source Docs</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNewCase(industry)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Open {def.shortName} Case</span>
          </button>
        </div>
      </div>

      {/* Workspace Navigation Strip */}
      {onNavigate && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('tasks_cases')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-white"
          >
            <FolderKanban className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Tasks & Cases</span>
          </button>
          <button
            type="button"
            onClick={onOpenDocuments}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-white"
          >
            <FileText className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Document Center ({indDocs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ai_expert')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-white"
          >
            <MessageSquareText className="h-3.5 w-3.5 text-[#059669]" />
            <span>AI Expert Workspace</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-white"
          >
            <CheckSquare className="h-3.5 w-3.5 text-amber-600" />
            <span>Human Review Queue ({indApprovals.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-white"
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Reports & Analytics</span>
          </button>
        </div>
      )}

      {/* Regulated Human Boundary Notice */}
      <div className="surface-soft rounded-2xl p-4 text-xs text-[#475569]">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
          <div>
            <span className="font-semibold text-[#111827]">Human Control & Regulatory Boundary: </span>
            <span>{def.humanControlBoundary}</span>
          </div>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#64748B]">{def.shortName} Cases</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {indCases.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#64748B]">Flagged Discrepancies</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700 tabular-nums">
            {flaggedCount}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#64748B]">Pending Specialist Approval</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {indApprovals.length}
          </p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#64748B]">Source Docs / Approved SOPs</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {indDocs.length}{' '}
            <span className="text-sm font-normal text-[#94A3B8]">/ {indKnowledge.length}</span>
          </p>
        </div>
      </div>

      {indCases.length > 0 && (
        <div className="surface-card rounded-2xl p-5">
          <p className="mb-3 font-display text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            {def.shortName} Queue Status Distribution
          </p>
          <StackedProportionBar segments={statusBreakdown} />
        </div>
      )}

      {/* Case Queue & Rule Pack Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              {def.shortName} Case Queue
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search reference or counterparty..."
                  className="rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#059669] focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="intake">Intake</option>
                <option value="in_review">In Review</option>
                <option value="exception_flagged">Exception Flagged</option>
                <option value="awaiting_approval">Awaiting Approval</option>
                <option value="approved">Approved</option>
              </select>
            </div>
          </div>

          {filteredCases.length === 0 ? (
            <EmptyState
              title={`No ${def.shortName} cases yet`}
              description={`Create a structured ${def.shortName} case and attach ${def.documentClassifications.slice(0, 3).join(', ')} files for deterministic validation and source-linked AI guidance.`}
              actionLabel={`Open First ${def.shortName} Case`}
              onAction={() => onOpenNewCase(industry)}
            />
          ) : (
            <div className="surface-card overflow-x-auto rounded-2xl">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Ref</th>
                    <th className="px-4 py-2.5 font-medium">Case & Workflow</th>
                    <th className="px-4 py-2.5 font-medium">Assignee</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCases.map((c) => {
                    const failCount = c.validationResults.filter((v) => v.severity === 'fail').length;
                    return (
                      <tr
                        key={c.id}
                        onClick={() => onSelectCase(c.id)}
                        className="cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                      >
                        <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#111827] whitespace-nowrap">
                          {c.referenceCode}
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-[#111827]">{c.title}</p>
                          <p className="text-xs text-[#64748B]">
                            {c.workflowType} · {c.counterpartyName}
                            {failCount > 0 && (
                              <span className="ml-2 font-medium text-rose-700">
                                · {failCount} rule discrepancy
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[#64748B]">
                          {c.assignedUserName || 'Unassigned'}
                        </td>
                        <td className="px-4 py-2.5">
                          <CaseStatusTag status={c.status} />
                        </td>
                        <td className="px-4 py-2.5">
                          <PriorityLabel priority={c.priority} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Deterministic Rule Pack & Accepted Document Types */}
        <aside className="space-y-5 xl:col-span-4">
          <div className="surface-card rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#111827]">
                Active Deterministic Rule Pack
              </h3>
              <span className="font-mono text-[11px] text-[#64748B]">
                {def.deterministicRulePackVersion}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#64748B]">
              Executed in server code outside the language model.
            </p>
            <div className="mt-4 space-y-3 divide-y divide-slate-100">
              {def.deterministicRules.map((rule) => (
                <div key={rule.ruleId} className="pt-3 first:pt-0">
                  <p className={`font-mono text-xs font-semibold ${theme.iconText}`}>
                    {rule.ruleId} · {rule.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B]">{rule.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="surface-card rounded-2xl p-5">
            <h3 className="font-display text-sm font-semibold text-[#111827]">
              Supported Classifications & Readiness
            </h3>
            <ul className="mt-3 space-y-1.5 text-xs text-[#64748B]">
              {def.documentClassifications.map((cls) => (
                <li key={cls}>· {cls}</li>
              ))}
            </ul>
            <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-[#64748B]">
              {def.regulatoryReadinessNote}
            </p>
            <button
              type="button"
              onClick={onOpenKnowledge}
              className="mt-3 text-xs font-medium text-[#059669] hover:text-[#047857]"
            >
              Manage {def.shortName} SOPs in Knowledge Center →
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
