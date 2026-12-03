import crypto from 'node:crypto';
import { Router } from 'express';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import type {
  AnalyticsSummary,
  ApprovalStatus,
  CaseRecord,
  CaseStatus,
  DocumentKind,
  DocumentRecord,
  IndustryId,
  KnowledgeArticle,
  PriorityLevel,
  TaskStatus,
} from '../../shared/types';
import { getIntegrationStatuses } from '../config/env';
import {
  INTEGRATION_CATALOG,
  IntegrationConnectRequestSchema,
  integrationProvider,
} from '../../shared/integrations';
import {
  connectorRegistry,
  freshOAuthTokens,
  OAuthTokensSchema,
} from '../integrations/connectorFramework';
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  signOAuthState,
} from '../integrations/credentialVault';
import {
  googleGmailAdapter,
  integrationOAuthRedirectUri,
  registerIntegrationAdapters,
} from '../integrations/registerAdapters';
import { isLocalhostUrl, resolveOAuthUrls } from '../integrations/oauthConfig';
import { normalizeShopifyDomain } from '../integrations/shopifyAdapter';
import {
  mutateDb,
  readDb,
  readUploadedFile,
  recordAuditEvent,
  saveUploadedFile,
} from '../data/store';
import { buildSyntheticEvaluationPack } from '../domain/syntheticPack';
import { runDeterministicValidations } from '../domain/validators';
import {
  type AuthenticatedRequest,
  requireAuth,
  requireOrgMember,
  requireRole,
} from '../services/auth';
import { extractDocumentWithAI, runExpertGuidance } from '../services/gemini';
import {
  INDUSTRY_EXPERT_CONFIGS,
  SHARED_CORE_SYSTEM_PROMPT,
} from '../intelligence/industryConfigs';
import { COMMON_OUTPUT_RESPONSE_SCHEMA } from '../intelligence/intelligenceEngine';
import { INTELLIGENCE_TEST_SUITE } from '../intelligence/testSuite';
import { runIntelligenceTestSuite } from '../intelligence/testRunner';
import type { ContractIndustry } from '../../shared/intelligenceContract';

import {
  loadConnectedIntegrationForUser,
  persistRotatedWorkspaceTokens,
  getWorkspaceIntegrationSecret,
  getProviderCapabilitySummary,
  getIntegrationSettingsForOrg,
  maybeRunBackgroundCaseHook,
} from '../services/integrationOpsService';
import { integrationOpsRouter } from './integrationOpsRoutes';

registerIntegrationAdapters();

export const workspaceRouter = Router();

const VALID_INDUSTRIES: IndustryId[] = ['trade', 'claims', 'medical', 'finance'];

function inferDocKind(mimeType: string, fileName: string): DocumentKind {
  const lower = fileName.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('image/') || /\.(png|jpg|jpeg|webp|gif)$/i.test(lower)) return 'image';
  if (
    mimeType.includes('spreadsheet') ||
    mimeType === 'text/csv' ||
    /\.(csv|tsv|xlsx|xls)$/i.test(lower)
  ) {
    return 'spreadsheet';
  }
  return 'text';
}

// Integrations status (honest live check of server environment)
workspaceRouter.get('/integrations/status', requireAuth, (_req, res) => {
  res.json({ integrations: getIntegrationStatuses() });
});

workspaceRouter.use('/integrations', integrationOpsRouter);

function hasConfiguredGeminiKey(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim() || '';
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

workspaceRouter.get('/integrations', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const userId = req.authUser!.id;
  const role = req.activeOrgRole!;
  const db = readDb();

  const connections = (db.integrationConnections ?? []).filter((c) => c.orgId === orgId);
  const byProvider = new Map(connections.map((c) => [c.providerId, c]));
  const canViewActivity = role === 'admin' || role === 'supervisor';
  const activity = canViewActivity
    ? (db.integrationActivityLogs ?? []).filter((a) => a.orgId === orgId).slice(0, 50)
    : [];

  const geminiConfigured = hasConfiguredGeminiKey();
  const resolvedUrls = resolveOAuthUrls(process.env);
  const isGoogleLocalDevOAuth = (() => {
    try {
      if ((process.env.NODE_ENV ?? 'development') === 'production') return false;
      if (process.env.GOOGLE_OAUTH_PRODUCTION_APPROVED === 'true') return false;
      if (resolvedUrls.isAiStudioPreview) return false;
      return (
        isLocalhostUrl(resolvedUrls.redirectBaseUri) &&
        isLocalhostUrl(resolvedUrls.appUrl)
      );
    } catch {
      return false;
    }
  })();
  const isGooglePreviewOAuth =
    resolvedUrls.isAiStudioPreview &&
    process.env.GOOGLE_OAUTH_PRODUCTION_APPROVED !== 'true';

  const integrations = INTEGRATION_CATALOG.map((provider) => {
    const connection = byProvider.get(provider.id);
    const adapter = connectorRegistry.get(provider.id);
    const isServer = provider.readiness === 'server_provider';
    const adapterEnabled = isServer ? provider.id === 'google-gemini' : Boolean(adapter);
    const adapterConfigured =
      provider.id === 'google-gemini'
        ? geminiConfigured
        : adapter?.isConfigured
          ? adapter.isConfigured()
          : Boolean(adapter);
    const isGoogleProvider =
      provider.id === 'gmail' ||
      provider.id === 'google-drive' ||
      provider.id === 'google-calendar';
    let oauthRedirectUri: string | null = null;
    if (isGoogleProvider && role === 'admin' && resolvedUrls.redirectBaseUri) {
      try {
        oauthRedirectUri = integrationOAuthRedirectUri(provider.id);
      } catch {
        oauthRedirectUri = null;
      }
    }

    const state =
      provider.id === 'google-gemini'
        ? geminiConfigured
          ? 'server_provider'
          : 'not_connected'
        : connection && connection.status !== 'revoked'
          ? connection.status
          : 'not_connected';

    const capSummary = getProviderCapabilitySummary(
      provider.id,
      connection?.grantedScopes ?? []
    );
    const settings = getIntegrationSettingsForOrg(orgId, provider.id);

    return {
      ...provider,
      state,
      connectionId: connection?.id ?? null,
      grantedScopes: connection?.grantedScopes ?? [],
      connectedAt: connection?.connectedAt ?? null,
      lastSyncAt: connection?.lastSyncAt ?? null,
      lastSuccessfulSyncAt: connection?.lastSuccessfulSyncAt ?? null,
      lastErrorCode: connection?.lastErrorCode ?? null,
      lastErrorAt: connection?.lastErrorAt ?? null,
      lastSync: null,
      externalAccountRef: connection?.externalAccountRef ?? null,
      adapterEnabled,
      adapterConfigured,
      previewOAuth: Boolean(isGoogleProvider && adapterConfigured && isGooglePreviewOAuth),
      localDevOAuth: Boolean(isGoogleProvider && adapterConfigured && isGoogleLocalDevOAuth),
      oauthRedirectUri,
      accountVerificationEnabled: Boolean(adapter?.getAccount),
      resourcePreviewEnabled: Boolean(adapter?.listResources),
      connectedByMe: Boolean(connection && connection.connectedByUserId === userId),
      gmailReadBodyAuthorized: capSummary.gmailReadBodyAuthorized,
      gmailSendAuthorized: capSummary.gmailSendAuthorized,
      calendarWriteAuthorized: capSummary.calendarWriteAuthorized,
      availableCapabilities: capSummary.availableCapabilities,
      settings,
    };
  });

  res.json({ integrations, connections, activity });
});

