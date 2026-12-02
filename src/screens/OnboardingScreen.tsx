import React, { useState } from 'react';
import { Building2, Check, KeyRound } from 'lucide-react';
import { INDUSTRY_LIST } from '../../shared/industries';
import type { BillingPlanId, IndustryId, Organization, OrgRole } from '../../shared/types';
import { INDUSTRY_THEME } from '../components/ui/DataCharts';
import { BrandLogo, ErrorBanner } from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

export function OnboardingScreen({
  userEmail,
  userName,
  onCompleted,
  onSignOut,
  canCancel,
  onCancel,
}: {
  userEmail: string;
  userName: string;
  onCompleted: (
    org: Organization,
    role: OrgRole,
    allOrgs: Array<{ organization: Organization; role: OrgRole }>
  ) => void;
  onSignOut: () => void;
  canCancel?: boolean;
  onCancel?: () => void;
}) {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [name, setName] = useState('');
  const [legalCountry, setLegalCountry] = useState('United States');
  const [primaryIndustry, setPrimaryIndustry] = useState<IndustryId>('trade');
  const [enabledIndustries, setEnabledIndustries] = useState<IndustryId[]>([
    'trade',
    'claims',
    'medical',
    'finance',
  ]);
  const [plan, setPlan] = useState<BillingPlanId>('pilot');
  const [inviteToken, setInviteToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleIndustry(id: IndustryId) {
    setEnabledIndustries((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        const next = prev.filter((i) => i !== id);
        if (primaryIndustry === id) {
          setPrimaryIndustry(next[0]);
        }
        return next;
      }
      return [...prev, id];
    });
  }

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiClient.createOrganization({
        name,
        legalCountry,
        primaryIndustry,
        enabledIndustries,
        plan,
      });
      onCompleted(res.organization, res.role, res.organizations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create organization.');
    } finally {
      setLoading(false);
    }
  }

  async function handleJoinOrg(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiClient.acceptInvitation(inviteToken);
      onCompleted(res.organization, res.role, res.organizations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#111827]">
      <header className="glass-surface sticky top-0 z-20 border-b border-slate-200/80 px-6 py-3.5">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-8">
          <BrandLogo />
          <div className="flex items-center gap-3 text-xs text-[#64748B]">
            <span className="hidden sm:inline max-w-xs truncate">
              {userName} · {userEmail}
            </span>
            {canCancel && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
              >
                Back to Workspace
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
            Organization Onboarding
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold text-[#111827]">
            Set up your isolated enterprise workspace
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Each organization receives separate case queues, document storage, approved knowledge
            bases, and audit logs.
          </p>
        </div>

        <div className="mb-6 flex max-w-md items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('create');
              setError(null);
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-all whitespace-nowrap ${
              tab === 'create'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Create Organization</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('join');
              setError(null);
            }}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-all whitespace-nowrap ${
              tab === 'join'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Join with Invite Token</span>
          </button>
        </div>

        {error && (
          <div className="mb-6">
            <ErrorBanner message={error} onDismiss={() => setError(null)} />
          </div>
        )}

        {tab === 'create' ? (
          <form onSubmit={handleCreateOrg} className="surface-card space-y-6 rounded-2xl p-8">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="org-name" className="block text-xs font-medium text-[#111827]">
                  Organization Legal / Team Name
                </label>
                <input
                  id="org-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Meridian Freight & Customs Group"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="org-country" className="block text-xs font-medium text-[#111827]">
                  Primary Operating Jurisdiction
                </label>
                <input
                  id="org-country"
                  type="text"
                  required
                  value={legalCountry}
                  onChange={(e) => setLegalCountry(e.target.value)}
                  placeholder="United States"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#111827]">
                Enabled Industry Workspaces
              </span>
              <p className="mt-0.5 text-xs text-[#64748B]">
                All four EXPERTOS domains share one intelligence engine with separate rules and
                human controls.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {INDUSTRY_LIST.map((ind) => {
                  const selected = enabledIndustries.includes(ind.id);
                  const isPrimary = primaryIndustry === ind.id;
                  const theme = INDUSTRY_THEME[ind.id];
                  const Icon = theme.icon;
                  return (
                    <div
                      key={ind.id}
                      className={`rounded-xl border p-4 transition-all ${
                        selected
                          ? 'border-[#0F766E]/60 bg-teal-50/35'
                          : 'border-slate-200/80 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleIndustry(ind.id)}
                          className="flex items-center gap-2.5 text-left"
                        >
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                              selected
                                ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                          </span>
                          <Icon className={`h-4 w-4 ${theme.iconText}`} />
                          <span className="text-sm font-semibold text-[#111827]">{ind.name}</span>
                        </button>
                        {selected && (
                          <button
                            type="button"
                            onClick={() => setPrimaryIndustry(ind.id)}
                            className={`text-xs font-medium ${
                              isPrimary
                                ? 'text-[#0F766E] underline underline-offset-2'
                                : 'text-[#64748B] hover:text-[#111827]'
                            }`}
                          >
                            {isPrimary ? 'Primary' : 'Set primary'}
                          </button>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-[#64748B]">{ind.headline}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#111827]">Workspace Plan Tier</span>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  {
                    id: 'pilot' as const,
                    label: 'Pilot',
                    desc: 'Single-team validation · Up to 10 seats',
                  },
                  {
                    id: 'team' as const,
                    label: 'Team',
                    desc: 'Multi-workflow ops · Up to 50 seats',
                  },
                  {
                    id: 'enterprise' as const,
                    label: 'Enterprise',
                    desc: 'Custom retention & SSO readiness',
                  },
                ].map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setPlan(tier.id)}
                    className={`rounded-xl border p-3.5 text-left transition-all ${
                      plan === tier.id
                        ? 'border-[#0F766E]/60 bg-teal-50/35'
                        : 'border-slate-200/80 hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <p className="text-sm font-semibold text-[#111827]">{tier.label}</p>
                    <p className="mt-1 text-xs text-[#64748B]">{tier.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#64748B]">
                You will be provisioned as Organization Administrator.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white shadow-2xs transition-colors hover:bg-[#115E59] disabled:opacity-60 whitespace-nowrap"
              >
                {loading ? 'Provisioning...' : 'Launch Organization Workspace'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleJoinOrg} className="surface-card space-y-5 rounded-2xl p-8">
            <div>
              <label htmlFor="invite-token" className="block text-xs font-medium text-[#111827]">
                Team Invitation Token
              </label>
              <input
                id="invite-token"
                type="text"
                required
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="EXP-A1B2C3D4E5F6"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
              />
              <p className="mt-1.5 text-xs text-[#64748B]">
                Ask your organization administrator to generate an invite token in Settings → Team
                Management.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white shadow-2xs transition-colors hover:bg-[#115E59] disabled:opacity-60"
            >
              {loading ? 'Joining...' : 'Join Organization'}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
