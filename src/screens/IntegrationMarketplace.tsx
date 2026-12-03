import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  KeyRound,
  LockKeyhole,
  Plug,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Unplug,
  Users,
} from 'lucide-react';
import { IntegrationManageModal } from '../components/integrations/IntegrationManageModal';
import { apiClient } from '../services/apiClient';
import { platformApi, type Row } from '../services/platformApi';

type MarketplaceResponse = { integrations: Row[]; activity: Row[] };
export type ProviderStatusBucket =
  | 'connected'
  | 'available'
  | 'configuration_required'
  | 'coming_soon';

const CATEGORIES = [
  ['all', 'All integrations'],
  ['productivity', 'Productivity'],
  ['trade', 'Global trade'],
  ['finance', 'Finance'],
  ['ai', 'AI providers'],
  ['insurance', 'Insurance'],
  ['medical', 'Medical'],
  ['enterprise', 'Enterprise'],
] as const;

const FEATURED_ORDER = [
  'gmail',
  'google-drive',
  'google-calendar',
  'google-gemini',
  'shopify',
  'slack',
  'microsoft-365',
  'dropbox',
  'quickbooks-online',
  'xero',
] as const;

const BRANDS: Record<string, { mark: string; className: string }> = {
  gmail: { mark: 'G', className: 'bg-rose-50 text-rose-700 border-rose-200/70' },
  'google-drive': { mark: '▲', className: 'bg-sky-50 text-sky-700 border-sky-200/70' },
  'google-calendar': { mark: '31', className: 'bg-blue-50 text-blue-700 border-blue-200/70' },
  'google-gemini': { mark: 'AI', className: 'bg-emerald-50 text-[#047857] border-emerald-200/70' },
  shopify: { mark: 'S', className: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  slack: { mark: '#', className: 'bg-purple-50 text-purple-700 border-purple-200/70' },
  'microsoft-365': { mark: 'M', className: 'bg-slate-100 text-slate-700 border-slate-200/70' },
  dropbox: { mark: 'D', className: 'bg-sky-50 text-sky-700 border-sky-200/70' },
  'quickbooks-online': { mark: 'QB', className: 'bg-green-50 text-green-700 border-green-200/70' },
  xero: { mark: 'X', className: 'bg-cyan-50 text-cyan-700 border-cyan-200/70' },
  freshbooks: { mark: 'FB', className: 'bg-blue-50 text-blue-700 border-blue-200/70' },
  dhl: { mark: 'DHL', className: 'bg-amber-50 text-amber-800 border-amber-200/70' },
  fedex: { mark: 'FX', className: 'bg-violet-50 text-violet-700 border-violet-200/70' },
  ups: { mark: 'UPS', className: 'bg-amber-50 text-amber-900 border-amber-200/70' },
  maersk: { mark: 'MK', className: 'bg-sky-50 text-sky-800 border-sky-200/70' },
};

const formatLabel = (value: unknown) => String(value ?? '').replaceAll('_', ' ');
const formatDate = (value: unknown) => (value ? new Date(String(value)).toLocaleString() : 'Never');

export function getProviderStatusBucket(provider: Row): ProviderStatusBucket {
  const isServer = provider.readiness === 'server_provider';
  const state = String(provider.state ?? 'not_connected');
  const adapterEnabled = Boolean(provider.adapterEnabled);
  const adapterConfigured = Boolean(provider.adapterConfigured);

  if (isServer) {
    return adapterConfigured ? 'connected' : 'configuration_required';
  }
  if (state === 'connected') {
    return 'connected';
  }
  if (state === 'reauthorization_required' || state === 'degraded') {
    return 'configuration_required';
  }
  if (adapterEnabled && adapterConfigured) {
    return 'available';
  }
  if (adapterEnabled && !adapterConfigured) {
    return 'configuration_required';
  }
  return 'coming_soon';
}

function StatusBadge({ provider }: { provider: Row }) {
  const bucket = getProviderStatusBucket(provider);
  const isServer = provider.readiness === 'server_provider';
  const state = String(provider.state ?? 'not_connected');

  if (bucket === 'connected') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#047857] whitespace-nowrap">
        <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
        {isServer ? 'Connected · Platform' : 'Connected'}
      </span>
    );
  }
  if (bucket === 'available') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-200/80 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 whitespace-nowrap">
        Available to connect
      </span>
    );
  }
  if (bucket === 'configuration_required') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200/80 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
        {state === 'reauthorization_required' || state === 'degraded'
          ? 'Reauthorization needed'
          : 'Configuration required'}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#64748B] whitespace-nowrap">
      Coming soon
    </span>
  );
}

