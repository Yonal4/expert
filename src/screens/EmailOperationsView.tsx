import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Edit3,
  Eye,
  Inbox,
  KeyRound,
  Mail,
  Plug,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { GMAIL_INCREMENTAL_SCOPES } from '../../shared/integrations';
import type {
  CaseRecord,
  EmailDraftCategory,
  EmailDraftRecord,
  OrgRole,
} from '../../shared/types';
import { Modal } from '../components/ui/Primitives';
import { ApiError, apiClient } from '../services/apiClient';
import { startIntegrationOAuthPopup } from '../services/oauthPopup';

type TabId = 'drafts' | 'inbox' | 'sent';

const CATEGORY_LABELS: Record<EmailDraftCategory, string> = {
  case_update: 'Case Update',
  document_request: 'Document Request',
  reminder: 'Deadline Reminder',
  status_update: 'Status Update',
  general: 'General',
};

function DraftStatusBadge({ status }: { status: EmailDraftRecord['status'] }) {
  const styles: Record<EmailDraftRecord['status'], string> = {
    draft: 'border-slate-200 bg-[#F8FAFC] text-[#475569]',
    awaiting_approval: 'border-amber-200 bg-amber-50 text-amber-800',
    approved: 'border-teal-200 bg-teal-50 text-teal-800',
    sent: 'border-emerald-200 bg-emerald-50 text-[#047857]',
    failed: 'border-rose-200 bg-rose-50 text-rose-700',
    cancelled: 'border-slate-200 bg-slate-100 text-[#64748B]',
  };
  const labels: Record<EmailDraftRecord['status'], string> = {
    draft: 'Draft',
    awaiting_approval: 'Awaiting Approval',
    approved: 'Approved · Ready to Send',
    sent: 'Sent via Gmail',
    failed: 'Send Failed',
    cancelled: 'Cancelled',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

export function EmailOperationsView({
  orgId,
  activeRole,
  cases,
  initialCaseId,
  onSelectCase,
  onNavigateIntegrations,
  onDataChanged,
}: {
  orgId: string;
  activeRole: OrgRole;
  cases: CaseRecord[];
  initialCaseId?: string | null;
  onSelectCase: (caseId: string) => void;
  onNavigateIntegrations: () => void;
  onDataChanged: () => void;
}) {
  const canApprove = ['admin', 'supervisor', 'specialist'].includes(activeRole);
  const canManageOAuth = activeRole === 'admin';

  const [tab, setTab] = useState<TabId>('drafts');
  const [drafts, setDrafts] = useState<EmailDraftRecord[]>([]);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'edit'>('preview');

  const [inbox, setInbox] = useState<Awaited<ReturnType<typeof apiClient.getGmailInbox>> | null>(null);
  const [inboxError, setInboxError] = useState('');
  const [gmailMeta, setGmailMeta] = useState<{
    connected: boolean;
    accountEmail: string | null;
    readBodyAuthorized: boolean;
    sendAuthorized: boolean;
    grantedScopes: string[];
  }>({
    connected: false,
    accountEmail: null,
    readBodyAuthorized: false,
    sendAuthorized: false,
    grantedScopes: [],
  });

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Composer Modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [composeCaseId, setComposeCaseId] = useState<string>(initialCaseId || '');
  const [composeCategory, setComposeCategory] = useState<EmailDraftCategory>('case_update');
  const [composeRecipientEmail, setComposeRecipientEmail] = useState('');
  const [composeRecipientName, setComposeRecipientName] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeInstructions, setComposeInstructions] = useState('');

  // Inline Editor state
  const [editRecipientEmail, setEditRecipientEmail] = useState('');
  const [editRecipientName, setEditRecipientName] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');

  // Approval & Send confirmation modals
  const [approvalNotes, setApprovalNotes] = useState('');
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [missingSendScope, setMissingSendScope] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [draftsRes, manageRes] = await Promise.all([
        apiClient.getEmailDrafts(),
        apiClient.getIntegrationManage('gmail'),
      ]);
      setDrafts(draftsRes.drafts);
      setGmailMeta({
        connected: Boolean(manageRes.connection && manageRes.connection.status === 'connected'),
        accountEmail: manageRes.connection?.externalAccountRef ?? null,
        readBodyAuthorized: manageRes.capabilities.gmailReadBodyAuthorized,
        sendAuthorized: manageRes.capabilities.gmailSendAuthorized,
        grantedScopes: manageRes.capabilities.grantedScopes,
      });

      if (manageRes.connection?.status === 'connected') {
        try {
          const inboxRes = await apiClient.getGmailInbox(10);
          setInbox(inboxRes);
          setInboxError('');
        } catch (err) {
          setInbox(null);
          setInboxError(
            err instanceof Error ? err.message : 'Unable to read Gmail inbox for this account.'
          );
        }
      } else {
        setInbox(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load Email Operations.');
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeDrafts = useMemo(
    () => drafts.filter((d) => d.status !== 'sent' && d.status !== 'cancelled'),
    [drafts]
  );
  const sentDrafts = useMemo(
    () => drafts.filter((d) => d.status === 'sent' || d.status === 'failed'),
    [drafts]
  );

  const visibleList = tab === 'sent' ? sentDrafts : activeDrafts;
  const selectedDraft = useMemo(
    () => drafts.find((d) => d.id === selectedDraftId) ?? visibleList[0] ?? null,
    [drafts, selectedDraftId, visibleList]
  );

  useEffect(() => {
    if (selectedDraft) {
      setEditRecipientEmail(selectedDraft.recipientEmail);
      setEditRecipientName(selectedDraft.recipientName);
      setEditSubject(selectedDraft.subject);
      setEditBody(selectedDraft.body);
      setMissingSendScope(false);
    }
  }, [selectedDraft?.id, selectedDraft?.updatedAt]);

  async function requestIncrementalGmailScope(scope: string, label: string) {
    if (!canManageOAuth) {
      setError('Only an organization administrator can grant additional Gmail OAuth permissions.');
      return;
    }
    const scopes = Array.from(
      new Set([
        'openid',
        'email',
        GMAIL_INCREMENTAL_SCOPES.metadata,
        ...gmailMeta.grantedScopes,
        scope,
      ])
    );
    setBusy(`oauth:${scope}`);
    setError('');
    setNotice('');
    try {
      await startIntegrationOAuthPopup({
        providerId: 'gmail',
        scopes,
        reason: `Administrator authorized Gmail incremental scope (${label}).`,
        onComplete: (outcome) => {
          setBusy('');
          if (outcome.success) {
            setNotice(`Gmail capability "${label}" authorized.`);
            setMissingSendScope(false);
            void loadAll();
            onDataChanged();
          } else if (outcome.error) {
            setError(outcome.error);
          }
        },
      });
    } catch (e) {
      setBusy('');
      setError(e instanceof Error ? e.message : 'Unable to start Gmail authorization.');
    }
  }

  async function handleCreateDraft(generateWithAi: boolean) {
    setBusy(generateWithAi ? 'create_ai' : 'create_manual');
    setError('');
    setNotice('');
    try {
      const res = await apiClient.createEmailDraft({
        caseId: composeCaseId || null,
        category: composeCategory,
        recipientEmail: composeRecipientEmail.trim() || undefined,
        recipientName: composeRecipientName.trim() || undefined,
        subject: generateWithAi ? undefined : composeSubject.trim(),
        body: generateWithAi ? undefined : composeBody.trim(),
        instructions: composeInstructions.trim() || undefined,
        generateWithAi,
        submitForApproval: true,
      });
      setComposerOpen(false);
      setComposeInstructions('');
      setComposeSubject('');
      setComposeBody('');
      setTab('drafts');
      setSelectedDraftId(res.draft.id);
      setViewMode('preview');
      setNotice(
        generateWithAi
          ? 'AI prepared a grounded email draft awaiting human review.'
          : 'Email draft created and queued for human approval.'
      );
      await loadAll();
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to prepare email draft.');
    } finally {
      setBusy('');
    }
  }

  async function handleSaveEdits() {
    if (!selectedDraft) return;
    setBusy('save_edit');
    setError('');
    setNotice('');
    try {
      const res = await apiClient.updateEmailDraft(selectedDraft.id, {
        recipientEmail: editRecipientEmail.trim() || undefined,
        recipientName: editRecipientName.trim(),
        subject: editSubject.trim(),
        body: editBody.trim(),
      });
      setViewMode('preview');
      setNotice(
        selectedDraft.status === 'approved'
          ? 'Draft edits saved. Because content changed, human approval is required again before sending.'
          : 'Email draft updated.'
      );
      setSelectedDraftId(res.draft.id);
      await loadAll();
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update draft.');
    } finally {
      setBusy('');
    }
  }

  async function handleApprove() {
    if (!selectedDraft) return;
    setBusy('approve');
    setError('');
    setNotice('');
    try {
      await apiClient.approveEmailDraft(selectedDraft.id, approvalNotes.trim() || undefined);
      setApprovalNotes('');
      setNotice('Email draft approved by reviewer. Ready for explicit send confirmation.');
      await loadAll();
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to approve email draft.');
    } finally {
      setBusy('');
    }
  }

  async function handleConfirmSend() {
    if (!selectedDraft) return;
    setBusy('send');
    setError('');
    setNotice('');
    try {
      const res = await apiClient.sendEmailDraft(selectedDraft.id);
      setConfirmSendOpen(false);
      setTab('sent');
      setSelectedDraftId(res.draft.id);
      setNotice(`Email sent via Gmail to ${res.draft.recipientEmail} (ID: ${res.draft.gmailMessageId}).`);
      await loadAll();
      onDataChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'incremental_scope_required') {
        setMissingSendScope(true);
      }
      setConfirmSendOpen(false);
      setError(e instanceof Error ? e.message : 'Unable to send email via Gmail.');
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
            Gmail Workspace &amp; Human-Approved Outbound
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Email Operations
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-[#64748B]">
            Read authorized inbox messages, prepare AI-assisted customer &amp; counterparty emails,
            review full message previews, and require explicit human approval before every external send.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#047857]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Prepare Email / AI Draft</span>
          </button>
        </div>
      </header>

      {/* Gmail Authorization & Incremental Permissions Bar */}
      <section className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-4 lg:flex-row lg:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Mail className="h-4 w-4 text-[#059669]" />
            <span className="font-display text-sm font-semibold text-[#111827]">
              {gmailMeta.connected
                ? `Connected Gmail: ${gmailMeta.accountEmail || 'Authorized account'}`
                : 'Gmail is not connected for this organization'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                gmailMeta.connected
                  ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
                  : 'border-slate-200 bg-[#F8FAFC] text-[#64748B]'
              }`}
            >
              Headers metadata
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                gmailMeta.readBodyAuthorized
                  ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {gmailMeta.readBodyAuthorized ? 'Body read authorized' : 'Body read not authorized'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                gmailMeta.sendAuthorized
                  ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {gmailMeta.sendAuthorized ? 'Gmail send authorized' : 'Send permission required'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!gmailMeta.connected ? (
            <button
              type="button"
              onClick={onNavigateIntegrations}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#047857]"
            >
              <Plug className="h-3.5 w-3.5" />
              <span>Connect Gmail in Integrations</span>
            </button>
          ) : (
            <>
              {!gmailMeta.readBodyAuthorized && canManageOAuth && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void requestIncrementalGmailScope(
                      GMAIL_INCREMENTAL_SCOPES.readonly,
                      'Read message bodies'
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#059669]" />
                  <span>Grant Read Access (gmail.readonly)</span>
                </button>
              )}
              {!gmailMeta.sendAuthorized && canManageOAuth && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void requestIncrementalGmailScope(
                      GMAIL_INCREMENTAL_SCOPES.send,
                      'Send approved emails'
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#059669]/35 bg-emerald-50/75 px-3 py-1.5 text-xs font-semibold text-[#047857] hover:bg-emerald-100/75 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Grant Send Access (gmail.send)</span>
                </button>
              )}
            </>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs font-medium text-rose-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            {missingSendScope && canManageOAuth && (
              <button
                type="button"
                onClick={() =>
                  void requestIncrementalGmailScope(
                    GMAIL_INCREMENTAL_SCOPES.send,
                    'Send approved emails'
                  )
                }
                className="rounded-lg bg-[#059669] px-3 py-1 text-xs font-semibold text-white hover:bg-[#047857]"
              >
                Authorize gmail.send now
              </button>
            )}
          </div>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex max-w-lg items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
        {[
          { id: 'drafts' as const, label: `Drafts & Approvals (${activeDrafts.length})` },
          { id: 'inbox' as const, label: `Authorized Inbox (${inbox?.messages.length ?? 0})` },
          { id: 'sent' as const, label: `Sent History (${sentDrafts.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
              tab === item.id ? 'bg-white text-[#111827] shadow-xs' : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'inbox' ? (
        <section className="surface-card rounded-2xl p-5">
          <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Authorized Gmail Inbox
              </h2>
              <p className="text-xs text-[#64748B]">
                {inbox?.contentIncluded
                  ? 'Showing message headers and authorized plain-text content previews.'
                  : 'Showing message metadata only (gmail.metadata). Grant gmail.readonly to inspect full message previews.'}
              </p>
            </div>
          </div>

          {!gmailMeta.connected ? (
            <p className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
              Connect Gmail in the Integrations Center to view authorized inbox messages.
            </p>
          ) : inboxError ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              {inboxError}
            </p>
          ) : inbox && inbox.messages.length > 0 ? (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              {inbox.messages.map((msg) => (
                <div key={msg.id} className="space-y-2 p-4">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-[#111827]">
                        {msg.subject || '(no subject)'}
                      </p>
                      <p className="truncate text-xs text-[#64748B]">
                        From: {msg.from || 'Unknown'} {msg.to ? `· To: ${msg.to}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                        {msg.date}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const match = msg.from.match(/<([^>]+)>/);
                          setComposeRecipientEmail(match ? match[1] : msg.from);
                          setComposeSubject(
                            msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`
                          );
                          setComposeCategory('case_update');
                          setComposerOpen(true);
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F8FAFC]"
                      >
                        Prepare Reply Draft
                      </button>
                    </div>
                  </div>
                  {msg.contentIncluded ? (
                    <p className="whitespace-pre-wrap rounded-xl border border-slate-200/70 bg-[#F8FAFC] p-3 text-xs text-[#334155]">
                      {msg.bodyPreview || msg.snippet || '(No plain-text preview available)'}
                    </p>
                  ) : (
                    <p className="text-[11px] italic text-[#94A3B8]">
                      Message body not accessed under gmail.metadata scope.
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
              <Inbox className="h-4 w-4" />
              <span>No recent messages returned from Gmail.</span>
            </div>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left Queue */}
          <section className="space-y-3 xl:col-span-5">
            {visibleList.length === 0 ? (
              <div className="surface-card rounded-2xl p-6 text-center text-xs text-[#64748B]">
                {tab === 'sent'
                  ? 'No emails have been sent through Gmail yet.'
                  : 'No email drafts in the queue yet. Click "Prepare Email / AI Draft" to compose or generate one from a case.'}
              </div>
            ) : (
              <div className="surface-card divide-y divide-slate-100 rounded-2xl">
                {visibleList.map((draft) => {
                  const selected = selectedDraft?.id === draft.id;
                  return (
                    <button
                      key={draft.id}
                      type="button"
                      onClick={() => {
                        setSelectedDraftId(draft.id);
                        setViewMode('preview');
                      }}
                      className={`block w-full p-4 text-left transition-colors first:rounded-t-2xl last:rounded-b-2xl ${
                        selected ? 'bg-emerald-50/55' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#64748B]">
                          {draft.caseReferenceCode || CATEGORY_LABELS[draft.category]}
                          {draft.aiGenerated ? ' · AI Draft' : ''}
                        </span>
                        <DraftStatusBadge status={draft.status} />
                      </div>
                      <p className="mt-1.5 truncate text-sm font-semibold text-[#111827]">
                        {draft.subject}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#64748B]">
                        To: {draft.recipientEmail || 'Recipient email missing'}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-[#94A3B8] tabular-nums">
                        {draft.sentAt
                          ? `Sent ${new Date(draft.sentAt).toLocaleString()}`
                          : `Updated ${new Date(draft.updatedAt).toLocaleString()}`}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Preview & Approval / Send Gate */}
          <section className="xl:col-span-7">
            {!selectedDraft ? (
              <div className="surface-card rounded-2xl p-8 text-center text-xs text-[#64748B]">
                Select an email draft or sent message on the left to inspect its full preview.
              </div>
            ) : (
              <div className="surface-card space-y-5 rounded-2xl p-6">
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <DraftStatusBadge status={selectedDraft.status} />
                      <span className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                        {CATEGORY_LABELS[selectedDraft.category]}
                      </span>
                      {selectedDraft.caseId && selectedDraft.caseReferenceCode && (
                        <button
                          type="button"
                          onClick={() => onSelectCase(selectedDraft.caseId!)}
                          className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#047857] hover:bg-emerald-100"
                        >
                          Case {selectedDraft.caseReferenceCode}
                        </button>
                      )}
                    </div>
                    <h2 className="mt-2 font-display text-lg font-bold text-[#111827]">
                      {selectedDraft.subject}
                    </h2>
                  </div>

                  {selectedDraft.status !== 'sent' && (
                    <div className="flex items-center gap-1 rounded-xl bg-[#F1F5F9] p-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewMode('preview')}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          viewMode === 'preview' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#64748B]'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('edit')}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          viewMode === 'edit' ? 'bg-white text-[#111827] shadow-xs' : 'text-[#64748B]'
                        }`}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                  )}
                </div>

                {selectedDraft.aiGenerated && selectedDraft.aiRationale && (
                  <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/45 p-3 text-xs text-[#334155]">
                    <p className="flex items-center gap-1.5 font-semibold text-[#047857]">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>AI Preparation Rationale ({selectedDraft.aiModelUsed})</span>
                    </p>
                    <p className="mt-1">{selectedDraft.aiRationale}</p>
                  </div>
                )}

                {viewMode === 'edit' && selectedDraft.status !== 'sent' ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-medium text-[#475569]">
                        Recipient Name
                        <input
                          value={editRecipientName}
                          onChange={(e) => setEditRecipientName(e.target.value)}
                          placeholder="Counterparty contact"
                          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
                        />
                      </label>
                      <label className="block text-xs font-medium text-[#475569]">
                        Recipient Email *
                        <input
                          type="email"
                          value={editRecipientEmail}
                          onChange={(e) => setEditRecipientEmail(e.target.value)}
                          placeholder="recipient@company.com"
                          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
                        />
                      </label>
                    </div>

                    <label className="block text-xs font-medium text-[#475569]">
                      Subject *
                      <input
                        value={editSubject}
                        onChange={(e) => setEditSubject(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
                      />
                    </label>

                    <label className="block text-xs font-medium text-[#475569]">
                      Complete Message Body *
                      <textarea
                        rows={10}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-sans text-xs leading-relaxed text-[#111827]"
                      />
                    </label>

                    {selectedDraft.status === 'approved' && (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                        Editing an approved draft invalidates prior approval and requires fresh
                        reviewer sign-off before sending.
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy === 'save_edit'}
                        onClick={() => void handleSaveEdits()}
                        className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-50"
                      >
                        {busy === 'save_edit' ? 'Saving…' : 'Save Draft Changes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('preview')}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-4 text-xs">
                      <p>
                        <span className="font-semibold text-[#64748B]">To:</span>{' '}
                        <span className="font-medium text-[#111827]">
                          {selectedDraft.recipientName
                            ? `${selectedDraft.recipientName} <${selectedDraft.recipientEmail || 'email missing'}>`
                            : selectedDraft.recipientEmail || 'Recipient email not set (click Edit)'}
                        </span>
                      </p>
                      <p>
                        <span className="font-semibold text-[#64748B]">Subject:</span>{' '}
                        <span className="font-medium text-[#111827]">{selectedDraft.subject}</span>
                      </p>
                      <p>
                        <span className="font-semibold text-[#64748B]">Prepared by:</span>{' '}
                        <span className="text-[#475569]">{selectedDraft.createdByName}</span>
                      </p>
                    </div>

                    <div className="whitespace-pre-wrap rounded-2xl border border-slate-200/90 bg-white p-5 text-xs leading-relaxed text-[#111827]">
                      {selectedDraft.body}
                    </div>
                  </div>
                )}

                {/* Delivery / Approval Status & Action Controls */}
                {selectedDraft.status === 'sent' ? (
                  <div className="space-y-1.5 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-4 text-xs text-emerald-950">
                    <p className="flex items-center gap-1.5 font-semibold text-[#047857]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Sent externally via Gmail</span>
                    </p>
                    <p>
                      Sent at{' '}
                      <span className="font-mono tabular-nums">
                        {selectedDraft.sentAt
                          ? new Date(selectedDraft.sentAt).toLocaleString()
                          : '—'}
                      </span>{' '}
                      · Delivery status: <strong>{selectedDraft.deliveryStatus || 'sent'}</strong>
                    </p>
                    <p className="font-mono text-[11px] text-[#047857]">
                      Gmail Message ID: {selectedDraft.gmailMessageId || '—'} · Approved by:{' '}
                      {selectedDraft.approvedByName || '—'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    {selectedDraft.status === 'approved' ? (
                      <div className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/50 p-4 text-xs">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="flex items-center gap-1.5 font-semibold text-teal-900">
                              <ShieldCheck className="h-4 w-4 text-[#059669]" />
                              <span>
                                Approved by {selectedDraft.approvedByName} (
                                {selectedDraft.approvedAt
                                  ? new Date(selectedDraft.approvedAt).toLocaleString()
                                  : ''}
                                )
                              </span>
                            </p>
                            <p className="mt-1 text-[#475569]">
                              External sending still requires your explicit final confirmation.
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={!gmailMeta.connected || Boolean(busy)}
                            onClick={() => setConfirmSendOpen(true)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>Send via Gmail</span>
                          </button>
                        </div>

                        {!gmailMeta.sendAuthorized && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                            <span>
                              Gmail send scope (gmail.send) must be authorized before dispatching.
                            </span>
                            {canManageOAuth && (
                              <button
                                type="button"
                                onClick={() =>
                                  void requestIncrementalGmailScope(
                                    GMAIL_INCREMENTAL_SCOPES.send,
                                    'Send approved emails'
                                  )
                                }
                                className="rounded-lg bg-[#059669] px-2.5 py-1 font-semibold text-white hover:bg-[#047857]"
                              >
                                Grant gmail.send
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 text-xs">
                        <p className="flex items-center gap-1.5 font-semibold text-amber-900">
                          <Clock3 className="h-4 w-4" />
                          <span>Human Approval Required Before Sending</span>
                        </p>
                        {!selectedDraft.recipientEmail && (
                          <p className="flex items-center gap-1.5 font-medium text-rose-700">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>Click Edit above to enter a valid recipient email before approving.</span>
                          </p>
                        )}
                        {canApprove ? (
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <input
                              value={approvalNotes}
                              onChange={(e) => setApprovalNotes(e.target.value)}
                              placeholder="Optional reviewer note for audit trail..."
                              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                            />
                            <button
                              type="button"
                              disabled={!selectedDraft.recipientEmail || busy === 'approve'}
                              onClick={() => void handleApprove()}
                              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{busy === 'approve' ? 'Approving…' : 'Approve Email Draft'}</span>
                            </button>
                          </div>
                        ) : (
                          <p className="text-[#64748B]">
                            A Supervisor, Specialist, or Admin must approve this draft before it can
                            be sent externally.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Prepare / AI Draft Modal */}
      <Modal
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        title="Prepare Customer / Counterparty Email"
        subtitle="Generate a grounded AI draft from a case or write a manual draft. Nothing is sent until approved and confirmed."
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[#475569]">
              Related EXPERTOS Case
              <select
                value={composeCaseId}
                onChange={(e) => {
                  const id = e.target.value;
                  setComposeCaseId(id);
                  const c = cases.find((item) => item.id === id);
                  if (c && !composeRecipientName) setComposeRecipientName(c.counterpartyName);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
              >
                <option value="">General (no case linked)</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.referenceCode} · {c.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-[#475569]">
              Email Purpose
              <select
                value={composeCategory}
                onChange={(e) => setComposeCategory(e.target.value as EmailDraftCategory)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
              >
                <option value="case_update">Case Update</option>
                <option value="document_request">Missing Document Request</option>
                <option value="reminder">Deadline Reminder</option>
                <option value="status_update">Status Update</option>
                <option value="general">General Correspondence</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[#475569]">
              Recipient Name
              <input
                value={composeRecipientName}
                onChange={(e) => setComposeRecipientName(e.target.value)}
                placeholder="Customer or partner name"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
              />
            </label>
            <label className="block text-xs font-medium text-[#475569]">
              Recipient Email
              <input
                type="email"
                value={composeRecipientEmail}
                onChange={(e) => setComposeRecipientEmail(e.target.value)}
                placeholder="customer@example.com"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-[#475569]">
            Instructions for AI Draft Generator
            <textarea
              rows={2}
              value={composeInstructions}
              onChange={(e) => setComposeInstructions(e.target.value)}
              placeholder="e.g., Ask for revised commercial invoice matching total USD 24,500 before Friday 5 PM"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void handleCreateDraft(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{busy === 'create_ai' ? 'Generating AI Draft…' : 'Prepare Draft with AI'}</span>
            </button>
            <span className="text-[11px] text-[#64748B]">
              Or enter manual subject &amp; body below:
            </span>
          </div>

          <label className="block text-xs font-medium text-[#475569]">
            Manual Subject
            <input
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="Email subject"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
            />
          </label>

          <label className="block text-xs font-medium text-[#475569]">
            Manual Body
            <textarea
              rows={5}
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="Write your message..."
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!composeSubject.trim() || !composeBody.trim() || Boolean(busy)}
              onClick={() => void handleCreateDraft(false)}
              className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-2 text-xs font-semibold text-[#111827] hover:bg-slate-100 disabled:opacity-50"
            >
              {busy === 'create_manual' ? 'Saving…' : 'Save Manual Draft for Approval'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Final External Send Confirmation Modal */}
      <Modal
        open={confirmSendOpen && Boolean(selectedDraft)}
        onClose={() => setConfirmSendOpen(false)}
        title="Confirm External Gmail Send"
        subtitle="Verify exact recipient and message content before sending externally."
      >
        {selectedDraft && (
          <div className="space-y-4 text-xs">
            <div className="space-y-1 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
              <p>
                <strong>From:</strong> {gmailMeta.accountEmail || 'Connected Gmail account'}
              </p>
              <p>
                <strong>To:</strong> {selectedDraft.recipientEmail}
              </p>
              <p>
                <strong>Subject:</strong> {selectedDraft.subject}
              </p>
            </div>
            <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3.5 text-[#111827]">
              {selectedDraft.body}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSendOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy === 'send'}
                onClick={() => void handleConfirmSend()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{busy === 'send' ? 'Sending…' : 'Confirm & Send via Gmail'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
