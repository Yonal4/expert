import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock3,
  FileText,
  FolderKanban,
  Mail,
  Plug,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { INDUSTRY_DEFINITIONS, INDUSTRY_LIST } from '../../shared/industries';
import type {
  AnalyticsSummary,
  CaseRecord,
  DocumentRecord,
  HumanApprovalItem,
  IndustryId,
  IntegrationOverviewSummary,
  Organization,
  OrgRole,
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
import { apiClient } from '../services/apiClient';

function formatScheduleTime(iso: string, tz: string): string {
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'All day';
    return new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function OverviewDashboard({
  organization,
  activeRole,
  cases,
  documents,
  tasks,
  approvals,
  analytics,
  loading,
  onOpenNewCase,
  onSelectCase,
  onNavigate,
  onChanged,
}: {
  organization: Organization;
  activeRole: OrgRole;
  cases: CaseRecord[];
  documents: DocumentRecord[];
  tasks: TaskRecord[];
  approvals: HumanApprovalItem[];
  analytics: AnalyticsSummary | null;
  loading: boolean;
  onOpenNewCase: (industry?: IndustryId) => void;
  onSelectCase: (caseId: string) => void;
  onNavigate: (route: NavRoute) => void;
  onChanged?: () => void;
}) {
  const browserTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const [opsSummary, setOpsSummary] = useState<IntegrationOverviewSummary | null>(null);
  const [opsBusy, setOpsBusy] = useState('');
  const [opsFeedback, setOpsFeedback] = useState('');

  const loadOpsSummary = useCallback(async () => {
    try {
      const data = await apiClient.getIntegrationOverviewSummary(browserTz);
      setOpsSummary(data);
    } catch {
      setOpsSummary(null);
    }
  }, [browserTz, organization.id, cases.length, tasks.length, approvals.length]);

  useEffect(() => {
    void loadOpsSummary();
  }, [loadOpsSummary]);

  const canApproveWorkflows = ['admin', 'supervisor', 'specialist'].includes(activeRole);

  async function handleWorkflowDecision(runId: string, decision: 'approve' | 'dismiss') {
    setOpsBusy(runId);
    setOpsFeedback('');
    try {
      await apiClient.decideWorkflowRun(runId, decision);
      setOpsFeedback(
        decision === 'approve'
          ? 'Automation draft approved. Open Email Operations to confirm final external send.'
          : 'Automation proposal dismissed.'
      );
      await loadOpsSummary();
      onChanged?.();
    } catch (e) {
      setOpsFeedback(e instanceof Error ? e.message : 'Unable to decide workflow item.');
    } finally {
      setOpsBusy('');
    }
  }

  async function handleCreateDeadlineReminder(item: IntegrationOverviewSummary['upcomingDeadlines'][number]) {
    setOpsBusy(item.id);
    setOpsFeedback('');
    try {
      await apiClient.runWorkflow({
        triggerType: 'upcoming_deadline',
        caseId: item.caseId ?? undefined,
        externalEventId: item.externalEventId ?? undefined,
        eventSummary: item.title,
        eventStartIso: item.dueDate,
        timeZone: opsSummary?.timeZone || browserTz,
      });
      setOpsFeedback(`Created EXPERTOS reminder task for "${item.title}".`);
      await loadOpsSummary();
      onChanged?.();
    } catch (e) {
      setOpsFeedback(e instanceof Error ? e.message : 'Unable to create deadline reminder.');
    } finally {
      setOpsBusy('');
    }
  }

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

  const taskSegments = useMemo(
    () => [
      {
        label: 'Completed',
        value: tasks.filter((t) => t.status === 'completed').length,
        colorHex: '#059669',
      },
      {
        label: 'In Progress',
        value: tasks.filter((t) => t.status === 'in_progress').length,
        colorHex: '#0F766E',
      },
      {
        label: 'To Do',
        value: tasks.filter((t) => t.status === 'todo').length,
        colorHex: '#94A3B8',
      },
      {
        label: 'Blocked',
        value: tasks.filter((t) => t.status === 'blocked').length,
        colorHex: '#E11D48',
      },
    ],
    [tasks]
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
      {/* Header Section */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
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

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Upload Document</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ai_expert')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#059669]" />
            <span>AI Expert</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNewCase(organization.primaryIndustry)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Case</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Active Cases</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F8FAFC] text-[#111827]">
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
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50/80 text-amber-700">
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
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F8FAFC] text-[#111827]">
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
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50/80 text-[#059669]">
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

      {/* Integration Operations: Today's Schedule, Deadlines & Approval Queues */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Connected Operations &amp; Daily Command
            </h2>
            <p className="text-xs text-[#64748B]">
              Live schedule ({opsSummary?.timeZone || browserTz}), deadlines, human-gated emails, and
              AI workflow proposals
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('email_operations')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
            >
              <Mail className="h-3.5 w-3.5 text-[#059669]" />
              <span>Email Operations</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
            >
              <Calendar className="h-3.5 w-3.5 text-[#059669]" />
              <span>Smart Calendar</span>
            </button>
          </div>
        </div>

        {opsFeedback && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-2.5 text-xs font-medium text-emerald-900">
            {opsFeedback}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 1. Today's Schedule */}
          <div className="surface-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                  <Calendar className="h-4 w-4 text-[#059669]" />
                  <span>Today’s Schedule ({opsSummary?.todaySchedule.length ?? 0})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className="text-xs font-medium text-[#059669] hover:text-[#047857]"
                >
                  Open Calendar →
                </button>
              </div>

              {opsSummary?.calendarError && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                  {opsSummary.calendarError}
                </p>
              )}

              {opsSummary && opsSummary.todaySchedule.length > 0 ? (
                <div className="mt-3 divide-y divide-slate-100">
                  {opsSummary.todaySchedule.slice(0, 5).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        item.caseId ? onSelectCase(item.caseId) : onNavigate('calendar')
                      }
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#111827]">{item.title}</p>
                        <p className="truncate text-[11px] text-[#64748B]">{item.subtitle}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#475569] tabular-nums">
                        {formatScheduleTime(item.startIso, opsSummary.timeZone)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#64748B]">
                  {opsSummary?.calendarConnected
                    ? 'No meetings or deadlines scheduled for today.'
                    : 'Connect Google Calendar to see live meetings alongside today’s tasks and case due dates.'}
                </p>
              )}
            </div>
          </div>

          {/* 2. Upcoming Deadlines */}
          <div className="surface-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                  <Clock3 className="h-4 w-4 text-[#059669]" />
                  <span>Upcoming Deadlines ({opsSummary?.upcomingDeadlines.length ?? 0})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('tasks_cases')}
                  className="text-xs font-medium text-[#059669] hover:text-[#047857]"
                >
                  Tasks &amp; Cases →
                </button>
              </div>

              {opsSummary && opsSummary.upcomingDeadlines.length > 0 ? (
                <div className="mt-3 divide-y divide-slate-100">
                  {opsSummary.upcomingDeadlines.slice(0, 5).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          item.caseId ? onSelectCase(item.caseId) : onNavigate('tasks_cases')
                        }
                        className="min-w-0 flex-1 text-left hover:text-[#047857]"
                      >
                        <p className="truncate font-semibold text-[#111827]">{item.title}</p>
                        <p className="truncate text-[11px] text-[#64748B]">{item.subtitle}</p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            item.status === 'overdue'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : item.status === 'due_today'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-slate-200 bg-[#F8FAFC] text-[#475569]'
                          }`}
                        >
                          {item.status === 'overdue'
                            ? `Overdue · ${item.dueDate}`
                            : item.status === 'due_today'
                              ? 'Due today'
                              : item.dueDate}
                        </span>
                        {item.source !== 'task' && (
                          <button
                            type="button"
                            disabled={opsBusy === item.id}
                            onClick={() => void handleCreateDeadlineReminder(item)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-[#111827] hover:bg-[#F8FAFC]"
                            title="Create an EXPERTOS reminder task"
                          >
                            {opsBusy === item.id ? '…' : 'Remind'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#64748B]">
                  No overdue or upcoming deadlines recorded across cases, tasks, or calendar.
                </p>
              )}
            </div>
          </div>

          {/* 3. Emails Awaiting Approval */}
          <div className="surface-card rounded-2xl p-5 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                <Mail className="h-4 w-4 text-[#059669]" />
                <span>
                  Emails Awaiting Approval ({opsSummary?.emailsAwaitingApproval.length ?? 0})
                </span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('email_operations')}
                className="text-xs font-medium text-[#059669] hover:text-[#047857]"
              >
                Review →
              </button>
            </div>
            {opsSummary && opsSummary.emailsAwaitingApproval.length > 0 ? (
              <div className="mt-3 divide-y divide-slate-100">
                {opsSummary.emailsAwaitingApproval.slice(0, 4).map((draft) => (
                  <button
                    key={draft.id}
                    type="button"
                    onClick={() => onNavigate('email_operations')}
                    className="block w-full py-2.5 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-[#64748B]">
                        {draft.caseReferenceCode || draft.category.replace('_', ' ')}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          draft.status === 'approved'
                            ? 'bg-teal-50 text-teal-800'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {draft.status === 'approved' ? 'Confirm Send' : 'Needs Approval'}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-semibold text-[#111827]">{draft.subject}</p>
                    <p className="truncate text-[11px] text-[#64748B]">
                      To: {draft.recipientEmail || 'Recipient missing'}
                    </p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#64748B]">
                No outbound email drafts awaiting review. Prepare drafts in Email Operations.
              </p>
            )}
          </div>

          {/* 4. Pending Automation Approvals */}
          <div className="surface-card rounded-2xl p-5 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                <Sparkles className="h-4 w-4 text-[#059669]" />
                <span>
                  Pending Automation Approvals (
                  {opsSummary?.pendingAutomationApprovals.length ?? 0})
                </span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('email_operations')}
                className="text-xs font-medium text-[#059669] hover:text-[#047857]"
              >
                Open →
              </button>
            </div>
            {opsSummary && opsSummary.pendingAutomationApprovals.length > 0 ? (
              <div className="mt-3 divide-y divide-slate-100">
                {opsSummary.pendingAutomationApprovals.slice(0, 4).map((run) => (
                  <div key={run.id} className="space-y-2 py-2.5 text-xs">
                    <div
                      onClick={() =>
                        run.caseId ? onSelectCase(run.caseId) : onNavigate('email_operations')
                      }
                      className="cursor-pointer"
                    >
                      <p className="font-semibold text-[#111827]">{run.title}</p>
                      <p className="line-clamp-2 text-[11px] text-[#64748B]">{run.summary}</p>
                    </div>
                    {canApproveWorkflows && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={opsBusy === run.id}
                          onClick={() => void handleWorkflowDecision(run.id, 'approve')}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#059669] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#047857] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Approve Draft</span>
                        </button>
                        <button
                          type="button"
                          disabled={opsBusy === run.id}
                          onClick={() => void handleWorkflowDecision(run.id, 'dismiss')}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#64748B] hover:bg-[#F8FAFC]"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#64748B]">
                No pending AI workflow proposals. Case updates and missing-document triggers appear
                here for human review.
              </p>
            )}
          </div>

          {/* 5. Recent Integration Activity */}
          <div className="surface-card rounded-2xl p-5 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                <Activity className="h-4 w-4 text-[#059669]" />
                <span>Recent Integration Activity</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('integrations')}
                className="text-xs font-medium text-[#059669] hover:text-[#047857]"
              >
                Integrations →
              </button>
            </div>
            {opsSummary && opsSummary.recentIntegrationActivity.length > 0 ? (
              <div className="mt-3 divide-y divide-slate-100">
                {opsSummary.recentIntegrationActivity.slice(0, 5).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate('integrations')}
                    className="block w-full py-2 text-left text-xs transition-colors hover:bg-[#F8FAFC]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold capitalize text-[#111827]">
                        {item.providerId.replaceAll('-', ' ')} · {item.action.replaceAll('_', ' ')}
                      </span>
                      <span className="font-mono text-[10px] text-[#94A3B8] tabular-nums">
                        {new Date(item.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-[#64748B]">{item.summary}</p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#64748B]">
                Connect Gmail, Google Calendar, Drive, or Shopify to record integration events.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Operational Charts */}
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
              className="text-xs font-medium text-[#059669] hover:text-[#047857] whitespace-nowrap"
            >
              Full analytics →
            </button>
          </div>
          <div className="mt-5">
            <HorizontalBarList
              items={industryChartItems}
              onItemClick={(id) => onNavigate(id as NavRoute)}
            />
          </div>
        </div>

        <div className="surface-card flex flex-col justify-between gap-5 rounded-2xl p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Validation & Workflow Status
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Live distribution across verification stages and operational tasks
              </p>
            </div>
            {analytics?.validationPassRate !== null && analytics?.validationPassRate !== undefined && (
              <MetricRing percentage={passRate} size={64} strokeWidth={6} label="Pass" />
            )}
          </div>
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-[#64748B]">Case Stages</p>
              <StackedProportionBar segments={statusSegments} />
            </div>
            <div className="border-t border-slate-100 pt-3">
              <p className="mb-1.5 text-[11px] font-medium text-[#64748B]">
                Task Completion ({tasks.length})
              </p>
              <StackedProportionBar segments={taskSegments} />
            </div>
          </div>
        </div>
      </div>

      {/* Industry Workspaces */}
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
            className="inline-flex items-center gap-1 text-xs font-medium text-[#059669] hover:text-[#047857]"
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

      {/* Integrations Center Shortcut */}
      <section className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200/80 bg-emerald-50/70 text-[#059669]">
            <Plug className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-sm font-semibold text-[#111827]">
              Integrations Center
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Connect Google (Gmail, Drive, Calendar), Shopify, Slack, Microsoft Outlook, Dropbox,
              QuickBooks, and Xero for <span className="font-medium text-[#111827]">{organization.name}</span>.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('integrations')}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] transition-colors hover:border-emerald-300 hover:bg-emerald-50/40 whitespace-nowrap"
        >
          <span>Manage Integrations</span>
          <ArrowRight className="h-3.5 w-3.5 text-[#059669]" />
        </button>
      </section>

      {/* Main Queue + Side Rail */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Recent Operational Cases
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks_cases')}
              className="text-xs font-medium text-[#059669] hover:text-[#047857]"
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
                <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Reference</th>
                    <th className="px-4 py-2.5 font-medium">Case & Counterparty</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Priority</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cases.slice(0, 8).map((c) => (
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
                          {INDUSTRY_DEFINITIONS[c.industry].shortName} · {c.counterpartyName}
                          {c.isSyntheticEvaluation ? ' · Synthetic Eval' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <CaseStatusTag status={c.status} />
                      </td>
                      <td className="px-4 py-2.5">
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
                className="text-xs font-medium text-[#059669] hover:text-[#047857]"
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
                className="text-xs font-medium text-[#059669] hover:text-[#047857]"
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
                    <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums shrink-0">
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
