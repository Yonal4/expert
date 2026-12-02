import React, { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  CheckSquare,
  FileText,
  FolderKanban,
  Plus,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { INDUSTRY_DEFINITIONS, INDUSTRY_LIST } from '../../shared/industries';
import type {
  AnalyticsSummary,
  CaseRecord,
  DocumentRecord,
  HumanApprovalItem,
  IndustryId,
  Organization,
  TaskRecord,
} from '../../shared/types';
import type { NavRoute } from '../components/layout/AppShell';
import {
  HorizontalBarList,
  INDUSTRY_THEME,
  MetricRing,
  StackedProportionBar,
} from '../components/ui/DataCharts';
import {
  ApprovalStatusTag,
  CaseStatusTag,
  EmptyState,
  LoadingBlock,
  PriorityLabel,
} from '../components/ui/Primitives';

export function OverviewDashboard({
  organization,
  cases,
  documents,
  tasks,
  approvals,
  analytics,
  loading,
  onOpenNewCase,
  onSelectCase,
  onNavigate,
}: {
  organization: Organization;
  cases: CaseRecord[];
  documents: DocumentRecord[];
  tasks: TaskRecord[];
  approvals: HumanApprovalItem[];
  analytics: AnalyticsSummary | null;
  loading: boolean;
  onOpenNewCase: (industry?: IndustryId) => void;
  onSelectCase: (caseId: string) => void;
  onNavigate: (route: NavRoute) => void;
}) {
  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'pending'),
    [approvals]
  );
  const openTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed'),
    [tasks]
  );
  const extractedDocsCount = useMemo(
    () => documents.filter((d) => d.extractionStatus === 'extracted').length,
    [documents]
  );

  const industryChartItems = useMemo(
    () =>
      INDUSTRY_LIST.map((ind) => {
        const indCases = cases.filter((c) => c.industry === ind.id);
        const flagged = indCases.filter((c) => c.status === 'exception_flagged').length;
        return {
          id: ind.id,
          label: ind.name,
          value: indCases.length,
          secondaryValue: flagged,
          secondaryLabel: 'flagged',
          colorHex: INDUSTRY_THEME[ind.id].accentHex,
        };
      }),
    [cases]
  );

  const statusSegments = useMemo(
    () => [
      {
        label: 'Approved',
        value: cases.filter((c) => c.status === 'approved' || c.status === 'closed').length,
        colorHex: '#059669',
      },
      {
        label: 'In Review',
        value: cases.filter((c) => c.status === 'in_review').length,
        colorHex: '#0F766E',
      },
      {
        label: 'Awaiting Approval',
        value: cases.filter((c) => c.status === 'awaiting_approval').length,
        colorHex: '#D97706',
      },
      {
        label: 'Exception Flagged',
        value: cases.filter((c) => c.status === 'exception_flagged').length,
        colorHex: '#E11D48',
      },
      {
        label: 'Intake',
        value: cases.filter((c) => c.status === 'intake').length,
        colorHex: '#94A3B8',
      },
    ],
    [cases]
  );

  const recentActivity = useMemo(() => {
    const caseEvents = cases.slice(0, 4).map((c) => ({
      id: `c-${c.id}`,
      title: `${c.referenceCode} · ${c.title}`,
      detail: `${INDUSTRY_DEFINITIONS[c.industry].shortName} case · ${c.status.replace('_', ' ')}`,
      timestamp: c.updatedAt || c.createdAt,
      onClick: () => onSelectCase(c.id),
    }));
    const docEvents = documents.slice(0, 3).map((d) => ({
      id: `d-${d.id}`,
      title: d.fileName,
      detail: `Document ${d.extractionStatus} · ${d.classification}`,
      timestamp: d.uploadedAt,
      onClick: () => onNavigate('documents'),
    }));
    return [...caseEvents, ...docEvents]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 5);
  }, [cases, documents, onSelectCase, onNavigate]);

  if (loading) {
    return <LoadingBlock rows={6} />;
  }

  const passRate = analytics?.validationPassRate ?? 0;

  return (
    <div className="space-y-8">
      {/* Welcome Section */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/80 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
            {organization.name} · {organization.legalCountry}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Operations Overview
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Unified case intake, deterministic document validation, and human-supervised decision
            queues across all active industry verticals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Upload Document</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ai_expert')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <span>AI Expert Workspace</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNewCase(organization.primaryIndustry)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#115E59] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Case</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Active Cases</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F1F5F9] text-[#111827]">
              <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {analytics?.activeCases ?? cases.length}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {analytics?.totalCases ?? cases.length} total cases recorded
          </p>
        </div>

        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Pending Human Approvals</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {pendingApprovals.length}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Regulated actions awaiting sign-off</p>
        </div>

        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Documents Processed</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F1F5F9] text-[#111827]">
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {extractedDocsCount}
            <span className="text-sm font-normal text-[#94A3B8]"> / {documents.length}</span>
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Source-linked extraction records</p>
        </div>

        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Validation Performance</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-[#0F766E]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {analytics?.validationPassRate !== null && analytics?.validationPassRate !== undefined
              ? `${analytics.validationPassRate}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Deterministic pass rate across checks</p>
        </div>
      </div>

      {/* Visual Performance & Industry Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="surface-card rounded-2xl p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Case Volume by Industry
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Total operational cases and flagged discrepancies per workspace
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-[#0F766E] hover:text-[#115E59] whitespace-nowrap"
            >
              Full analytics →
            </button>
          </div>
          <div className="mt-5">
            <HorizontalBarList items={industryChartItems} />
          </div>
        </div>

        <div className="surface-card flex flex-col justify-between rounded-2xl p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Validation & Workflow Status
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Real-time distribution across deterministic verification stages
              </p>
            </div>
            {analytics?.validationPassRate !== null && analytics?.validationPassRate !== undefined && (
              <MetricRing percentage={passRate} size={68} strokeWidth={6} label="Pass" />
            )}
          </div>
          <div className="mt-6">
            <StackedProportionBar segments={statusSegments} />
          </div>
        </div>
      </div>

      {/* Industry Workspaces Overview */}
      <section>
        <div className="mb-3.5 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Industry Workspaces
            </h2>
            <p className="text-xs text-[#64748B]">
              Dedicated operational queues and deterministic rule packs per vertical
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('workspaces')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
          >
            <span>Compare all workspaces</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {INDUSTRY_LIST.map((ind) => {
            const indCases = cases.filter((c) => c.industry === ind.id);
            const flagged = indCases.filter((c) => c.status === 'exception_flagged').length;
            const enabled = organization.enabledIndustries.includes(ind.id);
            const theme = INDUSTRY_THEME[ind.id];
            const Icon = theme.icon;

            return (
              <div
                key={ind.id}
                onClick={() => onNavigate(ind.id)}
                className="surface-card-interactive flex cursor-pointer flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border ${theme.softBg} ${theme.softBorder} ${theme.iconText}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-[11px] text-[#64748B]">
                      {ind.code} · {enabled ? 'Active' : 'Off'}
                    </span>
                  </div>
                  <h3 className="mt-3.5 font-display text-sm font-semibold text-[#111827]">
                    {ind.name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B]">{ind.headline}</p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <div className="text-xs text-[#64748B] tabular-nums">
                    <span className="font-semibold text-[#111827]">{indCases.length}</span> cases
                    {flagged > 0 && (
                      <span className="ml-2 font-medium text-rose-700">· {flagged} flagged</span>
                    )}
                  </div>
                  <span className={`text-xs font-medium ${theme.iconText}`}>Open →</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Queue + Approvals / Tasks / Activity */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Recent Operational Cases
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks_cases')}
              className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
            >
              View all cases →
            </button>
          </div>

          {cases.length === 0 ? (
            <EmptyState
              title="No customer cases opened yet"
              description="Your organization workspace is cleanly isolated and contains no sample records. Open your first case or upload source documents to begin."
              actionLabel="Open First Case"
              onAction={() => onOpenNewCase(organization.primaryIndustry)}
              secondaryActionLabel="Explore Knowledge & Evaluation"
              onSecondaryAction={() => onNavigate('knowledge')}
            />
          ) : (
            <div className="surface-card overflow-x-auto rounded-2xl">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/80 bg-[#F8FAFC] text-xs text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Case & Counterparty</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cases.slice(0, 8).map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => onSelectCase(c.id)}
                      className="cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-[#111827] whitespace-nowrap">
                        {c.referenceCode}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#111827]">{c.title}</p>
                        <p className="text-xs text-[#64748B]">
                          {INDUSTRY_DEFINITIONS[c.industry].shortName} · {c.counterpartyName}
                          {c.isSyntheticEvaluation ? ' · Synthetic Eval' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <CaseStatusTag status={c.status} />
                      </td>
                      <td className="px-4 py-3">
                        <PriorityLabel priority={c.priority} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="space-y-6 xl:col-span-5">
          {/* Human Review Queue */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Human Review Queue
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
              >
                Open queue →
              </button>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="surface-card rounded-2xl p-5 text-xs leading-relaxed text-[#64748B]">
                No regulated decisions awaiting review right now. Escalations from Case Detail or
                AI Expert Workspace appear here.
              </div>
            ) : (
              <div className="surface-card divide-y divide-slate-100 rounded-2xl">
                {pendingApprovals.slice(0, 4).map((apr) => (
                  <div
                    key={apr.id}
                    onClick={() => onNavigate('approvals')}
                    className="cursor-pointer p-4 transition-colors hover:bg-[#F8FAFC] first:rounded-t-2xl last:rounded-b-2xl"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[#64748B]">
                        {apr.caseReferenceCode} · {INDUSTRY_DEFINITIONS[apr.industry].shortName}
                      </span>
                      <ApprovalStatusTag status={apr.status} />
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-[#111827]">{apr.actionType}</p>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Requested by {apr.requestedByName}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Priority Tasks */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Priority Tasks ({openTasks.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('tasks_cases')}
                className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
              >
                Manage tasks →
              </button>
            </div>
            {openTasks.length === 0 ? (
              <div className="surface-card rounded-2xl p-5 text-xs text-[#64748B]">
                No open operational tasks assigned.
              </div>
            ) : (
              <div className="surface-card divide-y divide-slate-100 rounded-2xl">
                {openTasks.slice(0, 4).map((t) => (
                  <div
                    key={t.id}
                    onClick={() => onNavigate('tasks_cases')}
                    className="flex cursor-pointer items-center justify-between gap-3 p-4 transition-colors hover:bg-[#F8FAFC] first:rounded-t-2xl last:rounded-b-2xl"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#111827]">{t.title}</p>
                      <p className="text-xs text-[#64748B]">
                        {t.assignedUserName || 'Unassigned'}
                        {t.dueDate ? ` · Due ${t.dueDate}` : ''}
                      </p>
                    </div>
                    <PriorityLabel priority={t.priority} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Activity */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#111827]">
                Recent Activity
              </h2>
              <Activity className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
            </div>
            {recentActivity.length === 0 ? (
              <div className="surface-card rounded-2xl p-5 text-xs text-[#64748B]">
                Activity will appear here as cases and documents are processed.
              </div>
            ) : (
              <div className="surface-card divide-y divide-slate-100 rounded-2xl">
                {recentActivity.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className="flex w-full items-center justify-between gap-3 p-3.5 text-left transition-colors hover:bg-[#F8FAFC] first:rounded-t-2xl last:rounded-b-2xl"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#111827]">{item.title}</p>
                      <p className="truncate text-[11px] capitalize text-[#64748B]">{item.detail}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
                      {new Date(item.timestamp).toLocaleDateString()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