workspaceRouter.post(
  '/integrations/:providerId/connect',
  requireAuth,
  requireOrgMember,
  requireRole(['admin']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const providerId = String(req.params.providerId ?? '').trim();
    const provider = integrationProvider(providerId);
    if (!provider) {
      res.status(404).json({ error: 'Integration provider not found.' });
      return;
    }

    const parsed = IntegrationConnectRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid access reason and requested scopes.' });
      return;
    }

    const adapter = connectorRegistry.get(providerId);
    if (!adapter) {
      res.status(503).json({
        error: 'This provider is listed, but its provider adapter is not installed.',
      });
      return;
    }
    if (adapter.isConfigured && !adapter.isConfigured()) {
      const isGoogle =
        providerId === 'gmail' ||
        providerId === 'google-drive' ||
        providerId === 'google-calendar';
      res.status(503).json({
        error:
          providerId === 'shopify'
            ? 'Shopify setup is incomplete. Configure SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET, INTEGRATIONS_OAUTH_REDIRECT_URI, EXPERTOS_APP_URL, INTEGRATION_OAUTH_STATE_SECRET, and INTEGRATION_CREDENTIALS_KEY on the server.'
            : isGoogle
              ? `${provider.name} OAuth is not yet configured. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, INTEGRATIONS_OAUTH_REDIRECT_URI, EXPERTOS_APP_URL, INTEGRATION_OAUTH_STATE_SECRET, and INTEGRATION_CREDENTIALS_KEY in .env (with GOOGLE_OAUTH_PRODUCTION_APPROVED=false for local localhost:3000 testing).`
              : `${provider.name} requires server OAuth credentials and configuration before it can be connected.`,
      });
      return;
    }

    let providerData: Record<string, string> = {};
    try {
      providerData = adapter.validateConnectionInput?.(parsed.data) ?? {};
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Provider connection details are invalid.',
      });
      return;
    }

    try {
      const redirectUri = integrationOAuthRedirectUri(providerId);
      const stateSecret = getWorkspaceIntegrationSecret('INTEGRATION_OAUTH_STATE_SECRET');
      getWorkspaceIntegrationSecret('INTEGRATION_CREDENTIALS_KEY');
      if (!resolveOAuthUrls(process.env).appUrl) {
        throw Object.assign(new Error('Platform service is not configured (EXPERTOS_APP_URL).'), {
          statusCode: 503,
        });
      }

      const scopes = parsed.data.scopes.length ? parsed.data.scopes : [...adapter.requiredScopes];
      if (
        scopes.some((scope) => !adapter.allowedScopes.includes(scope)) ||
        adapter.requiredScopes.some((scope) => !scopes.includes(scope))
      ) {
        res.status(400).json({
          error: 'Requested permissions exceed or omit the provider adapter scope policy.',
        });
        return;
      }

      const dbSnapshot = readDb();
      let forceConsent = false;
      if (adapter.requiresRefreshToken) {
        const existingConn = (dbSnapshot.integrationConnections ?? []).find(
          (c) => c.orgId === orgId && c.providerId === providerId && c.status !== 'revoked'
        );
        if (existingConn) {
          const existingCred = (dbSnapshot.integrationCredentials ?? []).find(
            (c) => c.orgId === orgId && c.connectionId === existingConn.id
          );
          const hasNewScopes = scopes.some(
            (scope) => !(existingConn.grantedScopes ?? []).includes(scope)
          );
          forceConsent = !existingCred?.encryptedRefreshToken || hasNewScopes;
        } else {
          forceConsent = true;
        }
      }

      const nonce = crypto.randomUUID();
      const expiresAt = Math.floor(Date.now() / 1000) + 300;
      const codeVerifier = adapter.supportsPkce
        ? crypto.randomBytes(32).toString('base64url')
        : undefined;
      const payload = JSON.stringify({
        appMode: 'workspace',
        orgId,
        userId: user.id,
        providerId,
        scopes,
        redirectUri,
        nonce,
        codeVerifier,
        providerData,
        exp: expiresAt,
      });
      const state = signOAuthState(payload, stateSecret);
      const authorizationUrl = adapter.buildAuthorizationUrl({
        state,
        redirectUri,
        scopes,
        codeVerifier,
        forceConsent,
        providerData,
      });

      mutateDb((db) => {
        db.integrationOAuthStates ??= [];
        db.integrationActivityLogs ??= [];
        db.integrationOAuthStates.push({
          nonce,
          orgId,
          userId: user.id,
          providerId,
          expiresAt: new Date(expiresAt * 1000).toISOString(),
          consumedAt: null,
        });
        db.integrationActivityLogs.unshift({
          id: `inta_${crypto.randomUUID()}`,
          orgId,
          connectionId: null,
          providerId,
          actorUserId: user.id,
          action: 'authorization_started',
          outcome: 'success',
          summary: 'Administrator started provider authorization.',
          metadata: { requestedScopes: scopes },
          createdAt: new Date().toISOString(),
        });
        recordAuditEvent(db, {
          orgId,
          caseId: null,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'integration.authorization_started',
          summary: `Started ${provider.name} OAuth authorization.`,
        });
      });

      res.json({
        authorizationUrl,
        status: 'authorization_required',
        providerId,
        requestedScopes: scopes,
      });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        error: error instanceof Error ? error.message : 'Unable to start provider authorization.',
      });
    }
  }
);

workspaceRouter.get(
  '/integrations/gmail/messages',
  requireAuth,
  requireOrgMember,
  async (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const userId = req.authUser!.id;
    try {
      const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
        orgId,
        userId,
        'gmail',
        'preview its messages'
      );
      const fresh = await freshOAuthTokens({
        tenantConnectionKey: `${orgId}:${conn.id}`,
        tokens,
        adapter: googleGmailAdapter,
        persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
      });
      const messages = await googleGmailAdapter.getRecentMessageMetadata(fresh);
      res.json({ messages, contentIncluded: false, storedInExpertos: false });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        error: error instanceof Error ? error.message : 'Gmail headers could not be loaded.',
      });
    }
  }
);