function ProviderMark({ provider }: { provider: Row }) {
  const id = String(provider.id ?? '');
  const brand = BRANDS[id] ?? {
    mark: String(provider.name ?? '?')
      .slice(0, 2)
      .toUpperCase(),
    className: 'bg-[#F8FAFC] text-[#334155] border-slate-200/80',
  };

  return (
    <span
      aria-hidden="true"
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border font-display font-bold ${
        brand.mark.length > 2 ? 'text-[10px]' : 'text-sm'
      } ${brand.className}`}
    >
      {brand.mark}
    </span>
  );
}

function readinessSummary(provider: Row): string {
  const isServer = provider.readiness === 'server_provider';
  const adapterEnabled = Boolean(provider.adapterEnabled);
  const adapterConfigured = Boolean(provider.adapterConfigured);
  const name = String(provider.name ?? 'Provider');

  if (isServer) {
    return adapterConfigured
      ? 'Platform-managed server key active'
      : 'Server GEMINI_API_KEY configuration required';
  }
  if (adapterEnabled && adapterConfigured) {
    if (provider.previewOAuth) {
      return 'AI Studio Preview OAuth configured (testing mode · production approval disabled)';
    }
    return provider.localDevOAuth
      ? 'Local development OAuth configured (testing mode · production approval disabled)'
      : 'OAuth adapter configured and ready to connect';
  }
  if (adapterEnabled && !adapterConfigured) {
    return `${name} adapter built — server OAuth & encryption keys required`;
  }
  if (provider.readiness === 'partner_setup') {
    return 'Adapter not yet enabled · partner setup & connector required';
  }
  return 'Coming soon · server adapter not yet implemented';
}

export function IntegrationMarketplace({
  orgId,
  canManage,
  mode = 'platform',
  onOpenInfrastructureSettings,
  onOpenWorkspace,
  onChanged,
}: {
  orgId: string;
  canManage: boolean;
  mode?: 'workspace' | 'platform';
  onOpenInfrastructureSettings?: () => void;
  onOpenWorkspace?: (route: 'email_operations' | 'calendar') => void;
  onChanged?: () => void;
}) {
  const popupWindow = useRef<Window | null>(null);
  const [managedProvider, setManagedProvider] = useState('');
  const [manageModalProvider, setManageModalProvider] = useState<string | null>(null);
  const [shopifyConnectOpen, setShopifyConnectOpen] = useState(false);
  const [shopifyDomain, setShopifyDomain] = useState('');
  const [shopifyCustomers, setShopifyCustomers] = useState(false);
  const [gmailMessages, setGmailMessages] = useState<
    Array<{ id: string; from: string; subject: string; date: string }>
  >([]);
  const [previewing, setPreviewing] = useState(false);
  const [resourceRows, setResourceRows] = useState<Record<string, Row[]>>({});
  const [previewProvider, setPreviewProvider] = useState('');
  const [data, setData] = useState<MarketplaceResponse>({ integrations: [], activity: [] });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ProviderStatusBucket>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response =
        mode === 'workspace'
          ? await apiClient.getIntegrations()
          : await platformApi.integrations(orgId);
      setData({
        integrations: response.integrations ?? [],
        activity: response.activity ?? [],
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load integrations.');
    } finally {
      setLoading(false);
    }
  }, [mode, orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popupWindow.current) return;
      const message = event.data;
      if (!message || message.type !== 'expertos.integration.oauth.complete') return;
      popupWindow.current = null;
      if (message.success) {
        const provider = data.integrations.find((row) => row.id === message.providerId);
        setNotice(`${provider?.name ?? 'Provider'} connected and verified.`);
        setError('');
        setShopifyConnectOpen(false);
        void load();
        onChanged?.();
      } else {
        setError(
          typeof message.error === 'string'
            ? message.error
            : 'Provider authorization was not completed. You can try connecting again.'
        );
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [data.integrations, load, onChanged]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (popupWindow.current && popupWindow.current.closed) {
        popupWindow.current = null;
        void load();
        onChanged?.();
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [load, onChanged]);

  const statusCounts = useMemo(() => {
    const counts: Record<'all' | ProviderStatusBucket, number> = {
      all: data.integrations.length,
      connected: 0,
      available: 0,
      configuration_required: 0,
      coming_soon: 0,
    };
    for (const item of data.integrations) {
      counts[getProviderStatusBucket(item)] += 1;
    }
    return counts;
  }, [data.integrations]);

  const providers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const bucketRank: Record<ProviderStatusBucket, number> = {
      connected: 0,
      available: 1,
      configuration_required: 2,
      coming_soon: 3,
    };
    const filtered = data.integrations.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (statusFilter !== 'all' && getProviderStatusBucket(item) !== statusFilter) return false;
      if (!q) return true;
      return `${item.name} ${item.description} ${(item.capabilities ?? []).join(' ')}`
        .toLowerCase()
        .includes(q);
    });

    return [...filtered].sort((a, b) => {
      const bRank = bucketRank[getProviderStatusBucket(a)] - bucketRank[getProviderStatusBucket(b)];
      if (bRank !== 0) return bRank;
      const aFeatured = FEATURED_ORDER.indexOf(String(a.id) as (typeof FEATURED_ORDER)[number]);
      const bFeatured = FEATURED_ORDER.indexOf(String(b.id) as (typeof FEATURED_ORDER)[number]);
      const aIdx = aFeatured === -1 ? 999 : aFeatured;
      const bIdx = bFeatured === -1 ? 999 : bFeatured;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return String(a.name ?? '').localeCompare(String(b.name ?? ''));
    });
  }, [data.integrations, category, statusFilter, query]);

  async function connect(provider: Row, storeDomain?: string, includeCustomers = false) {
    if (!canManage) return;
    if (!provider.adapterEnabled || !provider.adapterConfigured) return;
    if (provider.id === 'shopify' && !storeDomain) {
      setShopifyConnectOpen(true);
      return;
    }

    const popup = window.open(
      'about:blank',
      'expertos-provider-install',
      'popup,width=540,height=760'
    );
    if (!popup) {
      setError('Allow pop-ups for EXPERTOS to open the provider authorization window.');
      return;
    }
    popupWindow.current = popup;
    setBusy(String(provider.id));
    setError('');
    setNotice('');
    try {
      const scopes =
        provider.id === 'shopify'
          ? [
              'read_products',
              'read_orders',
              'read_inventory',
              'read_locations',
              ...(includeCustomers ? ['read_customers'] : []),
            ]
          : [];
      const payload = {
        scopes,
        reason: 'Organization administrator requested a connection from the Integrations Center.',
        ...(storeDomain ? { storeDomain } : {}),
      };
      const result =
        mode === 'workspace'
          ? await apiClient.requestIntegrationConnection(String(provider.id), payload)
          : await platformApi.requestIntegrationConnection(orgId, String(provider.id), payload);

      if (result.authorizationUrl) {
        popup.location.href = String(result.authorizationUrl);
      } else {
        popup.close();
        popupWindow.current = null;
        setNotice('Provider authorization has not started.');
      }
    } catch (e) {
      popup.close();
      popupWindow.current = null;
      setError(e instanceof Error ? e.message : 'Connection could not be started.');
    } finally {
      setBusy('');
    }
  }

  async function verifyAccount(provider: Row) {
    setBusy(`verify:${provider.id}`);
    setError('');
    setNotice('');
    try {
      const result =
        mode === 'workspace'
          ? await apiClient.verifyIntegrationAccount(String(provider.id))
          : await platformApi.verifyIntegrationAccount(orgId, String(provider.id));
      setNotice(
        `Connected and verified as ${String(
          result.account?.email ?? provider.externalAccountRef ?? 'the authorized account'
        )}.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Provider connection could not be verified.');
      await load();
    } finally {
      setBusy('');
    }
  }

  async function previewResources(provider: Row) {
    const id = String(provider.id);
    setPreviewProvider(id);
    setError('');
    setNotice('');
    try {
      const result =
        mode === 'workspace'
          ? await apiClient.previewIntegrationResources(id)
          : await platformApi.previewIntegrationResources(orgId, id);
      setResourceRows((current) => ({ ...current, [id]: result.resources }));
      setNotice(
        id === 'shopify'
          ? 'Showing authorized, read-only Shopify data for this session. EXPERTOS does not persist these records or request customer personal fields.'
          : 'Showing authorized metadata only. EXPERTOS did not download file or event contents.'
      );
    } catch (e) {
      await load();
      setError(e instanceof Error ? e.message : 'Provider data could not be loaded.');
    } finally {
      setPreviewProvider('');
    }
  }

  async function previewGmail() {
    setPreviewing(true);
    setError('');
    setNotice('');
    try {
      const result =
        mode === 'workspace'
          ? await apiClient.previewGmailMessages()
          : await platformApi.previewIntegrationMessages(orgId);
      setGmailMessages(result.messages);
      setNotice(
        'Showing Gmail headers only. Message content is not accessed or stored in EXPERTOS.'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gmail headers could not be loaded.');
    } finally {
      setPreviewing(false);
    }
  }

  async function disconnect(provider: Row) {
    if (!canManage) return;
    setBusy(String(provider.id));
    setError('');
    setNotice('');
    try {
      const result =
        mode === 'workspace'
          ? await apiClient.disconnectIntegration(String(provider.id))
          : await platformApi.disconnectIntegration(orgId, String(provider.id));
      setNotice(
        result.remoteRevocationConfirmed === false
          ? 'Shopify was disconnected from EXPERTOS and its local encrypted token was deleted. Shopify does not offer a remote token-revoke endpoint; to end Shopify-side authorization, uninstall the EXPERTOS app from this store.'
          : Array.isArray(result.affectedProviders) && result.affectedProviders.length > 1
            ? 'Google authorization was revoked. The same Google account was disconnected from all EXPERTOS Google services.'
            : 'Provider authorization was revoked and local credentials removed.'
      );
      await load();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Disconnect could not be confirmed.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            External Connectors &amp; OAuth Governance
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Integrations Center
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-[#64748B]">
            Connect Google Workspace (Gmail, Drive, Calendar), Shopify, and enterprise services per
            organization. Credentials remain encrypted server-side, and Connect actions activate
            only when an implemented provider adapter and server OAuth credentials are configured.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenInfrastructureSettings && (
            <button
              type="button"
              onClick={onOpenInfrastructureSettings}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#64748B]" />
              <span>Infrastructure Status</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh status</span>
          </button>
        </div>
      </header>

      {/* Permission notice for non-admins */}
      {!canManage && (
        <div className="rounded-xl border border-slate-200/90 bg-[#F8FAFC] px-4 py-3 text-xs text-[#475569]">
          <strong className="font-semibold text-[#111827]">Read-only access:</strong> Only an
          organization Administrator can authorize or disconnect shared external integrations.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-4 py-3 text-xs font-medium text-emerald-900"
        >
          {notice}
        </div>
      )}

      {/* Status Buckets + Search */}
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {[
            { id: 'all' as const, label: 'All providers', count: statusCounts.all },
            { id: 'connected' as const, label: 'Connected', count: statusCounts.connected },
            {
              id: 'available' as const,
              label: 'Available to connect',
              count: statusCounts.available,
            },
            {
              id: 'configuration_required' as const,
              label: 'Configuration required',
              count: statusCounts.configuration_required,
            },
            { id: 'coming_soon' as const, label: 'Coming soon', count: statusCounts.coming_soon },
          ].map((bucket) => {
            const active = statusFilter === bucket.id;
            return (
              <button
                key={bucket.id}
                type="button"
                onClick={() => setStatusFilter(bucket.id)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${
                  active
                    ? 'border-[#059669]/40 bg-emerald-50/60 font-semibold text-[#047857]'
                    : 'border-slate-200/80 bg-white font-medium text-[#475569] hover:border-slate-300 hover:text-[#111827]'
                }`}
              >
                <span className="truncate">{bucket.label}</span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#111827] tabular-nums">
                  {bucket.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <label className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#64748B] focus-within:border-[#059669] lg:max-w-sm">
            <Search className="h-4 w-4 shrink-0" />
            <input
              aria-label="Search integrations"
              placeholder="Search providers (Google, Shopify, Slack, Xero...)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-[#111827] placeholder-[#94A3B8] focus:outline-none"
            />
          </label>

          <div
            aria-label="Integration categories"
            className="flex flex-wrap items-center gap-1.5"
          >
            {CATEGORIES.map(([id, name]) => {
              const active = category === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#059669]/35 bg-emerald-50/75 text-[#047857]'
                      : 'border-slate-200/80 bg-white text-[#64748B] hover:border-slate-300 hover:text-[#111827]'
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Providers Grid */}
      {loading ? (
        <div className="surface-card rounded-2xl p-8 text-center text-xs text-[#64748B]">
          Loading organization integrations…
        </div>
      ) : providers.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {providers.map((provider) => {
            const id = String(provider.id);
            const isServer = provider.readiness === 'server_provider';
            const status = isServer
              ? provider.adapterConfigured
                ? 'server_provider'
                : 'not_connected'
              : String(provider.state ?? 'not_connected');
            const ready = Boolean(provider.adapterEnabled && provider.adapterConfigured);
            const bucket = getProviderStatusBucket(provider);

            const connectDisabled =
              !canManage || busy === id || isServer || !ready;

            const connectLabel =
              busy === id
                ? 'Opening…'
                : isServer
                  ? bucket === 'connected'
                    ? 'Platform-managed'
                    : 'Server key required'
                  : !provider.adapterEnabled
                    ? 'Coming soon'
                    : !provider.adapterConfigured
                      ? 'Configuration required'
                      : id === 'shopify'
                        ? 'Connect Shopify'
                        : 'Connect';

            const connectTitle = !canManage
              ? 'Only an organization administrator can authorize shared provider access'
              : isServer
                ? 'Configured via server-side GEMINI_API_KEY environment variable'
                : !provider.adapterEnabled
                  ? 'A verified server adapter has not been implemented for this provider yet'
                  : !provider.adapterConfigured
                    ? `${provider.name} OAuth client credentials, callback URI, or encryption keys are missing on the server`
                    : `Connect ${provider.name}`;

            return (
              <article
                key={id}
                data-provider-id={id}
                data-provider-status={bucket}
                className="surface-card flex min-w-0 flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark provider={provider} />
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-sm font-semibold text-[#111827]">
                          {String(provider.name)}
                        </h3>
                        <span className="text-[11px] capitalize text-[#64748B]">
                          {formatLabel(provider.category)}
                        </span>
                      </div>
                    </div>
                    <StatusBadge provider={provider} />
                  </div>

                  {/* Description */}
                  <p className="mt-3.5 min-h-[38px] text-xs leading-relaxed text-[#475569]">
                    {String(provider.description)}
                  </p>

                  {/* Capabilities */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(provider.capabilities ?? []).map((cap: string) => (
                      <span
                        key={cap}
                        className="rounded-md border border-slate-200/70 bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-medium text-[#475569]"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>

                  {/* Operational Metadata */}
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-[11px] text-[#64748B]">
                    <div className="flex items-start gap-2">
                      <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                      <span>{String(provider.permissionSummary)}</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                      <span>
                        {readinessSummary(provider)} · {String(provider.authorization)}
                      </span>
                    </div>
                    {!isServer && (
                      <div className="flex items-start gap-2">
                        <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                        <span>
                          Last successful sync: {formatDate(provider.lastSuccessfulSyncAt)}
                          {provider.lastSync?.status
                            ? ` · latest run: ${formatLabel(provider.lastSync.status)}`
                            : ''}
                        </span>
                      </div>
                    )}
                    {provider.externalAccountRef && status === 'connected' && (
                      <div className="flex items-start gap-2 font-medium text-[#047857]">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          Connected account: {String(provider.externalAccountRef)}
                        </span>
                      </div>
                    )}
                    {status === 'connected' && (
                      <div className="flex items-start gap-2">
                        <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                        <span>
                          {provider.connectedByMe
                            ? 'Connected by you'
                            : 'Connected by your organization admin'}
                        </span>
                      </div>
                    )}
                    {Array.isArray(provider.grantedScopes) &&
                      provider.grantedScopes.length > 0 && (
                        <div className="flex items-start gap-2">
                          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                          <span className="break-all">
                            Granted scopes: {provider.grantedScopes.join(', ')}
                          </span>
                        </div>
                      )}
                    {provider.lastErrorCode && (
                      <div className="flex items-start gap-2 text-rose-700">
                        <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Latest sync issue: {String(provider.lastErrorCode)} at{' '}
                          {formatDate(provider.lastErrorAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Setup & Permissions Details */}
                  {Array.isArray(provider.requiredSetup) && (
                    <details
                      open={managedProvider === id}
                      onToggle={(event) =>
                        setManagedProvider(event.currentTarget.open ? id : '')
                      }
                      className="mt-3 rounded-xl border border-slate-200/70 bg-[#F8FAFC] p-3 text-[11px] leading-relaxed text-[#475569]"
                    >
                      <summary className="cursor-pointer font-semibold text-[#111827]">
                        Setup requirements &amp; permissions
                      </summary>
                      <p className="mt-2">{String(provider.permissionSummary)}</p>
                      <ul className="mt-2 list-disc space-y-1 pl-4">
                        {provider.requiredSetup.map((item: string) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                      {typeof provider.oauthRedirectUri === 'string' && provider.oauthRedirectUri && (
                        <p className="mt-2 break-all rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[10px] text-[#111827]">
                          Authorized redirect URI: {provider.oauthRedirectUri}
                        </p>
                      )}
                      {Array.isArray(provider.regions) && provider.regions.length > 0 && (
                        <p className="mt-2 text-[#64748B]">{provider.regions.join(' ')}</p>
                      )}
                    </details>
                  )}

                  {/* Shopify Store Domain Prompt */}
                  {id === 'shopify' && shopifyConnectOpen && status !== 'connected' && (
                    <section className="mt-3 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 text-xs">
                      <label className="block font-semibold text-[#111827]">
                        Shopify store URL
                        <input
                          aria-label="Shopify store URL"
                          placeholder="your-store.myshopify.com"
                          value={shopifyDomain}
                          onChange={(event) => setShopifyDomain(event.target.value)}
                          className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-[#111827] focus:border-[#059669] focus:outline-none"
                        />
                      </label>
                      <p className="text-[11px] leading-relaxed text-[#475569]">
                        EXPERTOS requests read-only access to store information, products, recent
                        orders, and inventory. Customer access is optional and requires Shopify
                        approval for protected customer data.
                      </p>
                      <label className="flex items-start gap-2 text-[11px] text-[#475569]">
                        <input
                          type="checkbox"
                          checked={shopifyCustomers}
                          onChange={(event) => setShopifyCustomers(event.target.checked)}
                          className="mt-0.5 rounded border-slate-300 accent-[#059669]"
                        />
                        <span>
                          Also request customer-record metadata (read_customers). Personal contact
                          fields are not requested.
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!shopifyDomain.trim() || busy === 'shopify' || !ready}
                          onClick={() => void connect(provider, shopifyDomain, shopifyCustomers)}
                          className="rounded-lg bg-[#059669] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {busy === 'shopify' ? 'Opening Shopify…' : 'Continue to Shopify'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShopifyConnectOpen(false)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]"
                        >
                          Cancel
                        </button>
                      </div>
                    </section>
                  )}
                </div>

                {/* Card Actions */}
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {status === 'connected' ? (
                      <>
                        {provider.accountVerificationEnabled && (
                          <button
                            type="button"
                            disabled={busy === `verify:${id}`}
                            onClick={() => void verifyAccount(provider)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
                            <span>
                              {busy === `verify:${id}` ? 'Checking…' : 'Verify connection'}
                            </span>
                          </button>
                        )}
                        {canManage ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                if (mode === 'workspace') {
                                  setManageModalProvider(id);
                                } else {
                                  setManagedProvider(managedProvider === id ? '' : id);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
                            >
                              <Settings className="h-3.5 w-3.5 text-[#64748B]" />
                              <span>Manage</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy === id}
                              onClick={() => void disconnect(provider)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Unplug className="h-3.5 w-3.5" />
                              <span>{busy === id ? 'Revoking…' : 'Disconnect'}</span>
                            </button>
                          </>
                        ) : (
                          <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-[#047857]">
                            Admin managed
                          </span>
                        )}
                      </>
                    ) : isServer ? (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                          bucket === 'connected'
                            ? 'border-emerald-200 bg-emerald-50/70 text-[#047857]'
                            : 'border-amber-200 bg-amber-50/70 text-amber-800'
                        }`}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>{connectLabel}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={connectDisabled}
                        title={connectTitle}
                        onClick={() => void connect(provider)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                          !connectDisabled
                            ? 'bg-[#059669] text-white hover:bg-[#047857]'
                            : 'cursor-not-allowed border border-slate-200 bg-[#F8FAFC] text-[#64748B]'
                        }`}
                      >
                        <Plug className="h-3.5 w-3.5" />
                        <span>{connectLabel}</span>
                      </button>
                    )}

                    {id === 'gmail' && status === 'connected' && onOpenWorkspace && (
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace('email_operations')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#047857]"
                      >
                        <span>Email Operations</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {id === 'google-calendar' && status === 'connected' && onOpenWorkspace && (
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace('calendar')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#047857]"
                      >
                        <span>Smart Calendar</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <a
                      href={String(provider.docsUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]"
                    >
                      <span>Provider docs</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {/* Gmail Header Preview */}
                  {id === 'gmail' && status === 'connected' && provider.connectedByMe && (
                    <section className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3 text-xs">
                      <button
                        type="button"
                        disabled={previewing}
                        onClick={() => void previewGmail()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:opacity-50"
                      >
                        <Activity className="h-3.5 w-3.5 text-[#059669]" />
                        <span>
                          {previewing ? 'Loading headers…' : 'Preview recent email headers'}
                        </span>
                      </button>
                      {gmailMessages.length > 0 && (
                        <ul className="mt-2.5 space-y-1.5 text-[11px] text-[#475569]">
                          {gmailMessages.map((message) => (
                            <li key={message.id} className="truncate">
                              <strong className="text-[#111827]">
                                {message.subject || '(no subject)'}
                              </strong>{' '}
                              · {message.from} · {message.date}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {/* Generic Resource Preview */}
                  {provider.resourcePreviewEnabled &&
                    status === 'connected' &&
                    provider.connectedByMe && (
                      <section className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3 text-xs">
                        <button
                          type="button"
                          disabled={previewProvider === id}
                          onClick={() => void previewResources(provider)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:opacity-50"
                        >
                          <Activity className="h-3.5 w-3.5 text-[#059669]" />
                          <span>
                            {previewProvider === id
                              ? 'Loading…'
                              : id === 'shopify'
                                ? 'Preview store data'
                                : id === 'google-drive'
                                  ? 'Preview recent files'
                                  : 'Preview upcoming events'}
                          </span>
                        </button>
                        {(resourceRows[id] ?? []).length > 0 && (
                          <ul className="mt-2.5 space-y-1.5 text-[11px] text-[#475569]">
                            {resourceRows[id].map((resource) => (
                              <li key={String(resource.id)}>
                                <strong className="text-[#111827]">
                                  {String(resource.name ?? resource.summary ?? 'Untitled')}
                                </strong>
                                {resource.recordType && ` · ${String(resource.recordType)}`}
                                {resource.domain && ` · ${String(resource.domain)}`}
                                {resource.handle && ` · ${String(resource.handle)}`}
                                {resource.status && ` · ${String(resource.status)}`}
                                {resource.financialStatus &&
                                  ` · ${String(resource.financialStatus)}`}
                                {resource.fulfillmentStatus &&
                                  ` · ${String(resource.fulfillmentStatus)}`}
                                {resource.tracked !== undefined &&
                                  ` · ${resource.tracked ? 'tracked' : 'not tracked'}`}
                                {resource.createdAt && ` · ${String(resource.createdAt)}`}
                                {resource.currencyCode && ` · ${String(resource.currencyCode)}`}
                                {resource.mimeType && ` · ${String(resource.mimeType)}`}
                                {resource.modifiedTime && ` · ${String(resource.modifiedTime)}`}
                                {resource.start &&
                                  typeof resource.start === 'object' &&
                                  ` · ${String(
                                    (resource.start as Row).dateTime ??
                                      (resource.start as Row).date ??
                                      ''
                                  )}`}
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface-card rounded-2xl p-8 text-center text-xs text-[#64748B]">
          No integrations match this filter.
        </div>
      )}

      {/* Recent Activity */}
      <section className="surface-card rounded-2xl p-5">
        <h2 className="font-display text-sm font-semibold text-[#111827]">
          Recent integration activity
        </h2>
        {data.activity.length > 0 ? (
          <div className="mt-3 divide-y divide-slate-100">
            {data.activity.slice(0, 12).map((row) => (
              <div
                key={String(row.id)}
                className="grid grid-cols-1 gap-1.5 py-3 text-xs text-[#64748B] sm:grid-cols-12 sm:items-center sm:gap-3"
              >
                <span className="font-mono text-[11px] sm:col-span-3">
                  {formatDate(row.createdAt)}
                </span>
                <span className="font-medium capitalize text-[#111827] sm:col-span-3">
                  {formatLabel(row.providerId)} · {formatLabel(row.action)}
                </span>
                <span className="sm:col-span-5">{String(row.summary)}</span>
                <span className="flex justify-start sm:col-span-1 sm:justify-end">
                  <CheckCircle2 className="h-4 w-4 text-[#059669]" />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#64748B]">
            No integration activity has been recorded for this organization yet.
          </p>
        )}
      </section>
      {/* Dedicated Integration Management Modal */}
      {mode === 'workspace' && (
        <IntegrationManageModal
          providerId={manageModalProvider}
          canManage={canManage}
          onClose={() => setManageModalProvider(null)}
          onChanged={() => {
            void load();
            onChanged?.();
          }}
          onOpenWorkspace={onOpenWorkspace}
        />
      )}
    </div>
  );
}
