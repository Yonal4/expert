import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, KeyRound, Plug, ShieldCheck } from 'lucide-react';
import { INDUSTRY_LIST } from '../../shared/industries';
import type {
  AnalyticsSummary,
  BillingPlanId,
  IndustryId,
  IntegrationStatusItem,
  Organization,
  OrgRole,
  TeamInvitation,
  TeamMemberView,
} from '../../shared/types';
import type { SettingsTab } from '../components/layout/AppShell';
import { ErrorBanner, SemanticStatusBadge } from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

export function SettingsView({
  initialTab,
  organization,
  activeRole,
  analytics,
  onOrganizationUpdated,
  onOpenIntegrations,
}: {
  initialTab: SettingsTab;
  organization: Organization;
  activeRole: OrgRole;
  analytics: AnalyticsSummary | null;
  onOrganizationUpdated: (
    org: Organization,
    allOrgs: Array<{ organization: Organization; role: OrgRole }>
  ) => void;
  onOpenIntegrations?: () => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [members, setMembers] = useState<TeamMemberView[]>([]);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatusItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('operator');
  const [inviting, setInviting] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const [orgName, setOrgName] = useState(organization.name);
  const [legalCountry, setLegalCountry] = useState(organization.legalCountry);
  const [enabledIndustries, setEnabledIndustries] = useState<IndustryId[]>(
    organization.enabledIndustries
  );
  const [retentionDays, setRetentionDays] = useState(organization.retentionDays);
  const [plan, setPlan] = useState<BillingPlanId>(organization.plan);
  const [savingOrg, setSavingOrg] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setOrgName(organization.name);
    setLegalCountry(organization.legalCountry);
    setEnabledIndustries(organization.enabledIndustries);
    setRetentionDays(organization.retentionDays);
    setPlan(organization.plan);
  }, [organization]);

  async function loadTeamAndIntegrations() {
    try {
      const [teamRes, intRes] = await Promise.all([
        apiClient.getTeam(),
        apiClient.getIntegrationStatuses(),
      ]);
      setMembers(teamRes.members);
      setInvitations(teamRes.invitations);
      setIntegrations(intRes.integrations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  }

  useEffect(() => {
    void loadTeamAndIntegrations();
  }, [organization.id]);

  const isAdmin = activeRole === 'admin';
  const canInvite = activeRole === 'admin' || activeRole === 'supervisor';

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.inviteMember(inviteEmail, inviteRole);
      setInvitations((prev) => [res.invitation, ...prev]);
      setInviteEmail('');
      setNotice(
        `Invitation token ${res.invitation.token} generated for ${res.invitation.email}. Outbound email delivery requires SMTP credentials; share this token directly with your teammate.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue invitation.');
    } finally {
      setInviting(false);
    }
  }

  async function handleRoleChange(membershipId: string, role: OrgRole) {
    setError(null);
    try {
      await apiClient.updateMemberRole(membershipId, role);
      await loadTeamAndIntegrations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change role.');
    }
  }

  async function handleSaveOrg(e?: React.FormEvent, overridePlan?: BillingPlanId) {
    if (e) e.preventDefault();
    setSavingOrg(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updateOrganization({
        name: orgName,
        legalCountry,
        enabledIndustries,
        retentionDays,
        plan: overridePlan || plan,
      });
      onOrganizationUpdated(res.organization, res.organizations);
      setNotice('Organization settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save organization settings.');
    } finally {
      setSavingOrg(false);
    }
  }

  function toggleIndustry(id: IndustryId) {
    setEnabledIndustries((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  }

  function copyToken(token: string) {
    void navigator.clipboard.writeText(token);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Workspace Governance
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Settings, Team &amp; Infrastructure Readiness
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Manage role-based team access, organization retention policies, billing tier, and
            external credential configuration.
          </p>
        </div>

        {onOpenIntegrations && (
          <button
            type="button"
            onClick={onOpenIntegrations}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] transition-colors hover:border-emerald-300 hover:bg-emerald-50/40 whitespace-nowrap"
          >
            <Plug className="h-3.5 w-3.5 text-[#059669]" />
            <span>Open Integrations Center</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#64748B]" />
          </button>
        )}
      </div>

      {/* Settings Tabs */}
      <div className="flex max-w-2xl flex-wrap items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
        {[
          { id: 'team' as const, label: 'Team Management' },
          { id: 'organization' as const, label: 'Organization Settings' },
          { id: 'billing' as const, label: 'Billing & Plan' },
          { id: 'integrations' as const, label: 'Credentials & Infrastructure' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
              tab === item.id
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {notice && (
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-4 py-3 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      {/* Tab 1: Team Management */}
      {tab === 'team' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-7">
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Organization Members ({members.length})
            </h2>
            <div className="surface-card overflow-x-auto rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Title</th>
                    <th className="px-4 py-3">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.map((m) => (
                    <tr key={m.membershipId}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#111827]">{m.fullName}</p>
                        <p className="text-[#64748B]">{m.email}</p>
                      </td>
                      <td className="px-4 py-3 text-[#64748B]">{m.title}</td>
                      <td className="px-4 py-3">
                        {isAdmin ? (
                          <select
                            aria-label={`Role for ${m.fullName}`}
                            value={m.role}
                            onChange={(e) =>
                              handleRoleChange(m.membershipId, e.target.value as OrgRole)
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs capitalize text-[#111827]"
                          >
                            <option value="admin">Admin</option>
                            <option value="supervisor">Supervisor</option>
                            <option value="specialist">Specialist</option>
                            <option value="operator">Operator</option>
                          </select>
                        ) : (
                          <span className="font-medium capitalize text-[#111827]">{m.role}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="surface-card space-y-1.5 rounded-2xl p-4 text-xs text-[#64748B]">
              <p className="font-semibold text-[#111827]">Role Permissions Matrix</p>
              <p>
                · <strong className="text-[#111827]">Admin</strong>: Org settings, billing, team
                roles, knowledge approval, human review decisions.
              </p>
              <p>
                · <strong className="text-[#111827]">Supervisor / Specialist</strong>:
                Approve/reject regulated decisions, approve SOPs, manage cases.
              </p>
              <p>
                · <strong className="text-[#111827]">Operator</strong>: Intake cases, upload
                documents, run AI guidance, escalate decisions for human approval.
              </p>
            </div>
          </div>

          <div className="space-y-5 xl:col-span-5">
            {canInvite && (
              <form onSubmit={handleInvite} className="surface-card space-y-4 rounded-2xl p-5">
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  Invite Team Member
                </h2>
                <div>
                  <label htmlFor="inv-email" className="block text-xs font-medium text-[#111827]">
                    Work Email
                  </label>
                  <input
                    id="inv-email"
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="colleague@company.com"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="inv-role" className="block text-xs font-medium text-[#111827]">
                    Assigned Role
                  </label>
                  <select
                    id="inv-role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as OrgRole)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
                  >
                    <option value="operator">Operator (Case intake &amp; AI workspace)</option>
                    <option value="specialist">
                      Specialist (Can sign off regulated approvals)
                    </option>
                    <option value="supervisor">
                      Supervisor (Approvals, SOPs &amp; team invites)
                    </option>
                    <option value="admin">Admin (Full org governance)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={inviting}
                  className="w-full rounded-xl bg-[#059669] px-4 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] disabled:opacity-60"
                >
                  {inviting ? 'Generating Invite Token...' : 'Generate Invitation Token'}
                </button>
              </form>
            )}

            <div className="surface-card space-y-3 rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-[#111827]">
                Issued Invitations ({invitations.length})
              </h3>
              {invitations.length === 0 ? (
                <p className="text-xs text-[#64748B]">No invitations issued yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[#111827]">{inv.email}</p>
                        <p className="capitalize text-[#64748B]">
                          {inv.role} · {inv.status} · <span className="font-mono">{inv.token}</span>
                        </p>
                      </div>
                      {inv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => copyToken(inv.token)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F8FAFC]"
                        >
                          {copiedToken === inv.token ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-700" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Organization Settings */}
      {tab === 'organization' && (
        <form
          onSubmit={(e) => handleSaveOrg(e)}
          className="surface-card max-w-2xl space-y-5 rounded-2xl p-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-org-name" className="block text-xs font-medium text-[#111827]">
                Organization Name
              </label>
              <input
                id="set-org-name"
                type="text"
                disabled={!isAdmin}
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827] disabled:bg-[#F8FAFC]"
              />
            </div>
            <div>
              <label
                htmlFor="set-org-country"
                className="block text-xs font-medium text-[#111827]"
              >
                Legal Jurisdiction
              </label>
              <input
                id="set-org-country"
                type="text"
                disabled={!isAdmin}
                value={legalCountry}
                onChange={(e) => setLegalCountry(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827] disabled:bg-[#F8FAFC]"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#111827]">
              Enabled Industry Workspaces
            </span>
            <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {INDUSTRY_LIST.map((ind) => {
                const checked = enabledIndustries.includes(ind.id);
                return (
                  <label
                    key={ind.id}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 px-3 py-2.5 text-xs text-[#111827]"
                  >
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={checked}
                      onChange={() => toggleIndustry(ind.id)}
                      className="rounded border-slate-300 accent-[#059669]"
                    />
                    <span>{ind.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="set-retention" className="block text-xs font-medium text-[#111827]">
              Document &amp; Audit Retention Policy (Days)
            </label>
            <input
              id="set-retention"
              type="number"
              min={30}
              max={3650}
              disabled={!isAdmin}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="mt-1.5 w-40 rounded-xl border border-slate-200 px-3.5 py-2 font-mono text-sm text-[#111827] disabled:bg-[#F8FAFC]"
            />
          </div>

          <div className="surface-soft flex items-start gap-2.5 rounded-xl p-3.5 text-xs text-[#475569]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
            <span>
              <strong className="text-[#111827]">No Cross-Customer Learning Enforced:</strong>{' '}
              Customer documents, prompts, and human decisions remain isolated to{' '}
              <em>{organization.name}</em> and are never used to train or update other tenants.
            </span>
          </div>

          {isAdmin && (
            <div className="flex justify-end border-t border-slate-200/75 pt-4">
              <button
                type="submit"
                disabled={savingOrg}
                className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-[#047857] disabled:opacity-60"
              >
                {savingOrg ? 'Saving...' : 'Save Organization Settings'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Tab 3: Billing & Subscription */}
      {tab === 'billing' && (
        <div className="space-y-6">
          <div className="surface-card rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#64748B]">Current Workspace Plan</p>
                <h2 className="mt-0.5 font-display text-xl font-bold capitalize text-[#111827]">
                  EXPERTOS {organization.plan}
                </h2>
              </div>
              <div className="text-right font-mono text-xs text-[#64748B] tabular-nums">
                <p>{members.length} active member seat(s)</p>
                <p>{analytics?.totalCases ?? 0} total cases processed</p>
              </div>
            </div>
            <p className="mt-4 rounded-xl border border-amber-200/80 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-900">
              Live payment processing and automated invoicing require Stripe API credentials
              (STRIPE_SECRET_KEY &amp; STRIPE_WEBHOOK_SECRET) in server environment variables.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                id: 'pilot' as const,
                name: 'Pilot',
                target: 'For single-workflow validation',
                limits: 'Up to 10 seats · 1 primary industry · Standard support',
              },
              {
                id: 'team' as const,
                name: 'Team',
                target: 'For multi-workflow operations',
                limits: 'Up to 50 seats · All 4 industry packs · Evaluation harness',
              },
              {
                id: 'enterprise' as const,
                name: 'Enterprise',
                target: 'For regulated multi-team orgs',
                limits: 'Unlimited seats · SSO/SCIM readiness · Custom retention',
              },
            ].map((tier) => {
              const current = organization.plan === tier.id;
              return (
                <div
                  key={tier.id}
                  className="surface-card flex flex-col justify-between rounded-2xl p-5"
                >
                  <div>
                    <p className="font-display text-base font-semibold text-[#111827]">
                      {tier.name}
                    </p>
                    <p className="mt-1 text-xs text-[#64748B]">{tier.target}</p>
                    <p className="mt-3 text-xs leading-relaxed text-[#475569]">{tier.limits}</p>
                  </div>
                  <button
                    type="button"
                    disabled={!isAdmin || current || savingOrg}
                    onClick={() => {
                      setPlan(tier.id);
                      void handleSaveOrg(undefined, tier.id);
                    }}
                    className={`mt-5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                      current
                        ? 'border border-[#059669]/35 bg-emerald-50/75 text-[#059669]'
                        : 'bg-[#059669] text-white shadow-2xs hover:bg-[#047857] disabled:opacity-50'
                    }`}
                  >
                    {current ? 'Active Plan' : `Switch to ${tier.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 4: External Credentials & Infrastructure Readiness */}
      {tab === 'integrations' && (
        <div className="space-y-4">
          <div className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-5 text-sm text-[#475569] sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  Infrastructure &amp; External Credentials Status
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                  EXPERTOS never presents unconfigured external connectors as live integrations.
                  Below is the real-time status reported by the Node.js server environment.
                </p>
              </div>
            </div>
            {onOpenIntegrations && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
              >
                <Plug className="h-3.5 w-3.5" />
                <span>Manage Provider Connections</span>
              </button>
            )}
          </div>

          <div className="surface-card overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Infrastructure / Connector</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Required Env Vars</th>
                  <th className="px-4 py-3">Current Runtime Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {integrations.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#111827]">{item.name}</p>
                      <p className="mt-0.5 text-[#64748B]">{item.description}</p>
                    </td>
                    <td className="px-4 py-3">
                      <SemanticStatusBadge
                        tone={item.status === 'active' ? 'emerald' : 'amber'}
                        label={item.status === 'active' ? 'Active' : 'Credentials Required'}
                      />
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#475569]">
                      {item.requiredEnvVars.join(', ')}
                    </td>
                    <td className="px-4 py-3 text-[#64748B]">{item.currentMode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
