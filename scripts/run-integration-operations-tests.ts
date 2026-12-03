import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {
  CALENDAR_INCREMENTAL_SCOPES,
  GMAIL_INCREMENTAL_SCOPES,
} from '../shared/integrations';

const TEST_ENV = {
  NODE_ENV: 'development',
  APP_URL: 'http://localhost:3000',
  GOOGLE_OAUTH_CLIENT_ID: 'synthetic-ops-client.apps.googleusercontent.com',
  GOOGLE_OAUTH_CLIENT_SECRET: 'synthetic-ops-secret',
  GOOGLE_OAUTH_PRODUCTION_APPROVED: 'false',
  INTEGRATIONS_OAUTH_REDIRECT_URI: 'http://localhost:3000/api/v1/integrations/oauth/callback',
  EXPERTOS_APP_URL: 'http://localhost:3000',
  INTEGRATION_OAUTH_STATE_SECRET: 'synthetic-ops-oauth-state-secret-32c',
  INTEGRATION_CREDENTIALS_KEY: Buffer.alloc(32, 23).toString('base64'),
} as const;

for (const [k, v] of Object.entries(TEST_ENV)) {
  process.env[k] = v;
}

const DB_FILE = path.resolve(process.cwd(), 'data', 'expertos-db.json');
const HAD_DB_BEFORE = fs.existsSync(DB_FILE);
const DB_BACKUP = HAD_DB_BEFORE ? fs.readFileSync(DB_FILE, 'utf8') : null;