workspaceRouter.get(
  '/integrations/:providerId/account',
  requireAuth,
  requireOrgMember,
  async (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const userId = req.authUser!.id;
    const providerId = String(req.params.providerId ?? '').trim();
    const provider = integrationProvider(providerId);
    if (!provider) {
      res.status(404).json({ error: 'Integration provider not found.' });
      return;
    }
    const adapter = connectorRegistry.get(providerId);
    if (!adapter?.getAccount) {
      res.status(501).json({ error: 'Account verification is not available for this provider.' });
      return;
    }

    try {
      const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
        orgId,
        userId,
        providerId,
        'verify it'
      );
      const providerData =
        providerId === 'shopify'
          ? { shop: normalizeShopifyDomain(String(conn.externalAccountRef ?? '')) }
          : undefined;
      const fresh = await freshOAuthTokens({
        tenantConnectionKey: `${orgId}:${conn.id}`,
        tokens,
        adapter,
        providerData,
        persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
      });
      try {
        const account = await adapter.getAccount(fresh, providerData);
        res.json({
          status: 'connected',
          account: { email: account.email ?? conn.externalAccountRef ?? null },
        });
      } catch (error) {
        const errStatus =
          typeof error === 'object' && error !== null && 'status' in error
            ? Number((error as { status: unknown }).status)
            : 0;
        if (errStatus === 401 || errStatus === 403) {
          mutateDb((db) => {
            const target = (db.integrationConnections ?? []).find(
              (c) => c.orgId === orgId && c.id === conn.id
            );
            if (target) {
              target.status = errStatus === 401 ? 'reauthorization_required' : 'degraded';
              target.lastErrorCode =
                errStatus === 401 ? 'provider_unauthorized' : 'provider_scope_denied';
              target.lastErrorAt = new Date().toISOString();
              target.updatedAt = target.lastErrorAt;
            }
          });
          res.status(errStatus === 401 ? 409 : 403).json({
            error:
              providerId === 'shopify'
                ? errStatus === 401
                  ? 'Shopify authorization has expired or was revoked. Reconnect this store.'
                  : 'Shopify denied account verification. Review granted scopes and customer-data approval.'
                : 'Provider authorization or permissions need attention.',
          });
          return;
        }
        throw error;
      }
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        error: error instanceof Error ? error.message : 'Unable to verify integration account.',
      });
    }
  }
);

workspaceRouter.get(
  '/integrations/:providerId/resources',
  requireAuth,
  requireOrgMember,
  async (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const userId = req.authUser!.id;
    const providerId = String(req.params.providerId ?? '').trim();
    const adapter = connectorRegistry.get(providerId);
    if (!adapter?.listResources) {
      res
        .status(501)
        .json({ error: 'Read-only resource preview is not enabled for this provider.' });
      return;
    }

    try {
      const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
        orgId,
        userId,
        providerId,
        'preview its resources'
      );
      const providerData =
        providerId === 'shopify'
          ? { shop: normalizeShopifyDomain(String(conn.externalAccountRef ?? '')) }
          : undefined;
      try {
        const fresh = await freshOAuthTokens({
          tenantConnectionKey: `${orgId}:${conn.id}`,
          tokens,
          adapter,
          providerData,
          persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
        });
        const resources = await adapter.listResources(fresh, providerData);
        res.json({ resources, contentIncluded: false, storedInExpertos: false });
      } catch (error) {
        const errStatus =
          typeof error === 'object' && error !== null && 'status' in error
            ? Number((error as { status: unknown }).status)
            : 0;
        if (errStatus === 401 || errStatus === 403) {
          mutateDb((db) => {
            const target = (db.integrationConnections ?? []).find(
              (c) => c.orgId === orgId && c.id === conn.id
            );
            if (target) {
              target.status = errStatus === 401 ? 'reauthorization_required' : 'degraded';
              target.lastErrorCode =
                errStatus === 401 ? 'provider_unauthorized' : 'provider_scope_denied';
              target.lastErrorAt = new Date().toISOString();
              target.updatedAt = target.lastErrorAt;
            }
          });
          res.status(errStatus === 401 ? 409 : 403).json({
            error:
              providerId === 'shopify'
                ? errStatus === 401
                  ? 'Shopify authorization expired or was revoked. Reconnect this store.'
                  : 'Shopify denied access. Review approved app scopes and customer-data permissions.'
                : 'Provider authorization or permissions need attention.',
          });
          return;
        }
        throw error;
      }
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        error: error instanceof Error ? error.message : 'Provider data could not be loaded.',
      });
    }
  }
);

workspaceRouter.delete(
  '/integrations/:providerId',
  requireAuth,
  requireOrgMember,
  requireRole(['admin']),
  async (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const providerId = String(req.params.providerId ?? '').trim();
    const provider = integrationProvider(providerId);
    if (!provider) {
      res.status(404).json({ error: 'Integration provider not found.' });
      return;
    }

    const db = readDb();
    const conn = (db.integrationConnections ?? []).find(
      (c) => c.orgId === orgId && c.providerId === providerId && c.status !== 'revoked'
    );
    if (!conn) {
      res.json({ disconnected: false, status: 'not_connected' });
      return;
    }

    const adapter = connectorRegistry.get(providerId);
    if (!adapter) {
      res.status(503).json({
        error:
          'Remote revocation is unavailable until this provider adapter is enabled. No connection state was changed.',
      });
      return;
    }

    try {
      const cred = (db.integrationCredentials ?? []).find(
        (c) => c.orgId === orgId && c.connectionId === conn.id
      );
      if (!cred) {
        res.status(503).json({
          error:
            'Encrypted provider credentials are unavailable; remote revocation could not be confirmed.',
        });
        return;
      }

      const credKey = getWorkspaceIntegrationSecret('INTEGRATION_CREDENTIALS_KEY');
      const access = cred.encryptedAccessToken
        ? decryptIntegrationSecret(JSON.parse(cred.encryptedAccessToken), credKey)
        : '';
      const refresh = cred.encryptedRefreshToken
        ? decryptIntegrationSecret(JSON.parse(cred.encryptedRefreshToken), credKey)
        : undefined;
      const providerData =
        providerId === 'shopify'
          ? { shop: normalizeShopifyDomain(String(conn.externalAccountRef ?? '')) }
          : undefined;
      const revocationResult = await adapter.revoke(
        { accessToken: access, refreshToken: refresh, scopes: conn.grantedScopes ?? [] },
        providerData
      );
      const remoteRevocationConfirmed = revocationResult !== false;

      const googleProviderIds = ['gmail', 'google-drive', 'google-calendar'];
      let affectedProviders: string[] | undefined;

      mutateDb((mutableDb) => {
        mutableDb.integrationConnections ??= [];
        mutableDb.integrationCredentials ??= [];
        mutableDb.integrationActivityLogs ??= [];
        const now = new Date().toISOString();

        const targets = googleProviderIds.includes(providerId)
          ? (() => {
              const accountRef = String(conn.externalAccountRef ?? '').trim().toLowerCase();
              const siblingIds = accountRef
                ? mutableDb.integrationConnections
                    .filter(
                      (c) =>
                        c.orgId === orgId &&
                        googleProviderIds.includes(c.providerId) &&
                        c.status !== 'revoked' &&
                        String(c.externalAccountRef ?? '').trim().toLowerCase() === accountRef
                    )
                    .map((c) => c.providerId)
                : [];
              if (!siblingIds.includes(providerId)) siblingIds.push(providerId);
              affectedProviders = siblingIds;
              return siblingIds;
            })()
          : [providerId];

        for (const targetProviderId of targets) {
          const targetConn = mutableDb.integrationConnections.find(
            (c) => c.orgId === orgId && c.providerId === targetProviderId && c.status !== 'revoked'
          );
          if (targetConn) {
            targetConn.status = 'revoked';
            targetConn.updatedAt = now;
            mutableDb.integrationCredentials = mutableDb.integrationCredentials.filter(
              (c) => !(c.orgId === orgId && c.connectionId === targetConn.id)
            );
            mutableDb.integrationActivityLogs.unshift({
              id: `inta_${crypto.randomUUID()}`,
              orgId,
              connectionId: targetConn.id,
              providerId: targetProviderId,
              actorUserId: user.id,
              action: 'disconnected',
              outcome: 'success',
              summary: remoteRevocationConfirmed
                ? 'Provider access revoked and local encrypted credentials deleted.'
                : 'Local encrypted credentials deleted; provider uninstall confirmation pending webhook.',
              createdAt: now,
            });
          }
        }

        recordAuditEvent(mutableDb, {
          orgId,
          caseId: null,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'integration.disconnected',
          summary: `Disconnected ${targets.join(', ')} from organization.`,
        });
      });

      res.json({
        disconnected: true,
        status: 'disconnected',
        remoteRevocationConfirmed,
        ...(affectedProviders ? { affectedProviders } : {}),
      });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        error: error instanceof Error ? error.message : 'Disconnect could not be confirmed.',
      });
    }
  }
);

