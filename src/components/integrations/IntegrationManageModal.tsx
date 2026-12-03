import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock3,
  ExternalLink,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unplug,
} from 'lucide-react';
import type { IntegrationSettingsRecord, SyncFrequency } from '../../../shared/types';
import { Modal } from '../ui/Primitives';
import { apiClient } from '../../services/apiClient';
import { startIntegrationOAuthPopup } from '../../services/oauthPopup';

type ManagePayload = Awaited<ReturnType<typeof apiClient.getIntegrationManage>>;

const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export function IntegrationManageModal({
  providerId,
  canManage,
  onClose,
  onChanged,
  onOpenWorkspace,
}: {
  providerId: string | null;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOpenWorkspace?: (route: 'email_operations' | 'calendar') => void;
}) {
  const [data, setData] = useState<ManagePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [syncFrequency, setSyncFrequency] = useState<SyncFrequency>('manual');
  const [defaultTimezone, setDefaultTimezone] = useState('UTC');
  const [workflows, setWorkflows] = useState<IntegrationSettingsRecord['workflows']>({
    caseUpdateEmailDraft: true,
    missingDocumentRequest: true,
    calendarDeadlineReminders: true,
    meetingCaseLinking: true,
  });

  const browserTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const timezoneOptions = Array.from(new Set([browserTz, defaultTimezone, ...COMMON_TIMEZONES]));

  const load = useCallback(async () => {
    if (!providerId) return;
    setLoading(true);
    setError('');
    try {
      const payload = await apiClient.getIntegrationManage(providerId);
      setData(payload);
      setSyncFrequency(payload.settings.syncFrequency);
      setDefaultTimezone(payload.settings.defaultTimezone || browserTz || 'UTC');
      setWorkflows(payload.settings.workflows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load integration settings.');
    } finally {
      setLoading(false);
    }
  }, [providerId, browserTz]);

  useEffect(() => {
    if (providerId) {
      setNotice('');
      setError('');
      void load();
    } else {
      setData(null);
    }
  }, [providerId, load]);

  if (!providerId) return null;

  async function handleSaveSettings() {
    if (!providerId || !canManage) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiClient.updateIntegrationSettings(providerId, {
        syncFrequency,
        defaultTimezone,
        workflows,
      });
      setNotice('Integration frequency, timezone, and automation rules saved.');
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save integration settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleGrantScopes(scopesToAdd: string[], label: string) {
    if (!providerId || !canManage || !data) return;
    const baseScopes = new Set<string>([
      'openid',
      'email',
      ...(data.capabilities.grantedScopes ?? []),
      ...scopesToAdd,
    ]);
    // Clean Google equivalent metadata/readonly combination when requesting upgrade
    if (providerId === 'gmail' && !baseScopes.has('https://www.googleapis.com/auth/gmail.metadata')) {
      baseScopes.add('https://www.googleapis.com/auth/gmail.metadata');
    }
    if (
      providerId === 'google-calendar' &&
      !baseScopes.has('https://www.googleapis.com/auth/calendar.events.readonly')
    ) {
      baseScopes.add('https://www.googleapis.com/auth/calendar.events.readonly');
    }

    setBusyAction(`scope:${label}`);
    setError('');
    setNotice('');
    try {
      await startIntegrationOAuthPopup({
        providerId,
        scopes: [...baseScopes],
        reason: `Administrator authorized incremental capability: ${label}`,
        onComplete: (outcome) => {
          setBusyAction('');
          if (outcome.success) {
            setNotice(`Authorized capability "${label}". Permissions updated.`);
            void load();
            onChanged();
          } else if (outcome.error) {
            setError(outcome.error);
          }
        },
      });
    } catch (e) {
      setBusyAction('');
      setError(e instanceof Error ? e.message : 'Unable to open incremental OAuth consent.');
    }
  }

  async function handleVerify() {
    if (!providerId) return;
    setBusyAction('verify');
    setError('');
    setNotice('');
    try {
      const result = await apiClient.verifyIntegrationAccount(providerId);
      setNotice(
        `Verified live connection for ${String(result.account?.email ?? data?.connection?.externalAccountRef ?? 'authorized account')}.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Account verification failed.');
    } finally {
      setBusyAction('');
    }
  }

  async function handleDisconnect() {
    if (!providerId || !canManage) return;
    setBusyAction('disconnect');
    setError('');
    setNotice('');
    try {
      await apiClient.disconnectIntegration(providerId);
      onChanged();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Disconnect failed.');
      setBusyAction('');
    }
  }

  const providerName = String(data?.provider?.name ?? providerId);

  return (
    <Modal
      open={Boolean(providerId)}
      onClose={onClose}
      title={`Manage ${providerName}`}
      subtitle="Connected account, OAuth permissions, sync cadence, automation triggers, and activity logs"
      maxWidth="max-w-3xl"
    >
      {loading && !data ? (
        <div className="py-10 text-center text-xs text-[#64748B]">
          Loading integration configuration…
        </div>
      ) : (
        <div className="space-y-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
              {notice}
            </div>
          )}

          {/* Account & Connection Status */}
          <section className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#059669]" />
                  <span className="font-display text-sm font-semibold text-[#111827]">
                    {data?.connection?.externalAccountRef || 'Not connected'}
                  </span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-[#047857]">
                    {data?.connection?.status?.replaceAll('_', ' ') || 'not connected'}
                  </span>
                </div>
                <p className="text-xs text-[#64748B]">
                  Connected{' '}
                  {data?.connection?.connectedAt
                    ? new Date(data.connection.connectedAt).toLocaleString()
                    : '—'}{' '}
                  ·{' '}
                  {data?.connection?.connectedByMe
                    ? 'Authorized by your account'
                    : 'Authorized by another organization administrator'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {providerId === 'gmail' && onOpenWorkspace && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenWorkspace('email_operations');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#047857]"
                  >
                    <span>Open Email Operations</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                )}
                {providerId === 'google-calendar' && onOpenWorkspace && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenWorkspace('calendar');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#047857]"
                  >
                    <span>Open Calendar Workspace</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction === 'verify' || !data?.connection}
                  onClick={() => void handleVerify()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'verify' ? 'animate-spin' : ''}`} />
                  <span>{busyAction === 'verify' ? 'Verifying…' : 'Verify connection'}</span>
                </button>
                {canManage && data?.connection && (
                  <button
                    type="button"
                    disabled={busyAction === 'disconnect'}
                    onClick={() => void handleDisconnect()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    <span>{busyAction === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</span>
                  </button>
                )}
              </div>
            </div>

            {data?.connection?.lastErrorCode && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  Last error: {data.connection.lastErrorCode} (
                  {data.connection.lastErrorAt
                    ? new Date(data.connection.lastErrorAt).toLocaleString()
                    : ''}
                  )
                </span>
              </div>
            )}
          </section>

          {/* Granted & Incremental Permissions */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                  <KeyRound className="h-4 w-4 text-[#059669]" />
                  <span>OAuth Scopes &amp; Incremental Capabilities</span>
                </h3>
                <p className="text-xs text-[#64748B]">
                  EXPERTOS requests minimal scopes first and requires explicit consent to enable write
                  or body-reading permissions.
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white">
              {(data?.capabilities.availableCapabilities ?? []).map((cap) => (
                <div
                  key={cap.key}
                  className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#111827]">{cap.label}</span>
                      {cap.granted ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#047857]">
                          <CheckCircle2 className="h-3 w-3" />
                          Granted
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-[#64748B]">
                          <LockKeyhole className="h-3 w-3" />
                          Not authorized
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#64748B]">{cap.description}</p>
                    <p className="font-mono text-[10px] text-[#94A3B8]">{cap.scope}</p>
                  </div>

                  {!cap.granted && cap.incremental && canManage && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleGrantScopes([cap.scope], cap.label)}
                      className="shrink-0 rounded-xl border border-[#059669]/30 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-[#047857] hover:bg-emerald-100/70 disabled:opacity-50"
                    >
                      {busyAction === `scope:${cap.label}`
                        ? 'Authorizing…'
                        : 'Grant permission'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Sync Frequency, Timezone & Workflow Automation Toggles */}
          <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
                <Settings className="h-4 w-4 text-[#059669]" />
                <span>Sync &amp; AI Workflow Automation</span>
              </h3>
              {canManage && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveSettings()}
                  className="rounded-xl bg-[#059669] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save settings'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[#475569]">
                Sync Frequency
                <select
                  disabled={!canManage}
                  value={syncFrequency}
                  onChange={(e) => setSyncFrequency(e.target.value as SyncFrequency)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827] disabled:bg-[#F8FAFC]"
                >
                  <option value="manual">Manual / On-demand only</option>
                  <option value="15m">Every 15 minutes</option>
                  <option value="hourly">Hourly</option>
                  <option value="daily">Daily</option>
                </select>
              </label>

              <label className="block text-xs font-medium text-[#475569]">
                Default Timezone
                <select
                  disabled={!canManage}
                  value={defaultTimezone}
                  onChange={(e) => setDefaultTimezone(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827] disabled:bg-[#F8FAFC]"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                <Sparkles className="h-3.5 w-3.5 text-[#059669]" />
                <span>Workflow Triggers (Human approval always enforced before external send)</span>
              </p>

              {[
                {
                  key: 'caseUpdateEmailDraft' as const,
                  label: 'Case status update -> AI prepares customer email draft',
                  hint: 'Creates an editable draft awaiting human approval when a case updates.',
                },
                {
                  key: 'missingDocumentRequest' as const,
                  label: 'Missing document / validation failure -> AI prepares document request',
                  hint: 'Prepares a counterparty document request draft when deterministic rules fail.',
                },
                {
                  key: 'calendarDeadlineReminders' as const,
                  label: 'Upcoming deadline -> Create EXPERTOS reminder task & Overview highlight',
                  hint: 'Surfaces cutoff items across Tasks, Cases, and Calendar in Overview.',
                },
                {
                  key: 'meetingCaseLinking' as const,
                  label: 'Important meeting -> Link Calendar event to relevant Case',
                  hint: 'Allows direct meeting-to-case association in Smart Calendar and Overview.',
                },
              ].map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200/70 bg-[#F8FAFC] p-2.5 text-xs"
                >
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={workflows[toggle.key]}
                    onChange={(e) =>
                      setWorkflows((prev) => ({
                        ...prev,
                        [toggle.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-slate-300 accent-[#059669]"
                  />
                  <div>
                    <p className="font-medium text-[#111827]">{toggle.label}</p>
                    <p className="text-[11px] text-[#64748B]">{toggle.hint}</p>
                  </div>
                </label>
              ))}
            </div>
          </section>

          {/* Provider Recent Activity & Error Logs */}
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-[#111827]">
              <Activity className="h-4 w-4 text-[#059669]" />
              <span>Recent Activity &amp; Audit Events</span>
            </h3>
            {data?.activity && data.activity.length > 0 ? (
              <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white">
                {data.activity.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium capitalize text-[#111827]">
                        {item.action.replaceAll('_', ' ')}
                      </p>
                      <p className="text-[11px] text-[#64748B]">{item.summary}</p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-[#94A3B8] tabular-nums">
                      <Clock3 className="h-3 w-3" />
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                No recorded activity for {providerName} yet.
              </p>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