async function main() {
  const originalFetch = globalThis.fetch;
  const googleAccessToken = 'ya29.synthetic-ops-access-token';
  const googleRefreshToken = '1//synthetic-ops-refresh-token';
  let sentGmailPayloads: Array<{ raw: string }> = [];
  let createdCalendarEvents: Array<Record<string, unknown>> = [];
  let updatedCalendarEvents: Array<{ eventId: string; body: Record<string, unknown> }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(String(init?.body ?? ''));
      const code = form.get('code') ?? '';
      let scopes = 'openid https://www.googleapis.com/auth/userinfo.email';
      if (code === 'gmail-base') {
        scopes += ` ${GMAIL_INCREMENTAL_SCOPES.metadata}`;
      } else if (code === 'gmail-readonly-send') {
        scopes += ` ${GMAIL_INCREMENTAL_SCOPES.metadata} ${GMAIL_INCREMENTAL_SCOPES.readonly} ${GMAIL_INCREMENTAL_SCOPES.send}`;
      } else if (code === 'calendar-base') {
        scopes += ` ${CALENDAR_INCREMENTAL_SCOPES.readonly}`;
      } else if (code === 'calendar-write') {
        scopes += ` ${CALENDAR_INCREMENTAL_SCOPES.readonly} ${CALENDAR_INCREMENTAL_SCOPES.events}`;
      }
      return new Response(
        JSON.stringify({
          access_token: googleAccessToken,
          refresh_token: googleRefreshToken,
          expires_in: 3600,
          scope: scopes,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return new Response(
        JSON.stringify({
          sub: 'ops-google-sub-1',
          email: 'ops.lead@example.test',
          email_verified: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { raw: string };
      sentGmailPayloads.push(parsed);
      return new Response(
        JSON.stringify({
          id: 'gmail-sent-101',
          threadId: 'thread-101',
          labelIds: ['SENT'],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages')) {
      if (url.includes('/messages/msg-inbox-1')) {
        const isFull = url.includes('format=full');
        const encodedBody = Buffer.from('Attached please find Commercial Invoice #908.', 'utf8').toString('base64url');
        return new Response(
          JSON.stringify({
            id: 'msg-inbox-1',
            threadId: 'thread-inbox-1',
            snippet: isFull ? 'Attached please find Commercial Invoice #908.' : undefined,
            payload: {
              mimeType: isFull ? 'text/plain' : undefined,
              body: isFull ? { data: encodedBody } : undefined,
              headers: [
                { name: 'From', value: 'Buyer Corp <buyer@example.test>' },
                { name: 'To', value: 'ops.lead@example.test' },
                { name: 'Subject', value: 'Shipment INV-908 Update' },
                { name: 'Date', value: 'Thu, 03 Dec 2026 09:00:00 +0000' },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ messages: [{ id: 'msg-inbox-1' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        createdCalendarEvents.push(body);
        return new Response(
          JSON.stringify({
            id: 'cal-ev-created-1',
            summary: body.summary,
            start: body.start,
            end: body.end,
            status: 'confirmed',
            htmlLink: 'https://calendar.google.com/event?eid=cal-ev-created-1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (method === 'PATCH') {
        const eventId = decodeURIComponent(url.split('/').pop() ?? '');
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        updatedCalendarEvents.push({ eventId, body });
        return new Response(
          JSON.stringify({
            id: eventId,
            summary: body.summary ?? 'Updated Meeting',
            start: body.start ?? { dateTime: new Date().toISOString() },
            end: body.end ?? { dateTime: new Date(Date.now() + 3600 * 1000).toISOString() },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      const todayIsoStart = new Date().toISOString();
      const todayIsoEnd = new Date(Date.now() + 3600 * 1000).toISOString();
      const futureIso = new Date(Date.now() + 3 * 86400 * 1000).toISOString();
      return new Response(
        JSON.stringify({
          timeZone: 'America/New_York',
          items: [
            {
              id: 'cal-ev-today',
              summary: 'Customs Broker Sync',
              description: 'Review Tariff & Commercial Invoice compliance.',
              location: 'Zoom',
              start: { dateTime: todayIsoStart, timeZone: 'America/New_York' },
              end: { dateTime: todayIsoEnd, timeZone: 'America/New_York' },
              status: 'confirmed',
              htmlLink: 'https://calendar.google.com/event?eid=cal-ev-today',
            },
            {
              id: 'cal-ev-upcoming',
              summary: 'Port Clearance Cutoff',
              start: { dateTime: futureIso, timeZone: 'America/New_York' },
              end: { dateTime: futureIso, timeZone: 'America/New_York' },
              status: 'confirmed',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url === 'https://oauth2.googleapis.com/revoke') {
      return new Response('', { status: 200 });
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  const [
    { authRouter },
    { orgRouter },
    { workspaceRouter },
    { createIntegrationOpsRouter },
    { platformRouter, platformErrorHandler },
  ] = await Promise.all([
    import('../server/routes/authRoutes'),
    import('../server/routes/orgRoutes'),
    import('../server/routes/workspaceRoutes'),
    import('../server/routes/integrationOpsRoutes'),
    import('../server/platform/coreRoutes'),
  ]);

  // Mount test router with deterministic mock AI generator before workspaceRouter's live Gemini router
  const opsTestRouter = createIntegrationOpsRouter({
    aiGenerator: async ({ caseRecord, category, recipientEmail, recipientName }) => ({
      subject: `[${caseRecord?.referenceCode ?? 'GEN'}] ${category === 'document_request' ? 'Missing Document Request' : 'Case Progress Update'}`,
      body: `Hello ${recipientName || 'Partner'},\n\nRegarding case ${caseRecord?.referenceCode ?? 'N/A'} (${caseRecord?.title ?? 'Operations'}), please review the latest update (${recipientEmail || 'on file'}).`,
      rationale: `Grounded on case ${caseRecord?.referenceCode ?? 'none'} validation & document state.`,
      modelUsed: 'gemini-4-hydrogen',
    }),
  });

  const app = express();
  app.use(express.json());
  app.use('/api/v1', platformRouter);
  app.use('/api/v1', platformErrorHandler);
  app.use('/api/auth', authRouter);
  app.use('/api/orgs', orgRouter);
  app.use('/api/integrations', opsTestRouter);
  app.use('/api', workspaceRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function api(
    route: string,
    options: { method?: string; token?: string; orgId?: string; body?: unknown } = {}
  ) {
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
    let json: Record<string, any> | null = null;
    try {
      json = JSON.parse(text) as Record<string, any>;
    } catch {
      json = null;
    }
    return { status: res.status, text, json };
  }

  try {
    const suffix = crypto.randomUUID().slice(0, 8);
    // Register Admin A + Org A, Operator A + Org A, Admin B + Org B
    const adminAReg = await api('/api/auth/register', {
      method: 'POST',
      body: { email: `ops-admin-a-${suffix}@example.test`, password: 'StrongPassword!123', fullName: 'Admin Alpha' },
    });
    assert.equal(adminAReg.status, 201);
    const adminAToken = String(adminAReg.json?.token);

    const orgARes = await api('/api/orgs', {
      method: 'POST',
      token: adminAToken,
      body: { name: 'Alpha Operations', legalCountry: 'United States', primaryIndustry: 'trade', enabledIndustries: ['trade'] },
    });
    assert.equal(orgARes.status, 201);
    const orgAId = String(orgARes.json?.organization.id);

    const inv = await api('/api/orgs/current/invitations', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { email: `ops-op-a-${suffix}@example.test`, role: 'operator' },
    });
    assert.equal(inv.status, 201);

    const opAReg = await api('/api/auth/register', {
      method: 'POST',
      body: { email: `ops-op-a-${suffix}@example.test`, password: 'StrongPassword!123', fullName: 'Operator Alpha' },
    });
    assert.equal(opAReg.status, 201);
    const opAToken = String(opAReg.json?.token);
    await api('/api/orgs/invitations/accept', {
      method: 'POST',
      token: opAToken,
      body: { token: inv.json?.invitation.token },
    });

    const adminBReg = await api('/api/auth/register', {
      method: 'POST',
      body: { email: `ops-admin-b-${suffix}@example.test`, password: 'StrongPassword!123', fullName: 'Admin Beta' },
    });
    const adminBToken = String(adminBReg.json?.token);
    const orgBRes = await api('/api/orgs', {
      method: 'POST',
      token: adminBToken,
      body: { name: 'Beta Logistics', legalCountry: 'United States', primaryIndustry: 'trade', enabledIndustries: ['trade'] },
    });
    const orgBId = String(orgBRes.json?.organization.id);

    // Create a Trade Case in Org A
    const dueToday = new Date().toISOString().slice(0, 10);
    const caseRes = await api('/api/cases', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        title: 'Rotterdam Container Clearance INV-908',
        industry: 'trade',
        workflowType: 'Customs Document Validation',
        priority: 'high',
        dueDate: dueToday,
        counterpartyName: 'North Sea Imports BV',
        jurisdiction: 'Netherlands',
        summary: 'Missing commercial invoice line breakdown.',
      },
    });
    assert.equal(caseRes.status, 201);
    const caseId = String(caseRes.json?.caseRecord.id);

    // 1. Base Gmail Connect (metadata only, never silently expands)
    const gmailBaseConnect = await api('/api/integrations/gmail/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { reason: 'Connect Gmail metadata view', scopes: [] },
    });
    assert.equal(gmailBaseConnect.status, 200);
    const gmailBaseAuthUrl = new URL(String(gmailBaseConnect.json?.authorizationUrl));
    assert.equal(gmailBaseAuthUrl.searchParams.get('scope')?.includes('gmail.send'), false);
    const gmailBaseState = gmailBaseAuthUrl.searchParams.get('state')!;
    const gmailBaseCb = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=gmail-base&state=${encodeURIComponent(gmailBaseState)}`
    );
    assert.equal(gmailBaseCb.text.includes('"success":true'), true);

    // Inbox under base gmail.metadata returns contentIncluded=false and hides bodyPreview
    const baseInbox = await api('/api/integrations/gmail/inbox', { token: adminAToken, orgId: orgAId });
    assert.equal(baseInbox.status, 200);
    assert.equal(baseInbox.json?.contentIncluded, false);
    assert.equal(baseInbox.json?.sendAuthorized, false);
    assert.equal(baseInbox.json?.messages[0].bodyPreview, null);

    // 2. AI Email Draft Preparation & Human Approval Gates
    const aiDraftRes = await api('/api/integrations/gmail/drafts', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        caseId,
        category: 'document_request',
        recipientEmail: 'docs@northsea.example.test',
        recipientName: 'North Sea Imports BV',
        generateWithAi: true,
        submitForApproval: true,
      },
    });
    assert.equal(aiDraftRes.status, 201);
    const draftId = String(aiDraftRes.json?.draft.id);
    assert.equal(aiDraftRes.json?.draft.status, 'awaiting_approval');
    assert.equal(aiDraftRes.json?.draft.aiGenerated, true);

    // Cannot send unapproved draft
    const unapprovedSend = await api(`/api/integrations/gmail/drafts/${draftId}/send`, {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { confirmSend: true },
    });
    assert.equal(unapprovedSend.status, 409);

    // Operator cannot approve email draft
    const opApprove = await api(`/api/integrations/gmail/drafts/${draftId}/approve`, {
      method: 'POST',
      token: opAToken,
      orgId: orgAId,
      body: { approvalNotes: 'Trying as operator' },
    });
    assert.equal(opApprove.status, 403);

    // Reviewer approves draft
    const approveRes = await api(`/api/integrations/gmail/drafts/${draftId}/approve`, {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { approvalNotes: 'Verified figures match customs entry' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json?.draft.status, 'approved');

    // Editing an approved draft invalidates prior approval
    const editRes = await api(`/api/integrations/gmail/drafts/${draftId}`, {
      method: 'PATCH',
      token: adminAToken,
      orgId: orgAId,
      body: { body: 'Updated body after reviewer note: please include HS codes.' },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json?.draft.status, 'awaiting_approval');
    assert.equal(editRes.json?.draft.approvedByName, null);

    // Re-approve before send
    const reApprove = await api(`/api/integrations/gmail/drafts/${draftId}/approve`, {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { approvalNotes: 'Final text verified' },
    });
    assert.equal(reApprove.status, 200);

    // Cannot send without confirmSend: true
    const missingConfirm = await api(`/api/integrations/gmail/drafts/${draftId}/send`, {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {},
    });
    assert.equal(missingConfirm.status, 400);

    // Cannot send before incremental gmail.send permission granted -> 403 incremental_scope_required
    const missingSendScope = await api(`/api/integrations/gmail/drafts/${draftId}/send`, {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { confirmSend: true },
    });
    assert.equal(missingSendScope.status, 403);
    assert.equal(missingSendScope.json?.code, 'incremental_scope_required');
    assert.equal(missingSendScope.json?.requiredScope, GMAIL_INCREMENTAL_SCOPES.send);

    // 3. Incremental OAuth Consent for gmail.readonly + gmail.send triggers forceConsent
    const incGmailConnect = await api('/api/integrations/gmail/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        reason: 'Grant Gmail read & send permissions',
        scopes: [
          'openid',
          'email',
          GMAIL_INCREMENTAL_SCOPES.metadata,
          GMAIL_INCREMENTAL_SCOPES.readonly,
          GMAIL_INCREMENTAL_SCOPES.send,
        ],
      },
    });
    assert.equal(incGmailConnect.status, 200);
    const incGmailUrl = new URL(String(incGmailConnect.json?.authorizationUrl));
    assert.equal(incGmailUrl.searchParams.get('prompt'), 'select_account consent');
    const incGmailCb = await api(
      `/api/v1/integrations/oauth/callback/gmail?code=gmail-readonly-send&state=${encodeURIComponent(incGmailUrl.searchParams.get('state')!)}`
    );
    assert.equal(incGmailCb.text.includes('"success":true'), true);

    // Inbox now includes bodyPreview
    const fullInbox = await api('/api/integrations/gmail/inbox', { token: adminAToken, orgId: orgAId });
    assert.equal(fullInbox.status, 200);
    assert.equal(fullInbox.json?.contentIncluded, true);
    assert.equal(fullInbox.json?.sendAuthorized, true);
    assert.ok(String(fullInbox.json?.messages[0].bodyPreview).includes('Commercial Invoice #908'));

    // Operator cannot send via Admin A's OAuth credentials
    const opSendAttempt = await api(`/api/integrations/gmail/drafts/${draftId}/send`, {
      method: 'POST',
      token: opAToken,
      orgId: orgAId,
      body: { confirmSend: true },
    });
    assert.equal(opSendAttempt.status, 403);

    // Authorized Admin sends confirmed approved email via Gmail API
    const sendRes = await api(`/api/integrations/gmail/drafts/${draftId}/send`, {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { confirmSend: true },
    });
    assert.equal(sendRes.status, 200);
    assert.equal(sendRes.json?.draft.status, 'sent');
    assert.equal(sendRes.json?.draft.gmailMessageId, 'gmail-sent-101');
    assert.equal(sentGmailPayloads.length, 1);
    const decodedMime = Buffer.from(sentGmailPayloads[0].raw, 'base64url').toString('utf8');
    assert.ok(decodedMime.includes('docs@northsea.example.test'));
    assert.ok(decodedMime.includes('HS codes'));

    // 4. Google Calendar Smart Calendar + Incremental Write Scope + Case Linking
    const calBaseConnect = await api('/api/integrations/google-calendar/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: { reason: 'Connect Google Calendar read-only', scopes: [] },
    });
    assert.equal(calBaseConnect.status, 200);
    const calBaseState = new URL(String(calBaseConnect.json?.authorizationUrl)).searchParams.get('state')!;
    const calBaseCb = await api(
      `/api/v1/integrations/oauth/callback/google-calendar?code=calendar-base&state=${encodeURIComponent(calBaseState)}`
    );
    assert.equal(calBaseCb.text.includes('"success":true'), true);

    const calList = await api('/api/integrations/calendar/events?tz=America/New_York', {
      token: adminAToken,
      orgId: orgAId,
    });
    assert.equal(calList.status, 200);
    assert.equal(calList.json?.writeAuthorized, false);
    assert.equal(calList.json?.events.length, 2);

    // Cannot create calendar event without calendar.events scope -> 403 incremental_scope_required
    const calWriteDenied = await api('/api/integrations/calendar/events', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        summary: 'Customs Filing Window',
        startIso: new Date(Date.now() + 7200 * 1000).toISOString(),
        endIso: new Date(Date.now() + 10800 * 1000).toISOString(),
        timeZone: 'America/New_York',
        caseId,
        confirmAction: true,
      },
    });
    assert.equal(calWriteDenied.status, 403);
    assert.equal(calWriteDenied.json?.code, 'incremental_scope_required');

    // Grant incremental calendar.events scope
    const calIncConnect = await api('/api/integrations/google-calendar/connect', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        reason: 'Grant Calendar create/edit permissions',
        scopes: [
          'openid',
          'email',
          CALENDAR_INCREMENTAL_SCOPES.readonly,
          CALENDAR_INCREMENTAL_SCOPES.events,
        ],
      },
    });
    const calIncState = new URL(String(calIncConnect.json?.authorizationUrl)).searchParams.get('state')!;
    await api(
      `/api/v1/integrations/oauth/callback/google-calendar?code=calendar-write&state=${encodeURIComponent(calIncState)}`
    );

    const calCreated = await api('/api/integrations/calendar/events', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        summary: 'Customs Filing Window',
        startIso: new Date(Date.now() + 7200 * 1000).toISOString(),
        endIso: new Date(Date.now() + 10800 * 1000).toISOString(),
        timeZone: 'America/New_York',
        caseId,
        confirmAction: true,
      },
    });
    assert.equal(calCreated.status, 201);
    assert.equal(createdCalendarEvents.length, 1);

    const calUpdated = await api('/api/integrations/calendar/events/cal-ev-created-1', {
      method: 'PATCH',
      token: adminAToken,
      orgId: orgAId,
      body: { summary: 'Confirmed Customs Inspection', confirmAction: true },
    });
    assert.equal(calUpdated.status, 200);
    assert.equal(updatedCalendarEvents.length, 1);

    // Link event + create reminder task
    const linkRes = await api('/api/integrations/calendar/events/cal-ev-today/link', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        eventSummary: 'Customs Broker Sync',
        eventStartIso: new Date().toISOString(),
        caseId,
        createReminderTask: true,
      },
    });
    assert.equal(linkRes.status, 200);
    assert.equal(linkRes.json?.link.caseId, caseId);
    assert.ok(linkRes.json?.reminderTaskId);

    // 5. Integration Settings & AI Workflows + Overview Summary
    const settingsRes = await api('/api/integrations/gmail/settings', {
      method: 'PATCH',
      token: adminAToken,
      orgId: orgAId,
      body: {
        syncFrequency: '15m',
        defaultTimezone: 'America/New_York',
        workflows: { caseUpdateEmailDraft: true, missingDocumentRequest: true },
      },
    });
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.json?.settings.syncFrequency, '15m');

    const wfCase = await api('/api/integrations/workflows/run', {
      method: 'POST',
      token: adminAToken,
      orgId: orgAId,
      body: {
        triggerType: 'case_update',
        caseId,
        recipientEmail: 'buyer@northsea.example.test',
      },
    });
    assert.equal(wfCase.status, 201);
    assert.equal(wfCase.json?.workflowRun.status, 'awaiting_approval');
    assert.equal(wfCase.json?.emailDraft.status, 'awaiting_approval');

    const overviewRes = await api('/api/integrations/overview-summary?tz=America/New_York', {
      token: adminAToken,
      orgId: orgAId,
    });
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.json?.gmailConnected, true);
    assert.equal(overviewRes.json?.gmailSendAuthorized, true);
    assert.equal(overviewRes.json?.calendarConnected, true);
    assert.equal(overviewRes.json?.calendarWriteAuthorized, true);
    assert.ok(overviewRes.json?.todaySchedule.length >= 1);
    assert.ok(overviewRes.json?.upcomingDeadlines.length >= 1);
    assert.ok(overviewRes.json?.emailsAwaitingApproval.length >= 1);
    assert.ok(overviewRes.json?.pendingAutomationApprovals.length >= 1);

    // Decision approve workflow approves draft without sending
    const decideWf = await api(
      `/api/integrations/workflows/${wfCase.json?.workflowRun.id}/decision`,
      {
        method: 'POST',
        token: adminAToken,
        orgId: orgAId,
        body: { decision: 'approve', notes: 'Approved draft from Overview' },
      }
    );
    assert.equal(decideWf.status, 200);
    assert.equal(decideWf.json?.workflowRun.status, 'completed');
    assert.equal(decideWf.json?.emailDraft.status, 'approved');
    assert.equal(sentGmailPayloads.length, 1, 'Approving workflow must NEVER send email automatically');

    // 6. Org Isolation + Zero Plaintext Secrets
    const orgBDrafts = await api('/api/integrations/gmail/drafts', {
      token: adminBToken,
      orgId: orgBId,
    });
    assert.equal(orgBDrafts.status, 200);
    assert.equal(orgBDrafts.json?.drafts.length, 0);

    const orgBCrossOverview = await api('/api/integrations/overview-summary', {
      token: adminBToken,
      orgId: orgAId,
    });
    assert.equal(orgBCrossOverview.status, 403);

    const allJson = JSON.stringify({ overviewRes, fullInbox, calList, settingsRes });
    assert.equal(allJson.includes(googleAccessToken), false);
    assert.equal(allJson.includes(googleRefreshToken), false);

    console.log(
      'Integration operations end-to-end tests passed (incremental OAuth, AI drafts, human approval/send gate, Smart Calendar, workflows, Overview summary, org isolation).'
    );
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