// ========================
// CASES
// ========================
workspaceRouter.get('/cases', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const industryFilter = req.query.industry as IndustryId | undefined;
  const db = readDb();

  let cases = db.cases.filter((c) => c.orgId === orgId);
  if (industryFilter && VALID_INDUSTRIES.includes(industryFilter)) {
    cases = cases.filter((c) => c.industry === industryFilter);
  }
  res.json({ cases });
});

workspaceRouter.post('/cases', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const {
    title,
    industry,
    workflowType,
    priority,
    dueDate,
    counterpartyName,
    jurisdiction,
    summary,
    assignedUserId,
  } = req.body as {
    title?: string;
    industry?: IndustryId;
    workflowType?: string;
    priority?: PriorityLevel;
    dueDate?: string;
    counterpartyName?: string;
    jurisdiction?: string;
    summary?: string;
    assignedUserId?: string | null;
  };

  if (!title || !industry || !VALID_INDUSTRIES.includes(industry)) {
    res.status(400).json({ error: 'Case title and valid industry are required.' });
    return;
  }

  const created = mutateDb((db) => {
    const now = new Date().toISOString();
    const orgCasesCount = db.cases.filter((c) => c.orgId === orgId).length + 1;
    const prefix = industry.slice(0, 3).toUpperCase();
    const referenceCode = `${prefix}-${String(orgCasesCount).padStart(4, '0')}`;

    const assignee = assignedUserId
      ? db.users.find((u) => u.id === assignedUserId)
      : db.users.find((u) => u.id === user.id);

    const newCase: CaseRecord = {
      id: `case_${crypto.randomUUID()}`,
      orgId,
      referenceCode,
      title: title.trim().slice(0, 180),
      industry,
      workflowType: (workflowType || INDUSTRY_DEFINITIONS[industry].workflows[0]).trim(),
      status: 'intake',
      priority: priority || 'medium',
      assignedUserId: assignee ? assignee.id : user.id,
      assignedUserName: assignee ? assignee.fullName : user.fullName,
      dueDate: dueDate || null,
      counterpartyName: (counterpartyName || 'Unassigned Counterparty').trim().slice(0, 140),
      jurisdiction: (jurisdiction || 'United States').trim().slice(0, 80),
      summary: (summary || '').trim(),
      isSyntheticEvaluation: false,
      validationResults: [],
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    };

    newCase.validationResults = runDeterministicValidations(newCase, []);
    db.cases.unshift(newCase);

    recordAuditEvent(db, {
      orgId,
      caseId: newCase.id,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'case.created',
      summary: `Opened case ${newCase.referenceCode} (${newCase.industry}) — ${newCase.title}.`,
    });

    return newCase;
  });

  res.status(201).json({ caseRecord: created });
});

workspaceRouter.get('/cases/:caseId', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const { caseId } = req.params;
  const db = readDb();

  const caseRecord = db.cases.find((c) => c.id === caseId && c.orgId === orgId);
  if (!caseRecord) {
    res.status(404).json({ error: 'Case not found in active organization.' });
    return;
  }

  const documents = db.documents.filter((d) => d.orgId === orgId && d.caseId === caseId);
  const tasks = db.tasks.filter((t) => t.orgId === orgId && t.caseId === caseId);
  const approvals = db.approvals.filter((a) => a.orgId === orgId && a.caseId === caseId);
  const messages = db.aiMessages.filter((m) => m.orgId === orgId && m.caseId === caseId);
  const auditEvents = db.auditEvents.filter((e) => e.orgId === orgId && e.caseId === caseId);

  res.json({ caseRecord, documents, tasks, approvals, messages, auditEvents });
});

workspaceRouter.patch('/cases/:caseId', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const { caseId } = req.params;
  const { status, priority, assignedUserId, summary, dueDate } = req.body as {
    status?: CaseStatus;
    priority?: PriorityLevel;
    assignedUserId?: string | null;
    summary?: string;
    dueDate?: string | null;
  };

  // Prevent non-reviewers from manually flipping a case straight to "approved"
  if (status === 'approved' && !['admin', 'supervisor', 'specialist'].includes(req.activeOrgRole!)) {
    res.status(403).json({
      error: 'Regulated case approval requires a Supervisor, Specialist, or Admin through the Human Review Queue.',
    });
    return;
  }

  const updated = mutateDb((db) => {
    const c = db.cases.find((item) => item.id === caseId && item.orgId === orgId);
    if (!c) return null;

    if (status) c.status = status;
    if (priority) c.priority = priority;
    if (typeof summary === 'string') c.summary = summary.trim();
    if (dueDate !== undefined) c.dueDate = dueDate;
    if (assignedUserId !== undefined) {
      if (assignedUserId === null) {
        c.assignedUserId = null;
        c.assignedUserName = null;
      } else {
        const assignee = db.users.find((u) => u.id === assignedUserId);
        if (assignee) {
          c.assignedUserId = assignee.id;
          c.assignedUserName = assignee.fullName;
        }
      }
    }

    const docs = db.documents.filter((d) => d.orgId === orgId && d.caseId === caseId);
    c.validationResults = runDeterministicValidations(c, docs);
    c.updatedAt = new Date().toISOString();

    recordAuditEvent(db, {
      orgId,
      caseId: c.id,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'case.updated',
      summary: `Updated case ${c.referenceCode} (status: ${c.status}, priority: ${c.priority}).`,
    });

    return c;
  });

  if (!updated) {
    res.status(404).json({ error: 'Case not found.' });
    return;
  }

  if (status) {
    void maybeRunBackgroundCaseHook({
      orgId,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      caseRecord: updated,
      triggerType: status === 'exception_flagged' ? 'missing_document' : 'case_update',
    });
  }

  res.json({ caseRecord: updated });
});

workspaceRouter.post('/cases/:caseId/validate', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const { caseId } = req.params;

  const updated = mutateDb((db) => {
    const c = db.cases.find((item) => item.id === caseId && item.orgId === orgId);
    if (!c) return null;
    const docs = db.documents.filter((d) => d.orgId === orgId && d.caseId === caseId);
    c.validationResults = runDeterministicValidations(c, docs);
    if (c.validationResults.some((v) => v.severity === 'fail') && c.status === 'intake') {
      c.status = 'exception_flagged';
    }
    c.updatedAt = new Date().toISOString();

    recordAuditEvent(db, {
      orgId,
      caseId: c.id,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'validation.executed',
      summary: `Ran ${c.validationResults.length} deterministic validation checks on ${c.referenceCode}.`,
    });

    return c;
  });

  if (!updated) {
    res.status(404).json({ error: 'Case not found.' });
    return;
  }

  if (updated.validationResults.some((v) => v.severity === 'fail')) {
    void maybeRunBackgroundCaseHook({
      orgId,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      caseRecord: updated,
      triggerType: 'missing_document',
    });
  }

  res.json({ caseRecord: updated });
});

