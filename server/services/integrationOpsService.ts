import crypto from 'node:crypto';
import {
  CALENDAR_INCREMENTAL_SCOPES,
  GMAIL_INCREMENTAL_SCOPES,
} from '../../shared/integrations';
import type {
  AutomationTriggerType,
  AutomationWorkflowRunRecord,
  CaseRecord,
  DocumentRecord,
  EmailDraftCategory,
  EmailDraftRecord,
  IntegrationSettingsRecord,
  IntegrationWorkflowSettings,
  TaskRecord,
} from '../../shared/types';
import {
  connectorRegistry,
  OAuthTokensSchema,
} from '../integrations/connectorFramework';
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
} from '../integrations/credentialVault';
import {
  type IntegrationConnectionRecord,
  mutateDb,
  readDb,
  recordAuditEvent,
} from '../data/store';
import {
  type EmailDraftAiGenerator,
  generateEmailDraftWithAI,
} from './emailDraftAi';

export const DEFAULT_WORKFLOW_SETTINGS: IntegrationWorkflowSettings = {
  caseUpdateEmailDraft: true,
  missingDocumentRequest: true,
  calendarDeadlineReminders: true,
  meetingCaseLinking: true,
};

export function sanitizeTimeZone(raw?: string | null): string {
  const candidate = (raw ?? '').trim() || 'UTC';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function dateKeyInTimeZone(dateInput: Date | string, timeZone: string): string {
  const tz = sanitizeTimeZone(timeZone);
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getIntegrationSettingsForOrg(
  orgId: string,
  providerId: string
): IntegrationSettingsRecord {
  const db = readDb();
  const existing = (db.integrationSettings ?? []).find(
    (s) => s.orgId === orgId && s.providerId === providerId
  );
  if (existing) {
    return existing;
  }
  return {
    id: `ints_default_${providerId}`,
    orgId,
    providerId,
    syncFrequency: 'manual',
    defaultTimezone: 'UTC',
    workflows: { ...DEFAULT_WORKFLOW_SETTINGS },
    updatedByUserId: 'system',
    updatedAt: new Date(0).toISOString(),
  };
}

export function getWorkspaceIntegrationSecret(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw Object.assign(new Error(`Platform service is not configured (${name}).`), {
      statusCode: 503,
    });
  }
  return value;
}

export function loadConnectedIntegrationForUser(
  orgId: string,
  userId: string,
  providerId: string,
  actionLabel: string
): {
  conn: IntegrationConnectionRecord;
  tokens: ReturnType<typeof OAuthTokensSchema.parse>;
  credKey: string;
} {
  const db = readDb();
  const conn = (db.integrationConnections ?? []).find(
    (c) => c.orgId === orgId && c.providerId === providerId && c.status === 'connected'
  );
  if (!conn) {
    throw Object.assign(new Error('This provider is not connected to the organization.'), {
      statusCode: 404,
    });
  }
  if (conn.connectedByUserId !== userId) {
    throw Object.assign(
      new Error(`Only the user who authorized this provider may ${actionLabel}.`),
      { statusCode: 403 }
    );
  }
  const cred = (db.integrationCredentials ?? []).find(
    (item) => item.orgId === orgId && item.connectionId === conn.id
  );
  if (!cred) {
    throw Object.assign(new Error('Encrypted provider credentials are unavailable.'), {
      statusCode: 503,
    });
  }
  const credKey = getWorkspaceIntegrationSecret('INTEGRATION_CREDENTIALS_KEY');
  const tokens = OAuthTokensSchema.parse({
    accessToken: decryptIntegrationSecret(JSON.parse(cred.encryptedAccessToken), credKey),
    refreshToken: cred.encryptedRefreshToken
      ? decryptIntegrationSecret(JSON.parse(cred.encryptedRefreshToken), credKey)
      : undefined,
    expiresAt: cred.tokenExpiresAt ?? undefined,
    scopes: conn.grantedScopes ?? [],
  });
  return { conn, tokens, credKey };
}

export function persistRotatedWorkspaceTokens(
  orgId: string,
  connectionId: string,
  credKey: string,
  next: { accessToken: string; refreshToken?: string; expiresAt?: string }
): void {
  mutateDb((db) => {
    const cred = (db.integrationCredentials ?? []).find(
      (item) => item.orgId === orgId && item.connectionId === connectionId
    );
    if (!cred) return;
    cred.encryptedAccessToken = JSON.stringify(encryptIntegrationSecret(next.accessToken, credKey));
    cred.encryptedRefreshToken = next.refreshToken
      ? JSON.stringify(encryptIntegrationSecret(next.refreshToken, credKey))
      : null;
    cred.tokenExpiresAt = next.expiresAt ?? null;
    cred.rotatedAt = new Date().toISOString();
  });
}

export function getProviderCapabilitySummary(
  providerId: string,
  grantedScopes: string[] = []
): {
  grantedScopes: string[];
  gmailReadBodyAuthorized: boolean;
  gmailSendAuthorized: boolean;
  calendarWriteAuthorized: boolean;
  availableCapabilities: Array<{
    key: string;
    label: string;
    description: string;
    scope: string;
    granted: boolean;
    incremental: boolean;
  }>;
} {
  const gmailReadBodyAuthorized = grantedScopes.includes(GMAIL_INCREMENTAL_SCOPES.readonly);
  const gmailSendAuthorized = grantedScopes.includes(GMAIL_INCREMENTAL_SCOPES.send);
  const calendarWriteAuthorized = grantedScopes.includes(CALENDAR_INCREMENTAL_SCOPES.events);

  if (providerId === 'gmail') {
    return {
      grantedScopes,
      gmailReadBodyAuthorized,
      gmailSendAuthorized,
      calendarWriteAuthorized: false,
      availableCapabilities: [
        {
          key: 'metadata',
          label: 'Email headers & metadata',
          description: 'Read sender, recipient, subject, and timestamps without accessing message bodies.',
          scope: GMAIL_INCREMENTAL_SCOPES.metadata,
          granted:
            grantedScopes.includes(GMAIL_INCREMENTAL_SCOPES.metadata) || gmailReadBodyAuthorized,
          incremental: false,
        },
        {
          key: 'readonly',
          label: 'Read authorized email bodies',
          description: 'Allow authorized users to inspect full email message previews inside Email Operations.',
          scope: GMAIL_INCREMENTAL_SCOPES.readonly,
          granted: gmailReadBodyAuthorized,
          incremental: true,
        },
        {
          key: 'send',
          label: 'Send human-approved emails',
          description: 'Send finalized, explicitly approved email drafts through your Gmail account.',
          scope: GMAIL_INCREMENTAL_SCOPES.send,
          granted: gmailSendAuthorized,
          incremental: true,
        },
      ],
    };
  }

  if (providerId === 'google-calendar') {
    return {
      grantedScopes,
      gmailReadBodyAuthorized: false,
      gmailSendAuthorized: false,
      calendarWriteAuthorized,
      availableCapabilities: [
        {
          key: 'readonly',
          label: 'Read calendar events',
          description: 'Display Today’s Schedule, upcoming deadlines, and case-linked meetings.',
          scope: CALENDAR_INCREMENTAL_SCOPES.readonly,
          granted:
            grantedScopes.includes(CALENDAR_INCREMENTAL_SCOPES.readonly) ||
            calendarWriteAuthorized,
          incremental: false,
        },
        {
          key: 'events',
          label: 'Create & edit calendar events',
          description: 'Schedule or update Google Calendar events with explicit user confirmation.',
          scope: CALENDAR_INCREMENTAL_SCOPES.events,
          granted: calendarWriteAuthorized,
          incremental: true,
        },
      ],
    };
  }

  const adapter = connectorRegistry.get(providerId);
  return {
    grantedScopes,
    gmailReadBodyAuthorized,
    gmailSendAuthorized,
    calendarWriteAuthorized,
    availableCapabilities: (adapter?.requiredScopes ?? []).map((scope) => ({
      key: scope,
      label: scope,
      description: 'Base authorized provider permission.',
      scope,
      granted: grantedScopes.includes(scope),
      incremental: false,
    })),
  };
}

export async function triggerAutomatedWorkflow(params: {
  orgId: string;
  orgName: string;
  actorUserId: string;
  actorName: string;
  actorRole: 'admin' | 'supervisor' | 'specialist' | 'operator';
  triggerType: AutomationTriggerType;
  caseRecord: CaseRecord | null;
  documents: DocumentRecord[];
  recipientEmail?: string;
  instructions?: string;
  externalEventId?: string;
  eventSummary?: string;
  eventStartIso?: string;
  timeZone?: string;
  aiGenerator?: EmailDraftAiGenerator;
}): Promise<{
  workflowRun: AutomationWorkflowRunRecord;
  emailDraft: EmailDraftRecord | null;
  reminderTask: TaskRecord | null;
}> {
  const aiGen = params.aiGenerator ?? generateEmailDraftWithAI;
  const now = new Date().toISOString();

  if (params.triggerType === 'case_update' || params.triggerType === 'missing_document') {
    if (!params.caseRecord) {
      throw Object.assign(
        new Error('A linked EXPERTOS case is required for this workflow.'),
        { statusCode: 400 }
      );
    }

    const category: EmailDraftCategory =
      params.triggerType === 'missing_document' ? 'document_request' : 'case_update';

    const generated = await aiGen({
      caseRecord: params.caseRecord,
      documents: params.documents,
      category,
      recipientEmail: params.recipientEmail,
      recipientName: params.caseRecord.counterpartyName,
      instructions: params.instructions,
      orgName: params.orgName,
      senderName: params.actorName,
    });

    const workflowId = `wfr_${crypto.randomUUID()}`;
    const draftId = `emdr_${crypto.randomUUID()}`;

    const saved = mutateDb((db) => {
      db.emailDrafts ??= [];
      db.automationWorkflowRuns ??= [];
      db.integrationActivityLogs ??= [];

      const draft: EmailDraftRecord = {
        id: draftId,
        orgId: params.orgId,
        providerId: 'gmail',
        caseId: params.caseRecord!.id,
        caseReferenceCode: params.caseRecord!.referenceCode,
        workflowRunId: workflowId,
        category,
        recipientEmail: params.recipientEmail?.trim() ?? '',
        recipientName: params.caseRecord!.counterpartyName,
        subject: generated.subject,
        body: generated.body,
        aiGenerated: true,
        aiModelUsed: generated.modelUsed,
        aiRationale: generated.rationale,
        status: 'awaiting_approval',
        createdByUserId: params.actorUserId,
        createdByName: params.actorName,
        approvedByUserId: null,
        approvedByName: null,
        approvedAt: null,
        approvalNotes: null,
        sentAt: null,
        gmailMessageId: null,
        gmailThreadId: null,
        deliveryStatus: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      };

      const run: AutomationWorkflowRunRecord = {
        id: workflowId,
        orgId: params.orgId,
        triggerType: params.triggerType,
        status: 'awaiting_approval',
        title:
          params.triggerType === 'missing_document'
            ? `Document request draft · ${params.caseRecord!.referenceCode}`
            : `Case update draft · ${params.caseRecord!.referenceCode}`,
        summary: `AI prepared a ${category.replace('_', ' ')} email for ${params.caseRecord!.counterpartyName}. Human approval is required before Gmail sends it.`,
        caseId: params.caseRecord!.id,
        caseReferenceCode: params.caseRecord!.referenceCode,
        taskId: null,
        emailDraftId: draft.id,
        externalEventId: null,
        aiGenerated: true,
        createdByUserId: params.actorUserId,
        createdByName: params.actorName,
        resolvedByUserId: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      db.emailDrafts.unshift(draft);
      db.automationWorkflowRuns.unshift(run);
      db.integrationActivityLogs.unshift({
        id: `inta_${crypto.randomUUID()}`,
        orgId: params.orgId,
        connectionId: null,
        providerId: 'gmail',
        actorUserId: params.actorUserId,
        action: 'workflow_draft_prepared',
        outcome: 'success',
        summary: `AI prepared ${category.replace('_', ' ')} draft for ${params.caseRecord!.referenceCode} awaiting human approval.`,
        metadata: { draftId: draft.id, workflowRunId: run.id, caseId: params.caseRecord!.id },
        createdAt: now,
      });

      recordAuditEvent(db, {
        orgId: params.orgId,
        caseId: params.caseRecord!.id,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
        actorRole: params.actorRole,
        eventType: 'integration.workflow_draft_created',
        summary: `AI prepared ${category} draft (${draft.id}) for ${params.caseRecord!.referenceCode}; awaiting human approval.`,
      });

      return { workflowRun: run, emailDraft: draft, reminderTask: null };
    });

    return saved;
  }

  if (params.triggerType === 'upcoming_deadline') {
    const workflowId = `wfr_${crypto.randomUUID()}`;
    const saved = mutateDb((db) => {
      db.automationWorkflowRuns ??= [];
      db.integrationActivityLogs ??= [];

      const c = params.caseRecord
        ? db.cases.find((item) => item.id === params.caseRecord!.id && item.orgId === params.orgId)
        : null;
      const dueDate =
        params.eventStartIso?.slice(0, 10) ||
        c?.dueDate ||
        dateKeyInTimeZone(new Date(Date.now() + 2 * 86400 * 1000), params.timeZone ?? 'UTC');

      const reminderTask: TaskRecord = {
        id: `tsk_${crypto.randomUUID()}`,
        orgId: params.orgId,
        caseId: c ? c.id : null,
        caseReferenceCode: c ? c.referenceCode : null,
        industry: c ? c.industry : db.organizations.find((o) => o.id === params.orgId)?.primaryIndustry ?? 'trade',
        title: params.eventSummary?.trim()
          ? `Deadline reminder: ${params.eventSummary.trim()}`
          : c
            ? `Deadline reminder: ${c.referenceCode} · ${c.title}`
            : 'Upcoming deadline reminder',
        description:
          params.instructions?.trim() ||
          `Automated EXPERTOS deadline reminder highlighted for Overview (due ${dueDate}).`,
        status: 'todo',
        priority: 'high',
        assignedUserId: c?.assignedUserId ?? params.actorUserId,
        assignedUserName: c?.assignedUserName ?? params.actorName,
        dueDate,
        associatedDocumentIds: [],
        aiRecommendation: 'Review upcoming deadline and verify required deliverables before cutoff.',
        requiresHumanApproval: false,
        createdByUserId: params.actorUserId,
        createdAt: now,
        updatedAt: now,
      };
      db.tasks.unshift(reminderTask);

      const run: AutomationWorkflowRunRecord = {
        id: workflowId,
        orgId: params.orgId,
        triggerType: 'upcoming_deadline',
        status: 'completed',
        title: reminderTask.title,
        summary: `Created EXPERTOS reminder task due ${dueDate} and highlighted in Overview.`,
        caseId: reminderTask.caseId,
        caseReferenceCode: reminderTask.caseReferenceCode,
        taskId: reminderTask.id,
        emailDraftId: null,
        externalEventId: params.externalEventId ?? null,
        aiGenerated: false,
        createdByUserId: params.actorUserId,
        createdByName: params.actorName,
        resolvedByUserId: params.actorUserId,
        resolvedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      db.automationWorkflowRuns.unshift(run);

      db.integrationActivityLogs.unshift({
        id: `inta_${crypto.randomUUID()}`,
        orgId: params.orgId,
        connectionId: null,
        providerId: 'google-calendar',
        actorUserId: params.actorUserId,
        action: 'deadline_reminder_created',
        outcome: 'success',
        summary: `Created reminder task "${reminderTask.title}" due ${dueDate}.`,
        createdAt: now,
      });

      recordAuditEvent(db, {
        orgId: params.orgId,
        caseId: reminderTask.caseId,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
        actorRole: params.actorRole,
        eventType: 'integration.deadline_reminder_created',
        summary: `Created deadline reminder task (${reminderTask.id}) due ${dueDate}.`,
      });

      return { workflowRun: run, emailDraft: null, reminderTask };
    });

    return saved;
  }

  // calendar_meeting
  if (!params.externalEventId) {
    throw Object.assign(
      new Error('externalEventId is required for the calendar_meeting workflow.'),
      { statusCode: 400 }
    );
  }
  const workflowId = `wfr_${crypto.randomUUID()}`;
  return mutateDb((db) => {
    db.calendarCaseLinks ??= [];
    db.automationWorkflowRuns ??= [];
    db.integrationActivityLogs ??= [];

    const c = params.caseRecord
      ? db.cases.find((item) => item.id === params.caseRecord!.id && item.orgId === params.orgId)
      : null;

    let existingLink = db.calendarCaseLinks.find(
      (l) => l.orgId === params.orgId && l.externalEventId === params.externalEventId
    );
    if (!existingLink) {
      existingLink = {
        id: `clnk_${crypto.randomUUID()}`,
        orgId: params.orgId,
        providerId: 'google-calendar',
        externalEventId: params.externalEventId!,
        eventSummary: params.eventSummary?.trim() || 'Linked calendar meeting',
        eventStartIso: params.eventStartIso?.trim() || now,
        caseId: c ? c.id : null,
        caseReferenceCode: c ? c.referenceCode : null,
        taskId: null,
        reminderTaskId: null,
        linkedByUserId: params.actorUserId,
        linkedAt: now,
      };
      db.calendarCaseLinks.unshift(existingLink);
    } else if (c) {
      existingLink.caseId = c.id;
      existingLink.caseReferenceCode = c.referenceCode;
      existingLink.linkedByUserId = params.actorUserId;
      existingLink.linkedAt = now;
    }

    const run: AutomationWorkflowRunRecord = {
      id: workflowId,
      orgId: params.orgId,
      triggerType: 'calendar_meeting',
      status: 'completed',
      title: `Meeting linked · ${existingLink.eventSummary}`,
      summary: c
        ? `Linked meeting "${existingLink.eventSummary}" to case ${c.referenceCode} and highlighted in Overview.`
        : `Highlighted meeting "${existingLink.eventSummary}" in Overview.`,
      caseId: c ? c.id : null,
      caseReferenceCode: c ? c.referenceCode : null,
      taskId: null,
      emailDraftId: null,
      externalEventId: existingLink.externalEventId,
      aiGenerated: false,
      createdByUserId: params.actorUserId,
      createdByName: params.actorName,
      resolvedByUserId: params.actorUserId,
      resolvedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.automationWorkflowRuns.unshift(run);
    db.integrationActivityLogs.unshift({
      id: `inta_${crypto.randomUUID()}`,
      orgId: params.orgId,
      connectionId: null,
      providerId: 'google-calendar',
      actorUserId: params.actorUserId,
      action: 'meeting_linked',
      outcome: 'success',
      summary: run.summary,
      createdAt: now,
    });

    recordAuditEvent(db, {
      orgId: params.orgId,
      caseId: c ? c.id : null,
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      eventType: 'integration.meeting_linked',
      summary: run.summary,
    });

    return { workflowRun: run, emailDraft: null, reminderTask: null };
  });
}

export async function maybeRunBackgroundCaseHook(params: {
  orgId: string;
  actorUserId: string;
  actorName: string;
  actorRole: 'admin' | 'supervisor' | 'specialist' | 'operator';
  caseRecord: CaseRecord;
  triggerType: 'case_update' | 'missing_document';
}): Promise<void> {
  try {
    const db = readDb();
    const gmailSettings = getIntegrationSettingsForOrg(params.orgId, 'gmail');
    const enabled =
      params.triggerType === 'case_update'
        ? gmailSettings.workflows.caseUpdateEmailDraft
        : gmailSettings.workflows.missingDocumentRequest;
    const hasGmailConn = (db.integrationConnections ?? []).some(
      (c) => c.orgId === params.orgId && c.providerId === 'gmail' && c.status === 'connected'
    );
    if (!enabled || !hasGmailConn) return;

    const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return;

    const org = db.organizations.find((o) => o.id === params.orgId);
    const docs = db.documents.filter(
      (d) => d.orgId === params.orgId && d.caseId === params.caseRecord.id
    );

    await triggerAutomatedWorkflow({
      orgId: params.orgId,
      orgName: org?.name ?? 'Organization',
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      triggerType: params.triggerType,
      caseRecord: params.caseRecord,
      documents: docs,
    });
  } catch (err) {
    console.warn(
      '[integrations.workflow.background]',
      err instanceof Error ? err.message : 'Background workflow draft skipped.'
    );
  }
}
