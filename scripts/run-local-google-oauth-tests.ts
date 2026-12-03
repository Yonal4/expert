import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const TEST_ENV_OVERRIDES = {
  NODE_ENV: 'development',
  APP_URL: 'http://localhost:3000',
  GOOGLE_OAUTH_CLIENT_ID: 'synthetic-local-client-id.apps.googleusercontent.com',
  GOOGLE_OAUTH_CLIENT_SECRET: 'synthetic-local-client-secret',
  GOOGLE_OAUTH_PRODUCTION_APPROVED: 'false',
  INTEGRATIONS_OAUTH_REDIRECT_URI: 'http://localhost:3000/api/v1/integrations/oauth/callback',
  EXPERTOS_APP_URL: 'http://localhost:3000',
  INTEGRATION_OAUTH_STATE_SECRET: 'synthetic-local-oauth-state-secret-32-chars',
  INTEGRATION_CREDENTIALS_KEY: Buffer.alloc(32, 11).toString('base64'),
} as const;

for (const [k, v] of Object.entries(TEST_ENV_OVERRIDES)) {
  process.env[k] = v;
}

const DB_FILE = path.resolve(process.cwd(), 'data', 'expertos-db.json');
const HAD_DB_BEFORE = fs.existsSync(DB_FILE);
const DB_BACKUP = HAD_DB_BEFORE ? fs.readFileSync(DB_FILE, 'utf8') : null;