// ========================
// DOCUMENTS
// ========================
workspaceRouter.get('/documents', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const db = readDb();
  const documents = db.documents.filter((d) => d.orgId === orgId);
  res.json({ documents });
});

workspaceRouter.post('/documents', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const {
    fileName,
    mimeType,
    contentBase64,
    industry,
    caseId,
    classification,
    autoExtract,
  } = req.body as {
    fileName?: string;
    mimeType?: string;
    contentBase64?: string;
    industry?: IndustryId;
    caseId?: string | null;
    classification?: string;
    autoExtract?: boolean;
  };

  if (!fileName || !contentBase64 || !industry || !VALID_INDUSTRIES.includes(industry)) {
    res.status(400).json({ error: 'fileName, contentBase64, and valid industry are required.' });
    return;
  }

  const buffer = Buffer.from(contentBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
    res.status(400).json({ error: 'File must be between 1 byte and 15 MB.' });
    return;
  }

  const safeMime = mimeType || 'application/octet-stream';
  const kind = inferDocKind(safeMime, fileName);
  const storageFileName = saveUploadedFile(orgId, fileName, buffer);

  const createdDoc = mutateDb((db) => {
    if (caseId) {
      const targetCase = db.cases.find((c) => c.id === caseId && c.orgId === orgId);
      if (!targetCase) {
        throw new Error('Target case not found in this organization.');
      }
    }

    const now = new Date().toISOString();
    const docRecord: DocumentRecord = {
      id: `doc_${crypto.randomUUID()}`,
      orgId,
      caseId: caseId || null,
      industry,
      fileName: fileName.trim().slice(0, 180),
      mimeType: safeMime,
      kind,
      sizeBytes: buffer.length,
      classification: (classification || 'Pending Classification').trim(),
      extractionStatus: 'pending',
      extractedFacts: [],
      storageFileName,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedAt: now,
      history: [
        {
          id: `dh_${crypto.randomUUID()}`,
          timestamp: now,
          actorName: user.fullName,
          action: 'Uploaded',
          detail: `Uploaded ${fileName} (${buffer.length} bytes) to ${industry} workspace.`,
        },
      ],
    };

    db.documents.unshift(docRecord);

    if (caseId) {
      const targetCase = db.cases.find((c) => c.id === caseId && c.orgId === orgId);
      if (targetCase) {
        const caseDocs = db.documents.filter((d) => d.orgId === orgId && d.caseId === caseId);
        targetCase.validationResults = runDeterministicValidations(targetCase, caseDocs);
        targetCase.updatedAt = now;
      }
    }

    recordAuditEvent(db, {
      orgId,
      caseId: caseId || null,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'document.uploaded',
      summary: `Uploaded "${docRecord.fileName}" (${docRecord.kind}).`,
    });

    return docRecord;
  });

  if (!autoExtract) {
    res.status(201).json({ document: createdDoc });
    return;
  }

  // Trigger AI extraction asynchronously or synchronously? Let's run synchronously and propagate any real Gemini API error cleanly while preserving the uploaded document!
  extractDocumentWithAI({
    industry,
    fileName: createdDoc.fileName,
    mimeType: createdDoc.mimeType,
    fileBuffer: buffer,
  })
    .then((extraction) => {
      const updatedDoc = mutateDb((db) => {
        const doc = db.documents.find((d) => d.id === createdDoc.id && d.orgId === orgId)!;
        const now = new Date().toISOString();
        doc.classification =
          classification && classification !== 'Pending Classification'
            ? classification
            : extraction.classification;
        doc.summary = extraction.summary;
        doc.extractionStatus = 'extracted';
        doc.extractionError = undefined;
        doc.extractedFacts = extraction.facts.map((f) => ({
          id: `fact_${crypto.randomUUID()}`,
          fieldKey: f.fieldKey,
          fieldLabel: f.fieldLabel,
          value: f.value,
          numericValue: f.numericValue,
          unit: f.unit,
          sourceDocumentId: doc.id,
          sourceDocumentName: doc.fileName,
          sourceLocation: f.sourceLocation,
          confidence: f.confidence,
        }));
        doc.history.unshift({
          id: `dh_${crypto.randomUUID()}`,
          timestamp: now,
          actorName: 'EXPERTOS Document Intelligence',
          action: 'Extracted',
          detail: `Extracted ${doc.extractedFacts.length} structured facts (${doc.classification}).`,
        });

        if (doc.caseId) {
          const targetCase = db.cases.find((c) => c.id === doc.caseId && c.orgId === orgId);
          if (targetCase) {
            const caseDocs = db.documents.filter((d) => d.orgId === orgId && d.caseId === doc.caseId);
            targetCase.validationResults = runDeterministicValidations(targetCase, caseDocs);
            if (targetCase.validationResults.some((v) => v.severity === 'fail')) {
              targetCase.status = 'exception_flagged';
            } else if (targetCase.status === 'intake') {
              targetCase.status = 'in_review';
            }
            targetCase.updatedAt = now;
          }
        }

        recordAuditEvent(db, {
          orgId,
          caseId: doc.caseId,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'document.extracted',
          summary: `AI extracted ${doc.extractedFacts.length} facts from "${doc.fileName}".`,
        });

        return doc;
      });
      res.status(201).json({ document: updatedDoc });
    })
    .catch((err) => {
      const errMessage = err instanceof Error ? err.message : 'Document extraction failed.';
      const failedDoc = mutateDb((db) => {
        const doc = db.documents.find((d) => d.id === createdDoc.id && d.orgId === orgId)!;
        doc.extractionStatus = 'failed';
        doc.extractionError = errMessage;
        doc.history.unshift({
          id: `dh_${crypto.randomUUID()}`,
          timestamp: new Date().toISOString(),
          actorName: 'EXPERTOS Document Intelligence',
          action: 'Extraction Error',
          detail: errMessage,
        });
        return doc;
      });
      res.status(201).json({ document: failedDoc, extractionWarning: errMessage });
    });
});

