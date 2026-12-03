import crypto from 'node:crypto';
import { Router } from 'express';
import {
  CalendarEventCreateSchema,
  CalendarEventLinkSchema,
  CalendarEventUpdateSchema,
  EmailDraftApproveSchema,
  EmailDraftCreateSchema,
  EmailDraftSendSchema,
  EmailDraftUpdateSchema,
  IntegrationSettingsPatchSchema,
  integrationProvider,
  WorkflowDecisionSchema,
  WorkflowRunRequestSchema,
} from '../../shared/integrations';
import type {
  CalendarEventView,
  EmailDraftRecord,
  IntegrationOverviewSummary,
  IntegrationSettingsRecord,
} from '../../shared/types';
import {
  mutateDb,
  readDb,
  recordAuditEvent,
} from '../data/store';
import { freshOAuthTokens } from '../integrations/connectorFramework';
import {
  googleCalendarAdapter,
  googleGmailAdapter,
} from '../integrations/registerAdapters';
import {
  type AuthenticatedRequest,
  requireAuth,
  requireOrgMember,
  requireRole,
} from '../services/auth';
import {
  type EmailDraftAiGenerator,
  generateEmailDraftWithAI,
} from '../services/emailDraftAi';
import {
  dateKeyInTimeZone,
  DEFAULT_WORKFLOW_SETTINGS,
  getIntegrationSettingsForOrg,
  getProviderCapabilitySummary,
  loadConnectedIntegrationForUser,
  persistRotatedWorkspaceTokens,
  sanitizeTimeZone,
  triggerAutomatedWorkflow,
} from '../services/integrationOpsService';

