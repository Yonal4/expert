import React from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { INDUSTRY_LIST } from '../../shared/industries';
import type { CaseRecord, DocumentRecord, IndustryId, Organization } from '../../shared/types';
import type { NavRoute } from '../components/layout/AppShell';
import { INDUSTRY_THEME } from '../components/ui/DataCharts';

export function WorkspaceSelectionScreen({
  organization,
  cases,
  documents,
  onEnterWorkspace,
  onOpenNewCase,
}: {
  organization: Organization;
  cases: CaseRecord[];
  documents: DocumentRecord[];
  onEnterWorkspace: (route: NavRoute) => void;
  onOpenNewCase: (industry: IndustryId) => void;
}) {
  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200/75 pb-6">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
          Multi-Industry Architecture
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
          EXPERTOS Industry Workspaces
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[#64748B]">
          One shared intelligence engine powers four separate vertical workspaces—each with dedicated
          document classifications, deterministic rules, approved knowledge packs, and strict
          human-control boundaries.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {INDUSTRY_LIST.map((ind) => {
          const isEnabled = organization.enabledIndustries.includes(ind.id);
          const indCases = cases.filter((c) => c.industry === ind.id);
          const indDocs = documents.filter((d) => d.industry === ind.id);
          const theme = INDUSTRY_THEME[ind.id];
          const Icon = theme.icon;

          return (
            <div
              key={ind.id}
              className="surface-card-interactive relative flex flex-col justify-between overflow-hidden rounded-2xl p-6"
            >
              <div
                aria-hidden="true"
                className="absolute left-0 top-0 h-[2.5px] w-full opacity-75"
                style={{ backgroundColor: theme.accentHex }}
              />
              <div>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${theme.softBg} ${theme.softBorder} ${theme.iconText}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2 text-xs text-[#64748B]">
                        <span className={`font-mono font-semibold ${theme.iconText}`}>
                          {ind.code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Rule Pack {ind.deterministicRulePackVersion}</span>
                      </div>
                      <h2 className="font-display text-lg font-bold text-[#111827]">{ind.name}</h2>
                    </div>
                  </div>

                  <span
                    className={`text-xs font-medium ${
                      isEnabled ? 'text-[#059669]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {isEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>

                <p className="mt-4 text-sm font-medium text-[#111827]">{ind.headline}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">{ind.summary}</p>

                <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-xs sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-[#111827]">Core Workflows</p>
                    <ul className="mt-1.5 space-y-1 text-[#64748B]">
                      {ind.workflows.map((wf) => (
                        <li key={wf}>· {wf}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-[#111827]">Target Operations Teams</p>
                    <p className="mt-1.5 text-[#64748B]">{ind.buyerProfiles.join(', ')}</p>
                    <p className="mt-3 font-semibold text-[#111827]">Workspace Volume</p>
                    <p className="mt-1 font-mono text-[#111827] tabular-nums">
                      {indCases.length} cases · {indDocs.length} documents
                    </p>
                  </div>
                </div>

                <div className="surface-soft mt-5 rounded-xl p-3.5 text-xs text-[#475569]">
                  <div className="flex items-center gap-1.5 font-semibold text-[#111827]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
                    <span>Human Accountability Boundary</span>
                  </div>
                  <p className="mt-1 leading-relaxed">{ind.humanControlBoundary}</p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => onOpenNewCase(ind.id)}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
                >
                  Open {ind.shortName} Case
                </button>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace(ind.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
                >
                  <span>Enter {ind.name}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