async function main() {
  const originalFetch = globalThis.fetch;
  const googleAccessToken = 'ya29.synthetic-google-access-token';
  const googleRefreshToken = '1//synthetic-google-refresh-token';
  let googleRevokeCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(String(init?.body ?? ''));
      const code = form.get('code');
      if (code === 'synthetic-invalid-grant') {
        return new Response(
          JSON.stringify({ error: 'invalid_grant', error_description: 'Malformed auth code.' }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }
      if (code === 'synthetic-partial-scope') {
        return new Response(
          JSON.stringify({
            access_token: googleAccessToken,
            refresh_token: googleRefreshToken,
            expires_in: 3600,
            scope: 'openid https://www.googleapis.com/auth/userinfo.email',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          access_token: googleAccessToken,
          refresh_token: googleRefreshToken,
          expires_in: 3600,
          scope: 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.metadata',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return new Response(
        JSON.stringify({
          sub: 'google-sub-123',
          email: 'local.tester@example.test',
          email_verified: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages')) {
      if (url.includes('/messages/')) {
        return new Response(
          JSON.stringify({
            id: 'msg-1',
            internalDate: '1700000000000',
            payload: {
              headers: [
                { name: 'From', value: 'ops@example.test' },
                { name: 'Subject', value: 'Local Gmail OAuth Test' },
                { name: 'Date', value: 'Wed, 02 Dec 2026 12:00:00 +0000' },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ messages: [{ id: 'msg-1' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') {
      googleRevokeCalls += 1;
      return new Response('', { status: 200 });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const [{ authRouter }, { orgRouter }, { workspaceRouter }, { platformRouter, platformErrorHandler }, { decryptIntegrationSecret }, { readDb }] =
    await Promise.all([
      import('../server/routes/authRoutes'),
      import('../server/routes/orgRoutes'),
      import('../server/routes/workspaceRoutes'),
      import('../server/platform/coreRoutes'),
      import('../server/integrations/credentialVault'),
      import('../server/data/store'),
    ]);

  const app = express();
  app.use(express.json());
  app.use('/api/v1', platformRouter);
  app.use('/api/v1', platformErrorHandler);
  app.use('/api/auth', authRouter);
  app.use('/api/orgs', orgRouter);
  app.use('/api', workspaceRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function api(route: string, options: { method?: string; token?: string; orgId?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {};
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.orgId) headers['x-org-id'] = options.orgId;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    const res = await originalFetch(`${baseUrl}${route}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
    return { status: res.status, text, json };
  }

  try {
    // 1. Create Admin A + Org A, Admin B + Org B, and invite Operator A to Org A
    const suffix = crypto.randomUUID().slice(0, 8);
    const adminAReg = await api('/api/auth/register', {
      method: 'POST',
      body: { email: `admin-a-${suffix}@example.test`, password: 'StrongPassword!123', fullName: 'Admin Alpha' },
    });
    assert.equal(adminAReg.status, 201);
    const adminAToken = String(adminAReg.json?.token);

    const orgARes = await api('/api/orgs', {
      method: 'POST',
      token: adminAToken,
      body: { name: 'Alpha Trade Corp', legalCountry: 'United States', primaryIndustry: 'trade', enabledIndustries: ['trade'] },
    });
    assert.equal(orgARes.status, 201);
    const orgAId = String((orgARes.json?.organization as { id: string }).id);

    const inviteOpRes = await api('/api/orgs/current/invitations', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { email: `op-a-${suffix}@example.test`, role: 'operator' },
    });
    assert.equal(inviteOpRes.status, 201);
    const inviteToken = String((inviteOpRes.json?.invitation as { token: string }).token);

    const opAReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: `op-a-${suffix}@example.test`,
        password: 'StrongPassword!123',
        fullName: 'Operator Alpha',
      },
    });
    assert.equal(opAReg.status, 201);
    const opAToken = String(opAReg.json?.token);

    const acceptRes = await api('/api/orgs/invitations/accept', {
      method: 'POST',
      token: opAToken,
      body: { token: inviteToken },
    });
    assert.equal(acceptRes.status, 200);

    const adminBReg = await api('/api/auth/register', {
      method: 'POST',
      body: { email: `admin-b-${suffix}@example.test`, password: 'StrongPassword!123', fullName: 'Admin Beta' },
    });
    assert.equal(adminBReg.status, 201);
    const adminBToken = String(adminBReg.json?.token);

    const orgBRes = await api('/api/orgs', {
      method: 'POST',
      token: adminBToken,
      body: { name: 'Beta Logistics Ltd', legalCountry: 'United States', primaryIndustry: 'trade', enabledIndustries: ['trade'] },
    });
    assert.equal(orgBRes.status, 201);
    const orgBId = String((orgBRes.json?.organization as { id: string }).id);

    // 2. Verify local dev OAuth readiness without GOOGLE_OAUTH_PRODUCTION_APPROVED=true
    const listOrgA = await api('/api/integrations', { token: adminAToken, orgId: orgAId });
    assert.equal(listOrgA.status, 200);
    const integrationsA = listOrgA.json?.integrations as Array<Record<string, unknown>>;
    for (const id of ['gmail', 'google-drive', 'google-calendar']) {
      const card = integrationsA.find((item) => item.id === id);
      assert.ok(card, `Missing ${id}`);
      assert.equal(card.adapterConfigured, true, `${id} should be configured for localhost:3000 testing`);
      assert.equal(card.localDevOAuth, true, `${id} should report localDevOAuth=true`);
    }

    // 3. Verify RBAC: operator cannot start OAuth connect
    const opConnect = await api('/api/integrations/gmail/connect', {
      method: 'POST',
      token: opAToken,
      orgId: orgAId,
      body: { reason: 'Attempt non-admin connect', scopes: [] },
    });
    assert.equal(opConnect.status, 403);

    // 4. Admin A starts Gmail OAuth connect
    const connectRes = await api('/api/integrations/gmail/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { reason: 'Test local Gmail OAuth', scopes: [] },
    });
    assert.equal(connectRes.status, 200);
    const authUrl = new URL(String(connectRes.json?.authorizationUrl));
    assert.equal(authUrl.origin, 'https://accounts.google.com');
    assert.equal(authUrl.searchParams.get('redirect_uri'), 'http://localhost:3000/api/v1/integrations/oauth/callback/gmail');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    const state = authUrl.searchParams.get('state')!;
    assert.ok(state.includes('.'));

    // 5. State tampering & provider mismatch checks on callback
    const tamperedCallback = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=synthetic&state=${encodeURIComponent(state + 'tamper')}`
    );
    assert.equal(tamperedCallback.status, 200);
    assert.equal(tamperedCallback.text.includes('Invalid OAuth state.'), true);

    const mismatchedProvider = await api(
      `/api/v1/integrations/oauth/callback/google-drive?code=synthetic&state=${encodeURIComponent(state)}`
    );
    assert.equal(mismatchedProvider.status, 200);
    assert.equal(mismatchedProvider.text.includes('OAuth callback mismatch.'), true);

    // 6. Valid local OAuth callback persists encrypted tokens + posts message back to http://localhost:3000
    const callbackRes = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=synthetic-auth-code&state=${encodeURIComponent(state)}`
    );
    assert.equal(callbackRes.status, 200);
    assert.equal(callbackRes.text.includes('"success":true'), true, `Unexpected callback response: ${callbackRes.text}`);
    assert.equal(callbackRes.text.includes('"http://localhost:3000"'), true);

    // 7. Single-use OAuth nonce replay must fail
    const replayRes = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=synthetic-auth-code&state=${encodeURIComponent(state)}`
    );
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.text.includes('OAuth state was already used or expired.'), true);

    // 8. Verify AES-256-GCM token encryption at rest + zero plaintext tokens in DB or API response
    const rawDbText = fs.readFileSync(DB_FILE, 'utf8');
    assert.equal(rawDbText.includes(googleAccessToken), false, 'Access token must never appear in plaintext on disk');
    assert.equal(rawDbText.includes(googleRefreshToken), false, 'Refresh token must never appear in plaintext on disk');

    const dbSnapshot = readDb();
    const storedConn = dbSnapshot.integrationConnections?.find((c) => c.orgId === orgAId && c.providerId === 'gmail');
    const storedCred = dbSnapshot.integrationCredentials?.find((c) => c.orgId === orgAId && c.connectionId === storedConn?.id);
    assert.ok(storedConn);
    assert.ok(storedCred);
    assert.equal(storedConn.externalAccountRef, 'local.tester@example.test');
    assert.equal(decryptIntegrationSecret(JSON.parse(storedCred.encryptedAccessToken), TEST_ENV_OVERRIDES.INTEGRATION_CREDENTIALS_KEY), googleAccessToken);
    assert.equal(decryptIntegrationSecret(JSON.parse(storedCred.encryptedRefreshToken!), TEST_ENV_OVERRIDES.INTEGRATION_CREDENTIALS_KEY), googleRefreshToken);
    assert.throws(() => decryptIntegrationSecret(JSON.parse(storedCred.encryptedAccessToken), Buffer.alloc(32, 99).toString('base64')));

    const afterConnectOrgA = await api('/api/integrations', { token: adminAToken, orgId: orgAId });
    const afterText = JSON.stringify(afterConnectOrgA.json);
    assert.equal(afterText.includes(googleAccessToken), false);
    assert.equal(afterText.includes(googleRefreshToken), false);
    assert.equal(afterText.includes('ciphertext'), false);

    // 9. Verify organization & authorizing-user isolation
    const listOrgB = await api('/api/integrations', { token: adminBToken, orgId: orgBId });
    const gmailInOrgB = (listOrgB.json?.integrations as Array<Record<string, unknown>>).find((p) => p.id === 'gmail');
    assert.equal(gmailInOrgB?.state, 'not_connected', 'Org B must not see Org A connection');

    const orgBVerifyAttempt = await api('/api/integrations/gmail/account', { token: adminBToken, orgId: orgBId });
    assert.equal(orgBVerifyAttempt.status, 404);

    const orgBCrossHeaderAttempt = await api('/api/integrations/gmail/account', { token: adminBToken, orgId: orgAId });
    assert.equal(orgBCrossHeaderAttempt.status, 403);

    const opPreviewAttempt = await api('/api/integrations/gmail/messages', { token: opAToken, orgId: orgAId });
    assert.equal(opPreviewAttempt.status, 403);

    // 10. Authorizing admin can verify account and preview headers (no bodies stored)
    const verifyRes = await api('/api/integrations/gmail/account', { token: adminAToken, orgId: orgAId });
    assert.equal(verifyRes.status, 200);
    assert.equal((verifyRes.json?.account as { email: string }).email, 'local.tester@example.test');

    const messagesRes = await api('/api/integrations/gmail/messages', { token: adminAToken, orgId: orgAId });
    assert.equal(messagesRes.status, 200);
    assert.equal(messagesRes.json?.contentIncluded, false);
    assert.equal(messagesRes.json?.storedInExpertos, false);
    assert.equal((messagesRes.json?.messages as Array<{ subject: string }>)[0]?.subject, 'Local Gmail OAuth Test');

    // 11. Admin A disconnects -> Google revoke called + encrypted credentials deleted
    const opDisconnectAttempt = await api('/api/integrations/gmail', { method: 'DELETE', token: opAToken, orgId: orgAId });
    assert.equal(opDisconnectAttempt.status, 403);

    const disconnectRes = await api('/api/integrations/gmail', { method: 'DELETE', token: adminAToken, orgId: orgAId });
    assert.equal(disconnectRes.status, 200);
    assert.equal(disconnectRes.json?.disconnected, true);
    assert.equal(googleRevokeCalls, 1);

    const dbAfterDisconnect = readDb();
    assert.equal(
      dbAfterDisconnect.integrationCredentials?.some((c) => c.orgId === orgAId && c.providerId === 'gmail') ?? false,
      false
    );

    // 12. Failed Google token exchange surfaces safe OAuth error without leaking codes/secrets
    const invalidGrantConnect = await api('/api/integrations/gmail/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { reason: 'Test invalid_grant diagnostics', scopes: [] },
    });
    assert.equal(invalidGrantConnect.status, 200);
    const invalidGrantState = new URL(String(invalidGrantConnect.json?.authorizationUrl)).searchParams.get('state')!;
    const invalidGrantCb = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=synthetic-invalid-grant&state=${encodeURIComponent(invalidGrantState)}`
    );
    assert.equal(invalidGrantCb.status, 200);
    assert.equal(invalidGrantCb.text.includes('invalid_grant'), true);
    assert.equal(invalidGrantCb.text.includes('synthetic-invalid-grant'), false);
    assert.equal(invalidGrantCb.text.includes(TEST_ENV_OVERRIDES.GOOGLE_OAUTH_CLIENT_SECRET), false);

    // 13. Partial Google consent (missing gmail.metadata) is rejected safely
    const partialConnect = await api('/api/integrations/gmail/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { reason: 'Test partial consent rejection', scopes: [] },
    });
    assert.equal(partialConnect.status, 200);
    const partialState = new URL(String(partialConnect.json?.authorizationUrl)).searchParams.get('state')!;
    const partialCb = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=synthetic-partial-scope&state=${encodeURIComponent(partialState)}`
    );
    assert.equal(partialCb.status, 200);
    assert.equal(partialCb.text.includes('Google did not grant all required permissions'), true);

    console.log('Local Google OAuth end-to-end encryption, state validation, RBAC, and org-isolation tests passed.');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (HAD_DB_BEFORE && DB_BACKUP !== null) {
      fs.writeFileSync(DB_FILE, DB_BACKUP, 'utf8');
    } else if (!HAD_DB_BEFORE && fs.existsSync(DB_FILE)) {
      fs.rmSync(DB_FILE);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