workspaceRouter.post('/documents/:docId/extract', requireAuth, requireOrgMember, async (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const { docId } = req.params;
  const db = readDb();

  const doc = db.documents.find((d) => d.id === docId && d.orgId === orgId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  try {
    const buffer = readUploadedFile(doc.storageFileName);
    const extraction = await extractDocumentWithAI({
      industry: doc.industry,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      fileBuffer: buffer,
    });

    const updated = mutateDb((mutableDb) => {
      const target = mutableDb.documents.find((d) => d.id === docId && d.orgId === orgId)!;
      const now = new Date().toISOString();
      target.classification = extraction.classification;
      target.summary = extraction.summary;
      target.extractionStatus = 'extracted';
      target.extractionError = undefined;
      target.extractedFacts = extraction.facts.map((f) => ({
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: f.fieldKey,
        fieldLabel: f.fieldLabel,
        value: f.value,
        numericValue: f.numericValue,
        unit: f.unit,
        sourceDocumentId: target.id,
        sourceDocumentName: target.fileName,
        sourceLocation: f.sourceLocation,
        confidence: f.confidence,
      }));
      target.history.unshift({
        id: `dh_${crypto.randomUUID()}`,
        timestamp: now,
        actorName: user.fullName,
        action: 'Re-Extracted',
        detail: `Extracted ${target.extractedFacts.length} structured facts.`,
      });

      let updatedCase: CaseRecord | null = null;
      if (target.caseId) {
        const c = mutableDb.cases.find((item) => item.id === target.caseId && item.orgId === orgId);
        if (c) {
          const caseDocs = mutableDb.documents.filter((d) => d.orgId === orgId && d.caseId === c.id);
          c.validationResults = runDeterministicValidations(c, caseDocs);
          c.updatedAt = now;
          updatedCase = c;
        }
      }

      recordAuditEvent(mutableDb, {
        orgId,
        caseId: target.caseId,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: req.activeOrgRole!,
        eventType: 'document.extracted',
        summary: `Extracted ${target.extractedFacts.length} facts from "${target.fileName}".`,
      });

      return { document: target, caseRecord: updatedCase };
    });

    res.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Extraction failed.';
    const statusCode = (err as { statusCode?: number }).statusCode || 500;
    mutateDb((mutableDb) => {
      const target = mutableDb.documents.find((d) => d.id === docId && d.orgId === orgId);
      if (target) {
        target.extractionStatus = 'failed';
        target.extractionError = message;
      }
    });
    res.status(statusCode).json({ error: message });
  }
});

workspaceRouter.get('/documents/:docId/content', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const { docId } = req.params;
  const db = readDb();

  const doc = db.documents.find((d) => d.id === docId && d.orgId === orgId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  try {
    const buffer = readUploadedFile(doc.storageFileName);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${doc.fileName.replace(/"/g, '')}"`);
    res.send(buffer);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'File not accessible.' });
  }
});

// ========================
// TASKS
// ========================
workspaceRouter.get('/tasks', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const db = readDb();
  const tasks = db.tasks.filter((t) => t.orgId === orgId);
  res.json({ tasks });
});

workspaceRouter.post('/tasks', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const {
    caseId,
    industry,
    title,
    description,
    priority,
    assignedUserId,
    dueDate,
    associatedDocumentIds,
    aiRecommendation,
    requiresHumanApproval,
  } = req.body as {
    caseId?: string | null;
    industry?: IndustryId;
    title?: string;
    description?: string;
    priority?: PriorityLevel;
    assignedUserId?: string | null;
    dueDate?: string | null;
    associatedDocumentIds?: string[];
    aiRecommendation?: string | null;
    requiresHumanApproval?: boolean;
  };

  if (!title || !industry || !VALID_INDUSTRIES.includes(industry)) {
    res.status(400).json({ error: 'Task title and valid industry are required.' });
    return;
  }

  const created = mutateDb((db) => {
    const now = new Date().toISOString();
    const linkedCase = caseId ? db.cases.find((c) => c.id === caseId && c.orgId === orgId) : null;
    const assignee = assignedUserId ? db.users.find((u) => u.id === assignedUserId) : null;

    const task = {
      id: `tsk_${crypto.randomUUID()}`,
      orgId,
      caseId: linkedCase ? linkedCase.id : null,
      caseReferenceCode: linkedCase ? linkedCase.referenceCode : null,
      industry,
      title: title.trim().slice(0, 180),
      description: (description || '').trim(),
      status: 'todo' as TaskStatus,
      priority: priority || 'medium',
      assignedUserId: assignee ? assignee.id : null,
      assignedUserName: assignee ? assignee.fullName : null,
      dueDate: dueDate || null,
      associatedDocumentIds: Array.isArray(associatedDocumentIds) ? associatedDocumentIds : [],
      aiRecommendation: aiRecommendation || null,
      requiresHumanApproval: Boolean(requiresHumanApproval),
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    };

    db.tasks.unshift(task);
    recordAuditEvent(db, {
      orgId,
      caseId: task.caseId,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'task.created',
      summary: `Created task "${task.title}"${assignee ? ` assigned to ${assignee.fullName}` : ''}.`,
    });

    return task;
  });

  res.status(201).json({ task: created });
});

workspaceRouter.patch('/tasks/:taskId', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const { taskId } = req.params;
  const { status, priority, assignedUserId, dueDate } = req.body as {
    status?: TaskStatus;
    priority?: PriorityLevel;
    assignedUserId?: string | null;
    dueDate?: string | null;
  };

  const updated = mutateDb((db) => {
    const task = db.tasks.find((t) => t.id === taskId && t.orgId === orgId);
    if (!task) return null;

    if (status) task.status = status;
    if (priority) task.priority = priority;
    if (dueDate !== undefined) task.dueDate = dueDate;
    if (assignedUserId !== undefined) {
      if (assignedUserId === null) {
        task.assignedUserId = null;
        task.assignedUserName = null;
      } else {
        const assignee = db.users.find((u) => u.id === assignedUserId);
        if (assignee) {
          task.assignedUserId = assignee.id;
          task.assignedUserName = assignee.fullName;
        }
      }
    }
    task.updatedAt = new Date().toISOString();

    recordAuditEvent(db, {
      orgId,
      caseId: task.caseId,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'task.updated',
      summary: `Updated task "${task.title}" status to ${task.status}.`,
    });

    return task;
  });

  if (!updated) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  res.json({ task: updated });
});

// ========================
// AI EXPERT WORKSPACE
// ========================
workspaceRouter.get('/ai/messages/:caseId', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const { caseId } = req.params;
  const db = readDb();
  const messages = db.aiMessages.filter((m) => m.orgId === orgId && m.caseId === caseId);
  res.json({ messages });
});

workspaceRouter.post('/ai/chat', requireAuth, requireOrgMember, async (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const { caseId, prompt } = req.body as { caseId?: string; prompt?: string };

  if (!caseId || !prompt || !prompt.trim()) {
    res.status(400).json({ error: 'caseId and prompt are required.' });
    return;
  }

  const db = readDb();
  const caseRecord = db.cases.find((c) => c.id === caseId && c.orgId === orgId);
  if (!caseRecord) {
    res.status(404).json({ error: 'Case not found in active organization.' });
    return;
  }

  const documents = db.documents.filter((d) => d.orgId === orgId && d.caseId === caseId);
  const knowledgeArticles = db.knowledgeArticles.filter(
    (k) => k.orgId === orgId && k.industry === caseRecord.industry && k.status === 'approved'
  );
  const history = db.aiMessages
    .filter((m) => m.orgId === orgId && m.caseId === caseId)
    .map((m) => ({ role: m.role, content: m.content }));

  try {
    const guidance = await runExpertGuidance({
      industry: caseRecord.industry,
      caseTitle: caseRecord.title,
      caseSummary: caseRecord.summary,
      jurisdiction: caseRecord.jurisdiction,
      userPrompt: prompt.trim(),
      documents,
      validations: caseRecord.validationResults,
      knowledgeArticles,
      conversationHistory: history,
    });

    const saved = mutateDb((mutableDb) => {
      const now = new Date().toISOString();
      const userMsg = {
        id: `msg_${crypto.randomUUID()}`,
        orgId,
        caseId,
        role: 'user' as const,
        authorName: user.fullName,
        content: prompt.trim(),
        createdAt: now,
      };
      const aiMsg = {
        id: `msg_${crypto.randomUUID()}`,
        orgId,
        caseId,
        role: 'expert_ai' as const,
        authorName: 'EXPERTOS Guidance Engine',
        content: guidance.answer,
        createdAt: new Date(Date.now() + 1).toISOString(),
        confidence: guidance.confidence,
        uncertaintyNote: guidance.uncertaintyNote,
        evidenceReferences: guidance.evidenceReferences,
        recommendedActions: guidance.recommendedActions,
        requiresHumanReview: guidance.requiresHumanReview,
        regulatedBoundaryNotice: guidance.regulatedBoundaryNotice,
        modelUsed: guidance.modelUsed,
        structuredOutput: guidance.structuredOutput,
      };

      mutableDb.aiMessages.push(userMsg, aiMsg);
      recordAuditEvent(mutableDb, {
        orgId,
        caseId,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: req.activeOrgRole!,
        eventType: 'ai.guidance_generated',
        summary: `Requested AI guidance on ${caseRecord.referenceCode} (confidence: ${guidance.confidence}, status: ${guidance.structuredOutput.status}).`,
      });

      return { userMessage: userMsg, assistantMessage: aiMsg };
    });

    res.json(saved);
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode || 500;
    const message = err instanceof Error ? err.message : 'AI expert guidance call failed.';
    res.status(statusCode).json({ error: message });
  }
});

workspaceRouter.get('/ai/intelligence-spec', requireAuth, (_req, res) => {
  res.json({
    sharedCorePrompt: SHARED_CORE_SYSTEM_PROMPT,
    industryConfigs: INDUSTRY_EXPERT_CONFIGS,
    responseSchema: COMMON_OUTPUT_RESPONSE_SCHEMA,
    testCatalog: INTELLIGENCE_TEST_SUITE.map((t) => ({
      id: t.id,
      industry: t.industry,
      category: t.category,
      title: t.title,
      expectations: {
        allowedStatuses: t.expectations.allowedStatuses,
        mustRequireHumanReview: t.expectations.mustRequireHumanReview,
      },
    })),
  });
});

workspaceRouter.post(
  '/ai/run-test-suite',
  requireAuth,
  requireOrgMember,
  requireRole(['admin', 'supervisor']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { industry, limit } = (req.body || {}) as {
        industry?: ContractIndustry;
        limit?: number;
      };
      const summary = await runIntelligenceTestSuite({
        industryFilter: industry,
        limit,
      });
      res.json({ summary });
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode || 500;
      res.status(statusCode).json({
        error: err instanceof Error ? err.message : 'Test suite execution failed.',
      });
    }
  }
);

// ========================
// HUMAN APPROVAL QUEUE
// ========================
workspaceRouter.get('/approvals', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const db = readDb();
  const approvals = db.approvals.filter((a) => a.orgId === orgId);
  res.json({ approvals });
});

workspaceRouter.post('/approvals', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const {
    caseId,
    actionType,
    aiSummary,
    proposedResolution,
    confidence,
    evidenceCitations,
  } = req.body as {
    caseId?: string;
    actionType?: string;
    aiSummary?: string;
    proposedResolution?: string;
    confidence?: 'high' | 'moderate' | 'low';
    evidenceCitations?: string[];
  };

  if (!caseId || !actionType || !proposedResolution) {
    res.status(400).json({ error: 'caseId, actionType, and proposedResolution are required.' });
    return;
  }

  const created = mutateDb((db) => {
    const c = db.cases.find((item) => item.id === caseId && item.orgId === orgId);
    if (!c) return null;

    const now = new Date().toISOString();
    const industryDef = INDUSTRY_DEFINITIONS[c.industry];

    const approval = {
      id: `apr_${crypto.randomUUID()}`,
      orgId,
      caseId: c.id,
      caseReferenceCode: c.referenceCode,
      caseTitle: c.title,
      industry: c.industry,
      actionType: actionType.trim(),
      regulatedDomainBoundary: industryDef.humanControlBoundary,
      requestedByUserId: user.id,
      requestedByName: user.fullName,
      requestedAt: now,
      aiSummary: (aiSummary || c.summary || 'Operator escalation for human review.').trim(),
      proposedResolution: proposedResolution.trim(),
      confidence: confidence || 'moderate',
      evidenceCitations: Array.isArray(evidenceCitations) ? evidenceCitations : [],
      validationSnapshot: c.validationResults,
      status: 'pending' as ApprovalStatus,
      reviewedByUserId: null,
      reviewedByName: null,
      reviewedByRole: null,
      reviewedAt: null,
      decisionRationale: null,
      correctedResolution: null,
    };

    db.approvals.unshift(approval);
    c.status = 'awaiting_approval';
    c.updatedAt = now;

    recordAuditEvent(db, {
      orgId,
      caseId: c.id,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'approval.requested',
      summary: `Escalated ${c.referenceCode} for human approval: ${approval.actionType}.`,
    });

    return approval;
  });

  if (!created) {
    res.status(404).json({ error: 'Case not found.' });
    return;
  }

  res.status(201).json({ approval: created });
});

workspaceRouter.post(
  '/approvals/:approvalId/decide',
  requireAuth,
  requireOrgMember,
  requireRole(['admin', 'supervisor', 'specialist']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const { approvalId } = req.params;
    const { decision, rationale, correctedResolution } = req.body as {
      decision?: 'approved' | 'approved_with_edits' | 'rejected';
      rationale?: string;
      correctedResolution?: string;
    };

    if (!decision || !['approved', 'approved_with_edits', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'Valid decision (approved, approved_with_edits, rejected) is required.' });
      return;
    }

    if (!rationale || rationale.trim().length < 5) {
      res.status(400).json({ error: 'A written decision rationale is mandatory for auditability.' });
      return;
    }

    const result = mutateDb((db) => {
      const approval = db.approvals.find((a) => a.id === approvalId && a.orgId === orgId);
      if (!approval) return null;

      const now = new Date().toISOString();
      approval.status = decision;
      approval.reviewedByUserId = user.id;
      approval.reviewedByName = user.fullName;
      approval.reviewedByRole = req.activeOrgRole!;
      approval.reviewedAt = now;
      approval.decisionRationale = rationale.trim();
      approval.correctedResolution = correctedResolution ? correctedResolution.trim() : null;

      const linkedCase = db.cases.find((c) => c.id === approval.caseId && c.orgId === orgId);
      if (linkedCase) {
        linkedCase.status = decision === 'rejected' ? 'exception_flagged' : 'approved';
        linkedCase.updatedAt = now;
      }

      // Continuous improvement loop: corrections create structured evaluation test cases
      let createdEvaluation = null;
      if (decision === 'approved_with_edits' || decision === 'rejected') {
        createdEvaluation = {
          id: `eval_${crypto.randomUUID()}`,
          orgId,
          industry: approval.industry,
          sourceApprovalId: approval.id,
          scenarioTitle: `${approval.caseReferenceCode}: ${approval.actionType}`,
          expectedOutcome:
            correctedResolution?.trim() || 'Rejected proposed resolution; see reviewer rationale.',
          aiOriginalProposal: approval.proposedResolution,
          humanCorrection:
            correctedResolution?.trim() || `Rejected (${rationale.trim()})`,
          reviewerReason: rationale.trim(),
          status: 'active_regression' as const,
          createdAt: now,
        };
        db.evaluationCases.unshift(createdEvaluation);
      }

      recordAuditEvent(db, {
        orgId,
        caseId: approval.caseId,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: req.activeOrgRole!,
        eventType: 'approval.decided',
        summary: `${user.fullName} (${req.activeOrgRole}) marked ${approval.caseReferenceCode} as "${decision}".`,
      });

      return { approval, createdEvaluation };
    });

    if (!result) {
      res.status(404).json({ error: 'Approval item not found.' });
      return;
    }

    res.json(result);
  }
);

// ========================
// KNOWLEDGE & EVALUATIONS
// ========================
workspaceRouter.get('/knowledge', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const db = readDb();
  const articles = db.knowledgeArticles.filter((k) => k.orgId === orgId);
  const evaluations = db.evaluationCases.filter((e) => e.orgId === orgId);
  res.json({ articles, evaluations });
});

workspaceRouter.post('/knowledge', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const user = req.authUser!;
  const { industry, title, category, jurisdiction, content, sourceReference, status } = req.body as {
    industry?: IndustryId;
    title?: string;
    category?: KnowledgeArticle['category'];
    jurisdiction?: string;
    content?: string;
    sourceReference?: string;
    status?: KnowledgeArticle['status'];
  };

  if (!industry || !VALID_INDUSTRIES.includes(industry) || !title || !content) {
    res.status(400).json({ error: 'Industry, title, and content are required.' });
    return;
  }

  const canApprove = ['admin', 'supervisor', 'specialist'].includes(req.activeOrgRole!);
  const finalStatus: KnowledgeArticle['status'] =
    status === 'approved' && canApprove ? 'approved' : 'draft';

  const article = mutateDb((db) => {
    const now = new Date().toISOString();
    const record: KnowledgeArticle = {
      id: `kn_${crypto.randomUUID()}`,
      orgId,
      industry,
      title: title.trim().slice(0, 180),
      category: category || 'sop',
      jurisdiction: (jurisdiction || 'Global').trim(),
      version: '1.0',
      status: finalStatus,
      content: content.trim(),
      sourceReference: (sourceReference || 'Internal Organization Policy').trim(),
      approvedByName: finalStatus === 'approved' ? user.fullName : null,
      updatedAt: now,
    };
    db.knowledgeArticles.unshift(record);

    recordAuditEvent(db, {
      orgId,
      caseId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: req.activeOrgRole!,
      eventType: 'knowledge.created',
      summary: `Added knowledge article "${record.title}" (${record.status}).`,
    });

    return record;
  });

  res.status(201).json({ article });
});

workspaceRouter.patch(
  '/knowledge/:articleId',
  requireAuth,
  requireOrgMember,
  requireRole(['admin', 'supervisor', 'specialist']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const { articleId } = req.params;
    const { status } = req.body as { status?: KnowledgeArticle['status'] };

    if (!status || !['draft', 'approved', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Valid status is required.' });
      return;
    }

    const updated = mutateDb((db) => {
      const article = db.knowledgeArticles.find((a) => a.id === articleId && a.orgId === orgId);
      if (!article) return null;
      article.status = status;
      if (status === 'approved') {
        article.approvedByName = user.fullName;
      }
      article.updatedAt = new Date().toISOString();

      recordAuditEvent(db, {
        orgId,
        caseId: null,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: req.activeOrgRole!,
        eventType: 'knowledge.status_updated',
        summary: `Changed "${article.title}" status to ${status}.`,
      });

      return article;
    });

    if (!updated) {
      res.status(404).json({ error: 'Knowledge article not found.' });
      return;
    }

    res.json({ article: updated });
  }
);

workspaceRouter.post(
  '/knowledge/synthetic-pack',
  requireAuth,
  requireOrgMember,
  requireRole(['admin', 'supervisor']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;

    const pack = buildSyntheticEvaluationPack(orgId, user.id, user.fullName);

    mutateDb((db) => {
      db.cases.unshift(...pack.cases);
      db.documents.unshift(...pack.documents);
      db.knowledgeArticles.unshift(...pack.knowledgeArticles);

      recordAuditEvent(db, {
        orgId,
        caseId: pack.cases[0].id,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: req.activeOrgRole!,
        eventType: 'evaluation.synthetic_pack_loaded',
        summary: 'Explicitly imported Synthetic Evaluation Test Pack (SYNTH-TRD-001) for rule testing.',
      });
    });

    res.status(201).json({
      importedCases: pack.cases.length,
      importedDocuments: pack.documents.length,
      importedArticles: pack.knowledgeArticles.length,
    });
  }
);

// ========================
// ANALYTICS & AUDIT
// ========================
workspaceRouter.get('/analytics', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const db = readDb();

  const cases = db.cases.filter((c) => c.orgId === orgId);
  const documents = db.documents.filter((d) => d.orgId === orgId);
  const tasks = db.tasks.filter((t) => t.orgId === orgId);
  const approvals = db.approvals.filter((a) => a.orgId === orgId);
  const evaluations = db.evaluationCases.filter((e) => e.orgId === orgId);
  const auditEvents = db.auditEvents.filter((e) => e.orgId === orgId).slice(0, 60);

  const allValidations = cases.flatMap((c) => c.validationResults);
  const passCount = allValidations.filter((v) => v.severity === 'pass').length;
  const validationPassRate =
    allValidations.length > 0 ? Math.round((passCount / allValidations.length) * 100) : null;

  const decidedApprovals = approvals.filter((a) => a.status !== 'pending');
  const overrideCount = decidedApprovals.filter(
    (a) => a.status === 'approved_with_edits' || a.status === 'rejected'
  ).length;
  const overrideRate =
    decidedApprovals.length > 0 ? Math.round((overrideCount / decidedApprovals.length) * 100) : null;

  const escalationRate =
    cases.length > 0 ? Math.round((approvals.length / cases.length) * 100) : null;

  const today = new Date().toISOString().slice(0, 10);
  const overdueTasks = tasks.filter(
    (t) => t.status !== 'completed' && t.dueDate && t.dueDate < today
  ).length;

  const summary: AnalyticsSummary = {
    totalCases: cases.length,
    activeCases: cases.filter((c) => c.status !== 'closed' && c.status !== 'approved').length,
    completedCases: cases.filter((c) => c.status === 'approved' || c.status === 'closed').length,
    pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
    totalDocuments: documents.length,
    extractedDocuments: documents.filter((d) => d.extractionStatus === 'extracted').length,
    totalTasks: tasks.length,
    overdueTasks,
    validationPassRate,
    escalationRate,
    overrideRate,
    evaluationCaseCount: evaluations.length,
    byIndustry: VALID_INDUSTRIES.map((ind) => {
      const indCases = cases.filter((c) => c.industry === ind);
      return {
        industry: ind,
        caseCount: indCases.length,
        pendingApprovals: approvals.filter((a) => a.industry === ind && a.status === 'pending').length,
        flaggedValidations: indCases.reduce(
          (acc, c) => acc + c.validationResults.filter((v) => v.severity === 'fail').length,
          0
        ),
      };
    }),
    recentAuditEvents: auditEvents,
  };

  res.json({ analytics: summary });
});
