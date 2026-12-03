import React from 'react';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import type { AnalyticsSummary, EvaluationCase } from '../../shared/types';
import { HorizontalBarList, INDUSTRY_THEME, MetricRing } from '../components/ui/DataCharts';
import { EmptyState, LoadingBlock } from '../components/ui/Primitives';

export function AnalyticsView({
  analytics,
  evaluations,
  loading,
}: {
  analytics: AnalyticsSummary | null;
  evaluations: EvaluationCase[];
  loading: boolean;
}) {
  if (loading) return <LoadingBlock rows={6} />;

  if (!analytics) {
    return (
      <EmptyState
        title="Analytics unavailable"
        description="Operational metrics will calculate automatically once organization data is loaded."
      />
    );
  }

  const industryBars = analytics.byIndustry.map((row) => ({
    id: row.industry,
    label: INDUSTRY_DEFINITIONS[row.industry].name,
    value: row.caseCount,
    secondaryValue: row.flaggedValidations,
    secondaryLabel: 'flagged',
    colorHex: INDUSTRY_THEME[row.industry].accentHex,
  }));

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200/75 pb-6">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
          Performance &amp; Auditability
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
          Reports, Evaluations &amp; Audit Analytics
        </h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Live operational throughput, deterministic check pass rates, human override rates, and
          auditable event logs computed from real organization records.
        </p>
      </div>

      {/* Operating Metrics Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card flex items-center justify-between gap-4 rounded-2xl p-5">
          <div>
            <p className="text-xs font-medium text-[#64748B]">Deterministic Pass Rate</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
              {analytics.validationPassRate !== null ? `${analytics.validationPassRate}%` : '—'}
            </p>
            <p className="mt-1 text-xs text-[#64748B]">Rules evaluated in server code</p>
          </div>
          {analytics.validationPassRate !== null && (
            <MetricRing percentage={analytics.validationPassRate} size={62} strokeWidth={6} />
          )}
        </div>

        <div className="surface-card rounded-2xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Human Escalation Rate</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {analytics.escalationRate !== null ? `${analytics.escalationRate}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Cases escalated for approval</p>
        </div>

        <div className="surface-card rounded-2xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Reviewer Override Rate</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {analytics.overrideRate !== null ? `${analytics.overrideRate}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Approvals edited or rejected</p>
        </div>

        <div className="surface-card rounded-2xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Regression Eval Cases</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {analytics.evaluationCaseCount}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Derived from verified corrections</p>
        </div>
      </div>

      {/* Industry Visual Breakdown + Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="surface-card rounded-2xl p-6 lg:col-span-5">
          <h2 className="font-display text-sm font-semibold text-[#111827]">
            Distribution Across Industry Workspaces
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Case throughput and validation flags per domain
          </p>
          <div className="mt-5">
            <HorizontalBarList items={industryBars} />
          </div>
        </section>

        <section className="space-y-3 lg:col-span-7">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Workspace Volume &amp; Exception Breakdown
          </h2>
          <div className="surface-card overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Industry Workspace</th>
                  <th className="px-4 py-3 text-right">Cases</th>
                  <th className="px-4 py-3 text-right">Pending Approvals</th>
                  <th className="px-4 py-3 text-right">Flagged Discrepancies</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.byIndustry.map((row) => (
                  <tr key={row.industry} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 font-medium text-[#111827]">
                      {INDUSTRY_DEFINITIONS[row.industry].name}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-[#475569] tabular-nums">
                      {row.caseCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums">
                      {row.pendingApprovals}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-rose-700 tabular-nums">
                      {row.flaggedValidations}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Evaluation Cases & Audit Trail */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="space-y-3 xl:col-span-5">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Evaluation Test Set ({evaluations.length})
          </h2>
          {evaluations.length === 0 ? (
            <div className="surface-card rounded-2xl p-6 text-xs text-[#64748B]">
              No regression cases recorded yet. Reviewer corrections in the Human Approval Queue
              populate this evaluation suite automatically.
            </div>
          ) : (
            <div className="surface-card divide-y divide-slate-100 rounded-2xl">
              {evaluations.map((ev) => (
                <div key={ev.id} className="space-y-1 p-4 text-xs">
                  <p className="font-semibold text-[#111827]">{ev.scenarioTitle}</p>
                  <p className="text-[#475569]">Correction: {ev.humanCorrection}</p>
                  <p className="text-[#64748B]">Reason: {ev.reviewerReason}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 xl:col-span-7">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Organization Audit Log ({analytics.recentAuditEvents.length})
          </h2>
          {analytics.recentAuditEvents.length === 0 ? (
            <div className="surface-card rounded-2xl p-6 text-xs text-[#64748B]">
              No audit events recorded yet.
            </div>
          ) : (
            <div className="surface-card max-h-[440px] overflow-x-auto overflow-y-auto rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">Actor</th>
                    <th className="px-4 py-2.5">Event</th>
                    <th className="px-4 py-2.5">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.recentAuditEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#64748B] whitespace-nowrap tabular-nums">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-[#111827] whitespace-nowrap">
                        {ev.actorName} ({ev.actorRole})
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                        {ev.eventType}
                      </td>
                      <td className="px-4 py-2.5 text-[#475569]">{ev.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