export function createIntegrationOpsRouter(deps?: {
  aiGenerator?: EmailDraftAiGenerator;
}): Router {
  const router = Router();
  const aiGen = deps?.aiGenerator ?? generateEmailDraftWithAI;

  // 1. Overview Integration Summary (Today's Schedule, Deadlines, Emails Awaiting Approval, Pending Workflows, Activity)
  router.get(
    '/overview-summary',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const userId = req.authUser!.id;
      const role = req.activeOrgRole!;
      const db = readDb();

      const calendarSettings = getIntegrationSettingsForOrg(orgId, 'google-calendar');
      const requestedTz = typeof req.query.tz === 'string' ? req.query.tz : undefined;
      const timeZone = sanitizeTimeZone(requestedTz || calendarSettings.defaultTimezone);
      const todayKey = dateKeyInTimeZone(new Date(), timeZone);

      const gmailConn = (db.integrationConnections ?? []).find(
        (c) => c.orgId === orgId && c.providerId === 'gmail' && c.status === 'connected'
      );
      const gmailCaps = getProviderCapabilitySummary('gmail', gmailConn?.grantedScopes ?? []);

      const calConn = (db.integrationConnections ?? []).find(
        (c) => c.orgId === orgId && c.providerId === 'google-calendar' && c.status === 'connected'
      );
      const calCaps = getProviderCapabilitySummary('google-calendar', calConn?.grantedScopes ?? []);

      let calendarEvents: CalendarEventView[] = [];
      let calendarError: string | null = null;

      if (calConn) {
        if (calConn.connectedByUserId !== userId) {
          calendarError = 'Google Calendar is connected by another organization admin.';
        } else {
          try {
            const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
              orgId,
              userId,
              'google-calendar',
              'load calendar events'
            );
            const fresh = await freshOAuthTokens({
              tenantConnectionKey: `${orgId}:${conn.id}`,
              tokens,
              adapter: googleCalendarAdapter,
              persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
            });
            const minDate = new Date(Date.now() - 2 * 86400 * 1000).toISOString();
            const maxDate = new Date(Date.now() + 14 * 86400 * 1000).toISOString();
            const listed = await googleCalendarAdapter.listCalendarEvents(fresh, {
              timeMin: minDate,
              timeMax: maxDate,
              timeZone,
              maxResults: 30,
            });
            const links = (db.calendarCaseLinks ?? []).filter((l) => l.orgId === orgId);

            calendarEvents = listed.items.map((ev) => {
              const allDay = Boolean(ev.start?.date && !ev.start?.dateTime);
              const startIso = ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T00:00:00` : new Date().toISOString());
              const endIso = ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T23:59:59` : startIso);
              const eventKey = allDay && ev.start?.date ? ev.start.date : dateKeyInTimeZone(startIso, timeZone);
              const bucket: CalendarEventView['bucket'] =
                eventKey < todayKey ? 'overdue' : eventKey === todayKey ? 'today' : 'upcoming';
              const link = links.find((l) => l.externalEventId === ev.id);
              const linkedCase = link?.caseId
                ? db.cases.find((c) => c.id === link.caseId && c.orgId === orgId)
                : null;

              return {
                id: ev.id,
                summary: ev.summary || '(Untitled event)',
                description: ev.description || '',
                location: ev.location || '',
                startIso,
                endIso,
                allDay,
                timeZone: ev.start?.timeZone || listed.calendarTimeZone || timeZone,
                htmlLink: ev.htmlLink ?? null,
                status: ev.status || 'confirmed',
                attendeesCount: ev.attendees?.length ?? 0,
                bucket,
                linkedCaseId: linkedCase?.id ?? link?.caseId ?? null,
                linkedCaseReferenceCode: linkedCase?.referenceCode ?? link?.caseReferenceCode ?? null,
                linkedTaskId: link?.taskId ?? null,
                reminderTaskId: link?.reminderTaskId ?? null,
              };
            });
          } catch (err) {
            calendarError =
              err instanceof Error ? err.message : 'Unable to load Google Calendar schedule.';
          }
        }
      }

      const orgCases = db.cases.filter((c) => c.orgId === orgId);
      const orgTasks = db.tasks.filter((t) => t.orgId === orgId);

      const todaySchedule: IntegrationOverviewSummary['todaySchedule'] = [
        ...calendarEvents
          .filter((ev) => ev.bucket === 'today')
          .map((ev) => ({
            id: `cal_${ev.id}`,
            source: 'calendar' as const,
            title: ev.summary,
            subtitle: ev.linkedCaseReferenceCode
              ? `Google Calendar · Linked to ${ev.linkedCaseReferenceCode}`
              : ev.location || 'Google Calendar meeting',
            startIso: ev.startIso,
            endIso: ev.endIso,
            htmlLink: ev.htmlLink,
            caseId: ev.linkedCaseId,
            caseReferenceCode: ev.linkedCaseReferenceCode,
            taskId: ev.linkedTaskId,
            externalEventId: ev.id,
            status: 'today' as const,
          })),
        ...orgTasks
          .filter((t) => t.status !== 'completed' && t.dueDate === todayKey)
          .map((t) => ({
            id: `tsk_${t.id}`,
            source: 'task' as const,
            title: t.title,
            subtitle: `Task${t.caseReferenceCode ? ` · ${t.caseReferenceCode}` : ''} · ${t.assignedUserName || 'Unassigned'}`,
            startIso: `${t.dueDate}T09:00:00`,
            caseId: t.caseId,
            caseReferenceCode: t.caseReferenceCode,
            taskId: t.id,
            status: 'today' as const,
          })),
        ...orgCases
          .filter(
            (c) =>
              c.status !== 'closed' &&
              c.status !== 'approved' &&
              c.dueDate === todayKey
          )
          .map((c) => ({
            id: `case_${c.id}`,
            source: 'case' as const,
            title: `${c.referenceCode} · ${c.title}`,
            subtitle: `Case due today · ${c.counterpartyName}`,
            startIso: `${c.dueDate}T17:00:00`,
            caseId: c.id,
            caseReferenceCode: c.referenceCode,
            status: 'today' as const,
          })),
      ].slice(0, 12);

      const upcomingDeadlines: IntegrationOverviewSummary['upcomingDeadlines'] = [
        ...orgTasks
          .filter((t) => t.status !== 'completed' && Boolean(t.dueDate))
          .map((t) => {
            const due = String(t.dueDate).slice(0, 10);
            const status: 'overdue' | 'due_today' | 'upcoming' =
              due < todayKey ? 'overdue' : due === todayKey ? 'due_today' : 'upcoming';
            return {
              id: `dl_task_${t.id}`,
              source: 'task' as const,
              title: t.title,
              subtitle: `Task · ${t.assignedUserName || 'Unassigned'}`,
              dueDate: due,
              status,
              priority: t.priority,
              caseId: t.caseId,
              caseReferenceCode: t.caseReferenceCode,
              taskId: t.id,
            };
          }),
        ...orgCases
          .filter((c) => c.status !== 'closed' && c.status !== 'approved' && Boolean(c.dueDate))
          .map((c) => {
            const due = String(c.dueDate).slice(0, 10);
            const status: 'overdue' | 'due_today' | 'upcoming' =
              due < todayKey ? 'overdue' : due === todayKey ? 'due_today' : 'upcoming';
            return {
              id: `dl_case_${c.id}`,
              source: 'case' as const,
              title: `${c.referenceCode} · ${c.title}`,
              subtitle: `Case · ${c.counterpartyName}`,
              dueDate: due,
              status,
              priority: c.priority,
              caseId: c.id,
              caseReferenceCode: c.referenceCode,
            };
          }),
        ...calendarEvents
          .filter((ev) => ev.bucket !== 'overdue')
          .slice(0, 6)
          .map((ev) => ({
            id: `dl_cal_${ev.id}`,
            source: 'calendar' as const,
            title: ev.summary,
            subtitle: ev.linkedCaseReferenceCode
              ? `Calendar · Linked to ${ev.linkedCaseReferenceCode}`
              : 'Calendar event',
            dueDate: ev.allDay ? ev.startIso.slice(0, 10) : dateKeyInTimeZone(ev.startIso, timeZone),
            status: ev.bucket === 'today' ? ('due_today' as const) : ('upcoming' as const),
            caseId: ev.linkedCaseId,
            caseReferenceCode: ev.linkedCaseReferenceCode,
            externalEventId: ev.id,
          })),
      ]
        .sort((a, b) => {
          const rank = { overdue: 0, due_today: 1, upcoming: 2 };
          if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
          return a.dueDate.localeCompare(b.dueDate);
        })
        .slice(0, 10);

      const emailsAwaitingApproval = (db.emailDrafts ?? [])
        .filter(
          (d) =>
            d.orgId === orgId &&
            (d.status === 'awaiting_approval' || d.status === 'approved')
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 8);

      const pendingAutomationApprovals = (db.automationWorkflowRuns ?? [])
        .filter((r) => r.orgId === orgId && r.status === 'awaiting_approval')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 8);

      const recentIntegrationActivity = (
        role === 'admin' || role === 'supervisor'
          ? (db.integrationActivityLogs ?? []).filter((a) => a.orgId === orgId)
          : (db.integrationActivityLogs ?? []).filter(
              (a) => a.orgId === orgId && a.actorUserId === userId
            )
      )
        .slice(0, 10)
        .map((a) => ({
          id: a.id,
          providerId: a.providerId,
          action: a.action,
          outcome: a.outcome,
          summary: a.summary,
          createdAt: a.createdAt,
        }));

      const summary: IntegrationOverviewSummary = {
        timeZone,
        calendarConnected: Boolean(calConn),
        calendarWriteAuthorized: calCaps.calendarWriteAuthorized,
        calendarError,
        gmailConnected: Boolean(gmailConn),
        gmailSendAuthorized: gmailCaps.gmailSendAuthorized,
        gmailReadBodyAuthorized: gmailCaps.gmailReadBodyAuthorized,
        todaySchedule,
        upcomingDeadlines,
        emailsAwaitingApproval,
        pendingAutomationApprovals,
        recentIntegrationActivity,
      };

      res.json(summary);
    }
  );

  // 2. Integration Management Details & Settings
  router.get(
    '/:providerId/manage',
    requireAuth,
    requireOrgMember,
    (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const userId = req.authUser!.id;
      const role = req.activeOrgRole!;
      const providerId = String(req.params.providerId ?? '').trim();
      const provider = integrationProvider(providerId);
      if (!provider) {
        res.status(404).json({ error: 'Integration provider not found.' });
        return;
      }

      const db = readDb();
      const connection = (db.integrationConnections ?? []).find(
        (c) => c.orgId === orgId && c.providerId === providerId && c.status !== 'revoked'
      );
      const settings = getIntegrationSettingsForOrg(orgId, providerId);
      const capabilities = getProviderCapabilitySummary(
        providerId,
        connection?.grantedScopes ?? []
      );
      const activity = (db.integrationActivityLogs ?? [])
        .filter(
          (a) =>
            a.orgId === orgId &&
            a.providerId === providerId &&
            (role === 'admin' || role === 'supervisor' || a.actorUserId === userId)
        )
        .slice(0, 20);

      res.json({
        provider,
        connection: connection
          ? {
              id: connection.id,
              status: connection.status,
              externalAccountRef: connection.externalAccountRef,
              connectedAt: connection.connectedAt,
              lastSyncAt: connection.lastSyncAt,
              lastSuccessfulSyncAt: connection.lastSuccessfulSyncAt,
              lastErrorCode: connection.lastErrorCode,
              lastErrorAt: connection.lastErrorAt,
              connectedByMe: connection.connectedByUserId === userId,
            }
          : null,
        settings,
        capabilities,
        activity,
      });
    }
  );

  router.patch(
    '/:providerId/settings',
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

      const parsed = IntegrationSettingsPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid integration settings payload.' });
        return;
      }

      const nextTz =
        parsed.data.defaultTimezone !== undefined
          ? sanitizeTimeZone(parsed.data.defaultTimezone)
          : undefined;

      const updated = mutateDb((db) => {
        db.integrationSettings ??= [];
        db.integrationActivityLogs ??= [];
        const now = new Date().toISOString();
        let record = db.integrationSettings.find(
          (s) => s.orgId === orgId && s.providerId === providerId
        );
        if (!record) {
          const created: IntegrationSettingsRecord = {
            id: `ints_${crypto.randomUUID()}`,
            orgId,
            providerId,
            syncFrequency: parsed.data.syncFrequency ?? 'manual',
            defaultTimezone: nextTz ?? 'UTC',
            workflows: {
              ...DEFAULT_WORKFLOW_SETTINGS,
              ...(parsed.data.workflows ?? {}),
            },
            updatedByUserId: user.id,
            updatedAt: now,
          };
          db.integrationSettings.push(created);
          record = created;
        } else {
          if (parsed.data.syncFrequency) record.syncFrequency = parsed.data.syncFrequency;
          if (nextTz) record.defaultTimezone = nextTz;
          if (parsed.data.workflows) {
            record.workflows = {
              ...record.workflows,
              ...parsed.data.workflows,
            };
          }
          record.updatedByUserId = user.id;
          record.updatedAt = now;
        }

        db.integrationActivityLogs.unshift({
          id: `inta_${crypto.randomUUID()}`,
          orgId,
          connectionId: null,
          providerId,
          actorUserId: user.id,
          action: 'settings_updated',
          outcome: 'success',
          summary: `Updated sync frequency (${record.syncFrequency}), timezone (${record.defaultTimezone}), and workflow triggers.`,
          createdAt: now,
        });

        recordAuditEvent(db, {
          orgId,
          caseId: null,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'integration.settings_updated',
          summary: `Updated integration settings for ${provider.name}.`,
        });

        return record;
      });

      res.json({ settings: updated });
    }
  );

  // 3. Gmail Email Operations
  router.get(
    '/gmail/inbox',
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
          'read authorized Gmail messages'
        );
        const fresh = await freshOAuthTokens({
          tenantConnectionKey: `${orgId}:${conn.id}`,
          tokens,
          adapter: googleGmailAdapter,
          persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
        });
        const maxResults = Math.min(20, Math.max(1, Number(req.query.maxResults) || 10));
        const messages = await googleGmailAdapter.getRecentMessages(fresh, { maxResults });
        const capabilities = getProviderCapabilitySummary('gmail', conn.grantedScopes);

        res.json({
          accountEmail: conn.externalAccountRef,
          messages,
          contentIncluded: capabilities.gmailReadBodyAuthorized,
          sendAuthorized: capabilities.gmailSendAuthorized,
          grantedScopes: conn.grantedScopes,
        });
      } catch (err) {
        const statusCode =
          (err as { statusCode?: number; status?: number }).statusCode ||
          (err as { status?: number }).status ||
          500;
        res.status(statusCode).json({
          error: err instanceof Error ? err.message : 'Unable to load Gmail messages.',
        });
      }
    }
  );

  router.get(
    '/gmail/drafts',
    requireAuth,
    requireOrgMember,
    (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const db = readDb();
      const drafts = (db.emailDrafts ?? [])
        .filter((d) => d.orgId === orgId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      res.json({ drafts });
    }
  );

  router.post(
    '/gmail/drafts',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const parsed = EmailDraftCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid email draft payload.' });
        return;
      }

      const db = readDb();
      const org = db.organizations.find((o) => o.id === orgId);
      const caseRecord = parsed.data.caseId
        ? db.cases.find((c) => c.id === parsed.data.caseId && c.orgId === orgId) ?? null
        : null;
      if (parsed.data.caseId && !caseRecord) {
        res.status(404).json({ error: 'Referenced case not found in organization.' });
        return;
      }

      const caseDocs = caseRecord
        ? db.documents.filter((d) => d.orgId === orgId && d.caseId === caseRecord.id)
        : [];

      let subject = parsed.data.subject?.trim() ?? '';
      let body = parsed.data.body?.trim() ?? '';
      let aiGenerated = false;
      let aiModelUsed: string | null = null;
      let aiRationale: string | null = null;

      if (parsed.data.generateWithAi) {
        try {
          const generated = await aiGen({
            caseRecord,
            documents: caseDocs,
            category: parsed.data.category,
            recipientEmail: parsed.data.recipientEmail,
            recipientName: parsed.data.recipientName,
            instructions: parsed.data.instructions,
            orgName: org?.name ?? 'Organization',
            senderName: user.fullName,
          });
          subject = generated.subject;
          body = generated.body;
          aiGenerated = true;
          aiModelUsed = generated.modelUsed;
          aiRationale = generated.rationale;
        } catch (err) {
          const statusCode = (err as { statusCode?: number }).statusCode || 500;
          res.status(statusCode).json({
            error: err instanceof Error ? err.message : 'Unable to generate AI email draft.',
          });
          return;
        }
      }

      if (!subject || !body) {
        res.status(400).json({
          error: 'Subject and email body are required (or set generateWithAi: true).',
        });
        return;
      }

      const now = new Date().toISOString();
      const draft: EmailDraftRecord = mutateDb((mutableDb) => {
        mutableDb.emailDrafts ??= [];
        mutableDb.integrationActivityLogs ??= [];

        const record: EmailDraftRecord = {
          id: `emdr_${crypto.randomUUID()}`,
          orgId,
          providerId: 'gmail',
          caseId: caseRecord?.id ?? null,
          caseReferenceCode: caseRecord?.referenceCode ?? null,
          workflowRunId: parsed.data.workflowRunId ?? null,
          category: parsed.data.category,
          recipientEmail: parsed.data.recipientEmail?.trim() ?? '',
          recipientName: (parsed.data.recipientName ?? caseRecord?.counterpartyName ?? '').trim(),
          subject,
          body,
          aiGenerated,
          aiModelUsed,
          aiRationale,
          status: parsed.data.submitForApproval ? 'awaiting_approval' : 'draft',
          createdByUserId: user.id,
          createdByName: user.fullName,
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

        mutableDb.emailDrafts.unshift(record);
        mutableDb.integrationActivityLogs.unshift({
          id: `inta_${crypto.randomUUID()}`,
          orgId,
          connectionId: null,
          providerId: 'gmail',
          actorUserId: user.id,
          action: aiGenerated ? 'ai_draft_prepared' : 'draft_created',
          outcome: 'success',
          summary: `${aiGenerated ? 'AI generated' : 'Created'} email draft "${record.subject}"${record.caseReferenceCode ? ` (${record.caseReferenceCode})` : ''}.`,
          createdAt: now,
        });

        recordAuditEvent(mutableDb, {
          orgId,
          caseId: record.caseId,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'email_draft.created',
          summary: `Prepared email draft "${record.subject}" (${record.status}).`,
        });

        return record;
      });

      res.status(201).json({ draft });
    }
  );

  router.patch(
    '/gmail/drafts/:draftId',
    requireAuth,
    requireOrgMember,
    (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const draftId = String(req.params.draftId ?? '').trim();
      const parsed = EmailDraftUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid email draft update payload.' });
        return;
      }

      const updated = mutateDb((db) => {
        db.emailDrafts ??= [];
        const draft = db.emailDrafts.find((d) => d.id === draftId && d.orgId === orgId);
        if (!draft) return null;
        if (draft.status === 'sent') {
          throw Object.assign(new Error('Sent emails cannot be modified.'), { statusCode: 409 });
        }

        const contentEdited =
          parsed.data.recipientEmail !== undefined ||
          parsed.data.recipientName !== undefined ||
          parsed.data.subject !== undefined ||
          parsed.data.body !== undefined;

        if (parsed.data.caseId !== undefined) {
          if (parsed.data.caseId === null) {
            draft.caseId = null;
            draft.caseReferenceCode = null;
          } else {
            const linked = db.cases.find((c) => c.id === parsed.data.caseId && c.orgId === orgId);
            if (!linked) {
              throw Object.assign(new Error('Referenced case not found.'), { statusCode: 404 });
            }
            draft.caseId = linked.id;
            draft.caseReferenceCode = linked.referenceCode;
          }
        }

        if (parsed.data.category !== undefined) draft.category = parsed.data.category;
        if (parsed.data.recipientEmail !== undefined) {
          draft.recipientEmail = parsed.data.recipientEmail.trim();
        }
        if (parsed.data.recipientName !== undefined) {
          draft.recipientName = parsed.data.recipientName.trim();
        }
        if (parsed.data.subject !== undefined) draft.subject = parsed.data.subject.trim();
        if (parsed.data.body !== undefined) draft.body = parsed.data.body.trim();

        // Any edit after human approval invalidates the approval and requires re-approval
        if (contentEdited && draft.status === 'approved') {
          draft.status = 'awaiting_approval';
          draft.approvedByUserId = null;
          draft.approvedByName = null;
          draft.approvedAt = null;
          draft.approvalNotes = null;
        } else if (parsed.data.status !== undefined) {
          draft.status = parsed.data.status;
        }

        draft.updatedAt = new Date().toISOString();

        recordAuditEvent(db, {
          orgId,
          caseId: draft.caseId,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'email_draft.updated',
          summary: `Edited email draft "${draft.subject}" (status: ${draft.status}).`,
        });

        return draft;
      });

      if (!updated) {
        res.status(404).json({ error: 'Email draft not found.' });
        return;
      }

      res.json({ draft: updated });
    }
  );

  router.post(
    '/gmail/drafts/:draftId/approve',
    requireAuth,
    requireOrgMember,
    requireRole(['admin', 'supervisor', 'specialist']),
    (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const draftId = String(req.params.draftId ?? '').trim();
      const parsed = EmailDraftApproveSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid approval payload.' });
        return;
      }

      const updated = mutateDb((db) => {
        db.emailDrafts ??= [];
        db.integrationActivityLogs ??= [];
        const draft = db.emailDrafts.find((d) => d.id === draftId && d.orgId === orgId);
        if (!draft) return null;
        if (draft.status === 'sent') {
          throw Object.assign(new Error('This email has already been sent.'), { statusCode: 409 });
        }
        if (!draft.recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.recipientEmail)) {
          throw Object.assign(
            new Error('A valid recipient email address is required before approving.'),
            { statusCode: 400 }
          );
        }

        const now = new Date().toISOString();
        draft.status = 'approved';
        draft.approvedByUserId = user.id;
        draft.approvedByName = user.fullName;
        draft.approvedAt = now;
        draft.approvalNotes = parsed.data.approvalNotes?.trim() || null;
        draft.updatedAt = now;

        db.integrationActivityLogs.unshift({
          id: `inta_${crypto.randomUUID()}`,
          orgId,
          connectionId: null,
          providerId: 'gmail',
          actorUserId: user.id,
          action: 'email_approved',
          outcome: 'success',
          summary: `Approved email draft "${draft.subject}" to ${draft.recipientEmail}. Ready for explicit send confirmation.`,
          createdAt: now,
        });

        recordAuditEvent(db, {
          orgId,
          caseId: draft.caseId,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'email_draft.approved',
          summary: `Approved outbound email "${draft.subject}" to ${draft.recipientEmail}.`,
        });

        return draft;
      });

      if (!updated) {
        res.status(404).json({ error: 'Email draft not found.' });
        return;
      }

      res.json({ draft: updated });
    }
  );

  router.post(
    '/gmail/drafts/:draftId/send',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const draftId = String(req.params.draftId ?? '').trim();

      const parsed = EmailDraftSendSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Explicit human send confirmation (confirmSend: true) is required before sending.',
        });
        return;
      }

      const db = readDb();
      const draft = (db.emailDrafts ?? []).find((d) => d.id === draftId && d.orgId === orgId);
      if (!draft) {
        res.status(404).json({ error: 'Email draft not found.' });
        return;
      }
      if (draft.status !== 'approved') {
        res.status(409).json({
          error: 'Human approval is required before sending this email externally.',
        });
        return;
      }

      try {
        const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
          orgId,
          user.id,
          'gmail',
          'send emails through Gmail'
        );
        const fresh = await freshOAuthTokens({
          tenantConnectionKey: `${orgId}:${conn.id}`,
          tokens,
          adapter: googleGmailAdapter,
          persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
        });

        const sentResult = await googleGmailAdapter.sendMessage(fresh, {
          to: draft.recipientEmail,
          recipientName: draft.recipientName,
          subject: draft.subject,
          body: draft.body,
        });

        const updatedDraft = mutateDb((mutableDb) => {
          mutableDb.emailDrafts ??= [];
          mutableDb.automationWorkflowRuns ??= [];
          mutableDb.integrationActivityLogs ??= [];
          const now = new Date().toISOString();
          const target = mutableDb.emailDrafts.find((d) => d.id === draftId && d.orgId === orgId)!;
          target.status = 'sent';
          target.sentAt = now;
          target.gmailMessageId = sentResult.messageId;
          target.gmailThreadId = sentResult.threadId;
          target.deliveryStatus = 'sent';
          target.errorMessage = null;
          target.updatedAt = now;

          if (target.workflowRunId) {
            const run = mutableDb.automationWorkflowRuns.find(
              (r) => r.id === target.workflowRunId && r.orgId === orgId
            );
            if (run && run.status !== 'completed') {
              run.status = 'completed';
              run.resolvedByUserId = user.id;
              run.resolvedAt = now;
              run.updatedAt = now;
            }
          }

          mutableDb.integrationActivityLogs.unshift({
            id: `inta_${crypto.randomUUID()}`,
            orgId,
            connectionId: conn.id,
            providerId: 'gmail',
            actorUserId: user.id,
            action: 'email_sent',
            outcome: 'success',
            summary: `Sent approved email "${target.subject}" to ${target.recipientEmail} (Gmail ID: ${sentResult.messageId}).`,
            metadata: { gmailMessageId: sentResult.messageId, caseId: target.caseId },
            createdAt: now,
          });

          recordAuditEvent(mutableDb, {
            orgId,
            caseId: target.caseId,
            actorUserId: user.id,
            actorName: user.fullName,
            actorRole: req.activeOrgRole!,
            eventType: 'email_draft.sent',
            summary: `Sent human-approved email "${target.subject}" to ${target.recipientEmail} via Gmail (${sentResult.messageId}).`,
          });

          return target;
        });

        res.json({ draft: updatedDraft });
      } catch (err) {
        const statusCode =
          (err as { statusCode?: number; status?: number }).statusCode ||
          (err as { status?: number }).status ||
          500;
        const code = (err as { code?: string }).code;
        const requiredScope = (err as { requiredScope?: string }).requiredScope;
        const message = err instanceof Error ? err.message : 'Unable to send email via Gmail.';

        if (code !== 'incremental_scope_required') {
          mutateDb((mutableDb) => {
            const target = (mutableDb.emailDrafts ?? []).find(
              (d) => d.id === draftId && d.orgId === orgId
            );
            if (target && target.status === 'approved') {
              target.deliveryStatus = 'failed';
              target.errorMessage = message;
              target.updatedAt = new Date().toISOString();
            }
            mutableDb.integrationActivityLogs ??= [];
            mutableDb.integrationActivityLogs.unshift({
              id: `inta_${crypto.randomUUID()}`,
              orgId,
              connectionId: null,
              providerId: 'gmail',
              actorUserId: user.id,
              action: 'email_send_failed',
              outcome: 'error',
              summary: message,
              createdAt: new Date().toISOString(),
            });
          });
        }

        res.status(statusCode).json({
          error: message,
          ...(code ? { code } : {}),
          ...(requiredScope ? { requiredScope } : {}),
        });
      }
    }
  );

  // 4. Google Calendar Smart Calendar Operations
  router.get(
    '/calendar/events',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const userId = req.authUser!.id;
      const db = readDb();
      const settings = getIntegrationSettingsForOrg(orgId, 'google-calendar');
      const timeZone = sanitizeTimeZone(
        (typeof req.query.tz === 'string' ? req.query.tz : undefined) || settings.defaultTimezone
      );
      const todayKey = dateKeyInTimeZone(new Date(), timeZone);

      try {
        const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
          orgId,
          userId,
          'google-calendar',
          'view authorized calendar events'
        );
        const fresh = await freshOAuthTokens({
          tenantConnectionKey: `${orgId}:${conn.id}`,
          tokens,
          adapter: googleCalendarAdapter,
          persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
        });
        const listed = await googleCalendarAdapter.listCalendarEvents(fresh, {
          timeMin:
            typeof req.query.timeMin === 'string'
              ? req.query.timeMin
              : new Date(Date.now() - 7 * 86400 * 1000).toISOString(),
          timeMax: typeof req.query.timeMax === 'string' ? req.query.timeMax : undefined,
          timeZone,
          maxResults: 40,
        });
        const links = (db.calendarCaseLinks ?? []).filter((l) => l.orgId === orgId);
        const events: CalendarEventView[] = listed.items.map((ev) => {
          const allDay = Boolean(ev.start?.date && !ev.start?.dateTime);
          const startIso =
            ev.start?.dateTime ??
            (ev.start?.date ? `${ev.start.date}T00:00:00` : new Date().toISOString());
          const endIso =
            ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T23:59:59` : startIso);
          const eventKey =
            allDay && ev.start?.date ? ev.start.date : dateKeyInTimeZone(startIso, timeZone);
          const bucket: CalendarEventView['bucket'] =
            eventKey < todayKey ? 'overdue' : eventKey === todayKey ? 'today' : 'upcoming';
          const link = links.find((l) => l.externalEventId === ev.id);
          const linkedCase = link?.caseId
            ? db.cases.find((c) => c.id === link.caseId && c.orgId === orgId)
            : null;

          return {
            id: ev.id,
            summary: ev.summary || '(Untitled event)',
            description: ev.description || '',
            location: ev.location || '',
            startIso,
            endIso,
            allDay,
            timeZone: ev.start?.timeZone || listed.calendarTimeZone || timeZone,
            htmlLink: ev.htmlLink ?? null,
            status: ev.status || 'confirmed',
            attendeesCount: ev.attendees?.length ?? 0,
            bucket,
            linkedCaseId: linkedCase?.id ?? link?.caseId ?? null,
            linkedCaseReferenceCode: linkedCase?.referenceCode ?? link?.caseReferenceCode ?? null,
            linkedTaskId: link?.taskId ?? null,
            reminderTaskId: link?.reminderTaskId ?? null,
          };
        });

        const caps = getProviderCapabilitySummary('google-calendar', conn.grantedScopes);
        res.json({
          accountEmail: conn.externalAccountRef,
          timeZone,
          calendarTimeZone: listed.calendarTimeZone,
          writeAuthorized: caps.calendarWriteAuthorized,
          grantedScopes: conn.grantedScopes,
          events,
        });
      } catch (err) {
        const statusCode =
          (err as { statusCode?: number; status?: number }).statusCode ||
          (err as { status?: number }).status ||
          500;
        res.status(statusCode).json({
          error: err instanceof Error ? err.message : 'Unable to load Google Calendar events.',
        });
      }
    }
  );

  router.post(
    '/calendar/events',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const parsed = CalendarEventCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Valid event details and explicit confirmation (confirmAction: true) are required.',
        });
        return;
      }
      if (Date.parse(parsed.data.endIso) <= Date.parse(parsed.data.startIso)) {
        res.status(400).json({ error: 'Event end time must be after start time.' });
        return;
      }

      const db = readDb();
      const linkedCase = parsed.data.caseId
        ? db.cases.find((c) => c.id === parsed.data.caseId && c.orgId === orgId) ?? null
        : null;
      if (parsed.data.caseId && !linkedCase) {
        res.status(404).json({ error: 'Linked case not found in organization.' });
        return;
      }

      try {
        const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
          orgId,
          user.id,
          'google-calendar',
          'create Google Calendar events'
        );
        const fresh = await freshOAuthTokens({
          tenantConnectionKey: `${orgId}:${conn.id}`,
          tokens,
          adapter: googleCalendarAdapter,
          persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
        });

        const created = await googleCalendarAdapter.createCalendarEvent(fresh, {
          summary: parsed.data.summary,
          description: parsed.data.description,
          location: parsed.data.location,
          startIso: parsed.data.startIso,
          endIso: parsed.data.endIso,
          timeZone: sanitizeTimeZone(parsed.data.timeZone),
          attendeeEmails: parsed.data.attendeeEmails,
        });

        mutateDb((mutableDb) => {
          mutableDb.calendarCaseLinks ??= [];
          mutableDb.integrationActivityLogs ??= [];
          const now = new Date().toISOString();

          if (linkedCase) {
            mutableDb.calendarCaseLinks.unshift({
              id: `clnk_${crypto.randomUUID()}`,
              orgId,
              providerId: 'google-calendar',
              externalEventId: created.id,
              eventSummary: created.summary || parsed.data.summary,
              eventStartIso: created.start?.dateTime || parsed.data.startIso,
              caseId: linkedCase.id,
              caseReferenceCode: linkedCase.referenceCode,
              taskId: null,
              reminderTaskId: null,
              linkedByUserId: user.id,
              linkedAt: now,
            });
          }

          mutableDb.integrationActivityLogs.unshift({
            id: `inta_${crypto.randomUUID()}`,
            orgId,
            connectionId: conn.id,
            providerId: 'google-calendar',
            actorUserId: user.id,
            action: 'calendar_event_created',
            outcome: 'success',
            summary: `Created calendar event "${parsed.data.summary}"${linkedCase ? ` linked to ${linkedCase.referenceCode}` : ''}.`,
            createdAt: now,
          });

          recordAuditEvent(mutableDb, {
            orgId,
            caseId: linkedCase?.id ?? null,
            actorUserId: user.id,
            actorName: user.fullName,
            actorRole: req.activeOrgRole!,
            eventType: 'calendar.event_created',
            summary: `Created Google Calendar event "${parsed.data.summary}" (${created.id}).`,
          });
        });

        res.status(201).json({ event: created });
      } catch (err) {
        const statusCode =
          (err as { statusCode?: number; status?: number }).statusCode ||
          (err as { status?: number }).status ||
          500;
        const code = (err as { code?: string }).code;
        const requiredScope = (err as { requiredScope?: string }).requiredScope;
        res.status(statusCode).json({
          error: err instanceof Error ? err.message : 'Unable to create calendar event.',
          ...(code ? { code } : {}),
          ...(requiredScope ? { requiredScope } : {}),
        });
      }
    }
  );

  router.patch(
    '/calendar/events/:eventId',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const eventId = String(req.params.eventId ?? '').trim();
      const parsed = CalendarEventUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Valid event updates and explicit confirmation (confirmAction: true) are required.',
        });
        return;
      }

      try {
        const { conn, tokens, credKey } = loadConnectedIntegrationForUser(
          orgId,
          user.id,
          'google-calendar',
          'edit Google Calendar events'
        );
        const fresh = await freshOAuthTokens({
          tenantConnectionKey: `${orgId}:${conn.id}`,
          tokens,
          adapter: googleCalendarAdapter,
          persist: async (next) => persistRotatedWorkspaceTokens(orgId, conn.id, credKey, next),
        });

        const updated = await googleCalendarAdapter.updateCalendarEvent(fresh, eventId, {
          summary: parsed.data.summary,
          description: parsed.data.description,
          location: parsed.data.location,
          startIso: parsed.data.startIso,
          endIso: parsed.data.endIso,
          timeZone: parsed.data.timeZone ? sanitizeTimeZone(parsed.data.timeZone) : undefined,
        });

        mutateDb((mutableDb) => {
          mutableDb.calendarCaseLinks ??= [];
          mutableDb.integrationActivityLogs ??= [];
          const now = new Date().toISOString();
          const link = mutableDb.calendarCaseLinks.find(
            (l) => l.orgId === orgId && l.externalEventId === eventId
          );
          if (link && updated.summary) {
            link.eventSummary = updated.summary;
          }
          if (link && updated.start?.dateTime) {
            link.eventStartIso = updated.start.dateTime;
          }

          mutableDb.integrationActivityLogs.unshift({
            id: `inta_${crypto.randomUUID()}`,
            orgId,
            connectionId: conn.id,
            providerId: 'google-calendar',
            actorUserId: user.id,
            action: 'calendar_event_updated',
            outcome: 'success',
            summary: `Updated calendar event "${updated.summary || eventId}".`,
            createdAt: now,
          });

          recordAuditEvent(mutableDb, {
            orgId,
            caseId: link?.caseId ?? null,
            actorUserId: user.id,
            actorName: user.fullName,
            actorRole: req.activeOrgRole!,
            eventType: 'calendar.event_updated',
            summary: `Updated Google Calendar event "${updated.summary || eventId}".`,
          });
        });

        res.json({ event: updated });
      } catch (err) {
        const statusCode =
          (err as { statusCode?: number; status?: number }).statusCode ||
          (err as { status?: number }).status ||
          500;
        const code = (err as { code?: string }).code;
        const requiredScope = (err as { requiredScope?: string }).requiredScope;
        res.status(statusCode).json({
          error: err instanceof Error ? err.message : 'Unable to update calendar event.',
          ...(code ? { code } : {}),
          ...(requiredScope ? { requiredScope } : {}),
        });
      }
    }
  );

  router.post(
    '/calendar/events/:eventId/link',
    requireAuth,
    requireOrgMember,
    (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const eventId = String(req.params.eventId ?? '').trim();
      const parsed = CalendarEventLinkSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid calendar link payload.' });
        return;
      }

      const result = mutateDb((db) => {
        db.calendarCaseLinks ??= [];
        db.integrationActivityLogs ??= [];
        const now = new Date().toISOString();

        const linkedCase = parsed.data.caseId
          ? db.cases.find((c) => c.id === parsed.data.caseId && c.orgId === orgId) ?? null
          : null;
        if (parsed.data.caseId && !linkedCase) {
          throw Object.assign(new Error('Target case not found in organization.'), {
            statusCode: 404,
          });
        }

        const linkedTask = parsed.data.taskId
          ? db.tasks.find((t) => t.id === parsed.data.taskId && t.orgId === orgId) ?? null
          : null;
        if (parsed.data.taskId && !linkedTask) {
          throw Object.assign(new Error('Target task not found in organization.'), {
            statusCode: 404,
          });
        }

        let reminderTaskId: string | null = null;
        if (parsed.data.createReminderTask) {
          const dueDate = parsed.data.eventStartIso
            ? parsed.data.eventStartIso.slice(0, 10)
            : now.slice(0, 10);
          const task = {
            id: `tsk_${crypto.randomUUID()}`,
            orgId,
            caseId: linkedCase?.id ?? null,
            caseReferenceCode: linkedCase?.referenceCode ?? null,
            industry:
              linkedCase?.industry ??
              db.organizations.find((o) => o.id === orgId)?.primaryIndustry ??
              'trade',
            title: `Meeting prep: ${parsed.data.eventSummary || eventId}`,
            description: `Created from Google Calendar event ${eventId}.`,
            status: 'todo' as const,
            priority: 'high' as const,
            assignedUserId: user.id,
            assignedUserName: user.fullName,
            dueDate,
            associatedDocumentIds: [],
            aiRecommendation: null,
            requiresHumanApproval: false,
            createdByUserId: user.id,
            createdAt: now,
            updatedAt: now,
          };
          db.tasks.unshift(task);
          reminderTaskId = task.id;
        }

        let link = db.calendarCaseLinks.find(
          (l) => l.orgId === orgId && l.externalEventId === eventId
        );
        if (!link) {
          link = {
            id: `clnk_${crypto.randomUUID()}`,
            orgId,
            providerId: 'google-calendar',
            externalEventId: eventId,
            eventSummary: parsed.data.eventSummary?.trim() || 'Linked calendar event',
            eventStartIso: parsed.data.eventStartIso?.trim() || now,
            caseId: linkedCase?.id ?? null,
            caseReferenceCode: linkedCase?.referenceCode ?? null,
            taskId: linkedTask?.id ?? null,
            reminderTaskId,
            linkedByUserId: user.id,
            linkedAt: now,
          };
          db.calendarCaseLinks.unshift(link);
        } else {
          if (parsed.data.eventSummary) link.eventSummary = parsed.data.eventSummary.trim();
          if (parsed.data.eventStartIso) link.eventStartIso = parsed.data.eventStartIso.trim();
          if (parsed.data.caseId !== undefined) {
            link.caseId = linkedCase?.id ?? null;
            link.caseReferenceCode = linkedCase?.referenceCode ?? null;
          }
          if (parsed.data.taskId !== undefined) {
            link.taskId = linkedTask?.id ?? null;
          }
          if (reminderTaskId) {
            link.reminderTaskId = reminderTaskId;
          }
          link.linkedByUserId = user.id;
          link.linkedAt = now;
        }

        db.integrationActivityLogs.unshift({
          id: `inta_${crypto.randomUUID()}`,
          orgId,
          connectionId: null,
          providerId: 'google-calendar',
          actorUserId: user.id,
          action: 'calendar_event_linked',
          outcome: 'success',
          summary: `Linked calendar event "${link.eventSummary}"${link.caseReferenceCode ? ` to ${link.caseReferenceCode}` : ''}.`,
          createdAt: now,
        });

        recordAuditEvent(db, {
          orgId,
          caseId: link.caseId,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'calendar.event_linked',
          summary: `Linked Google Calendar event "${link.eventSummary}"${link.caseReferenceCode ? ` to ${link.caseReferenceCode}` : ''}.`,
        });

        return { link, reminderTaskId };
      });

      res.json(result);
    }
  );

  // 5. AI-Powered Workflows
  router.get('/workflows', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const db = readDb();
    const runs = (db.automationWorkflowRuns ?? [])
      .filter((r) => r.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ runs });
  });

  router.post(
    '/workflows/run',
    requireAuth,
    requireOrgMember,
    async (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const parsed = WorkflowRunRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid workflow trigger payload.' });
        return;
      }

      const db = readDb();
      const org = db.organizations.find((o) => o.id === orgId);
      const caseRecord = parsed.data.caseId
        ? db.cases.find((c) => c.id === parsed.data.caseId && c.orgId === orgId) ?? null
        : null;
      if (parsed.data.caseId && !caseRecord) {
        res.status(404).json({ error: 'Case not found in active organization.' });
        return;
      }
      const docs = caseRecord
        ? db.documents.filter((d) => d.orgId === orgId && d.caseId === caseRecord.id)
        : [];

      try {
        const result = await triggerAutomatedWorkflow({
          orgId,
          orgName: org?.name ?? 'Organization',
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          triggerType: parsed.data.triggerType,
          caseRecord,
          documents: docs,
          recipientEmail: parsed.data.recipientEmail,
          instructions: parsed.data.instructions,
          externalEventId: parsed.data.externalEventId,
          eventSummary: parsed.data.eventSummary,
          eventStartIso: parsed.data.eventStartIso,
          timeZone: parsed.data.timeZone,
          aiGenerator: aiGen,
        });

        res.status(201).json(result);
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode || 500;
        res.status(statusCode).json({
          error: err instanceof Error ? err.message : 'Unable to execute workflow.',
        });
      }
    }
  );

  router.post(
    '/workflows/:runId/decision',
    requireAuth,
    requireOrgMember,
    requireRole(['admin', 'supervisor', 'specialist']),
    (req: AuthenticatedRequest, res) => {
      const orgId = req.activeOrgId!;
      const user = req.authUser!;
      const runId = String(req.params.runId ?? '').trim();
      const parsed = WorkflowDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid workflow decision payload.' });
        return;
      }

      const updated = mutateDb((db) => {
        db.automationWorkflowRuns ??= [];
        db.emailDrafts ??= [];
        const run = db.automationWorkflowRuns.find((r) => r.id === runId && r.orgId === orgId);
        if (!run) return null;
        const now = new Date().toISOString();

        if (parsed.data.decision === 'dismiss') {
          run.status = 'dismissed';
          run.resolvedByUserId = user.id;
          run.resolvedAt = now;
          run.updatedAt = now;
          if (run.emailDraftId) {
            const draft = db.emailDrafts.find(
              (d) => d.id === run.emailDraftId && d.orgId === orgId && d.status !== 'sent'
            );
            if (draft) {
              draft.status = 'cancelled';
              draft.updatedAt = now;
            }
          }
          recordAuditEvent(db, {
            orgId,
            caseId: run.caseId,
            actorUserId: user.id,
            actorName: user.fullName,
            actorRole: req.activeOrgRole!,
            eventType: 'integration.workflow_dismissed',
            summary: `Dismissed automation run "${run.title}".`,
          });
          return { workflowRun: run, emailDraft: null };
        }

        // Approve workflow step: marks linked email draft approved (NEVER sends automatically)
        let emailDraft: EmailDraftRecord | null = null;
        if (run.emailDraftId) {
          const draft = db.emailDrafts.find(
            (d) => d.id === run.emailDraftId && d.orgId === orgId
          );
          if (draft && draft.status !== 'sent') {
            if (!draft.recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.recipientEmail)) {
              throw Object.assign(
                new Error('Set a recipient email on the draft before approving it for send.'),
                { statusCode: 400 }
              );
            }
            draft.status = 'approved';
            draft.approvedByUserId = user.id;
            draft.approvedByName = user.fullName;
            draft.approvedAt = now;
            draft.approvalNotes = parsed.data.notes?.trim() || 'Approved via Automation queue.';
            draft.updatedAt = now;
            emailDraft = draft;
          }
        }

        run.status = 'completed';
        run.resolvedByUserId = user.id;
        run.resolvedAt = now;
        run.updatedAt = now;

        recordAuditEvent(db, {
          orgId,
          caseId: run.caseId,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: req.activeOrgRole!,
          eventType: 'integration.workflow_approved',
          summary: `Approved automation run "${run.title}".`,
        });

        return { workflowRun: run, emailDraft };
      });

      if (!updated) {
        res.status(404).json({ error: 'Automation workflow run not found.' });
        return;
      }

      res.json(updated);
    }
  );

  return router;
}

export const integrationOpsRouter = createIntegrationOpsRouter();
