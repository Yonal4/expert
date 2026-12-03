import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock3,
  Edit3,
  ExternalLink,
  KeyRound,
  Link2,
  MapPin,
  Plug,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { CALENDAR_INCREMENTAL_SCOPES } from '../../shared/integrations';
import type {
  CalendarEventView,
  CaseRecord,
  OrgRole,
  TaskRecord,
} from '../../shared/types';
import { Modal } from '../components/ui/Primitives';
import { ApiError, apiClient } from '../services/apiClient';
import { startIntegrationOAuthPopup } from '../services/oauthPopup';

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

function formatDateTime(iso: string, tz: string, allDay: boolean): string {
  try {
    if (allDay) return `${iso.slice(0, 10)} (All day)`;
    return new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) {
    const next = new Date(Date.now() + 3600 * 1000);
    next.setMinutes(0, 0, 0);
    return next.toISOString().slice(0, 16);
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SmartCalendarView({
  orgId,
  activeRole,
  cases,
  tasks,
  onSelectCase,
  onNavigateIntegrations,
  onDataChanged,
}: {
  orgId: string;
  activeRole: OrgRole;
  cases: CaseRecord[];
  tasks: TaskRecord[];
  onSelectCase: (caseId: string) => void;
  onNavigateIntegrations: () => void;
  onDataChanged: () => void;
}) {
  const canManageOAuth = activeRole === 'admin';
  const browserTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const [timeZone, setTimeZone] = useState(browserTz || 'UTC');
  const timezoneOptions = useMemo(
    () => Array.from(new Set([browserTz, timeZone, ...COMMON_TIMEZONES])),
    [browserTz, timeZone]
  );

  const [events, setEvents] = useState<CalendarEventView[]>([]);
  const [calMeta, setCalMeta] = useState<{
    connected: boolean;
    accountEmail: string | null;
    writeAuthorized: boolean;
    grantedScopes: string[];
  }>({
    connected: false,
    accountEmail: null,
    writeAuthorized: false,
    grantedScopes: [],
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [missingWriteScope, setMissingWriteScope] = useState(false);

  // Create / Edit event modal
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventView | null>(null);
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [startLocal, setStartLocal] = useState(toLocalDateTimeInput());
  const [endLocal, setEndLocal] = useState(
    toLocalDateTimeInput(new Date(Date.now() + 2 * 3600 * 1000).toISOString())
  );
  const [attendeesText, setAttendeesText] = useState('');
  const [modalCaseId, setModalCaseId] = useState('');
  const [confirmedAction, setConfirmedAction] = useState(false);

  // Link to Case modal
  const [linkModalEvent, setLinkModalEvent] = useState<CalendarEventView | null>(null);
  const [linkCaseId, setLinkCaseId] = useState('');
  const [createReminderTask, setCreateReminderTask] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const manageRes = await apiClient.getIntegrationManage('google-calendar');
      const isConnected = manageRes.connection?.status === 'connected';
      setCalMeta({
        connected: isConnected,
        accountEmail: manageRes.connection?.externalAccountRef ?? null,
        writeAuthorized: manageRes.capabilities.calendarWriteAuthorized,
        grantedScopes: manageRes.capabilities.grantedScopes,
      });
      if (isConnected) {
        const res = await apiClient.getCalendarEvents(timeZone);
        setEvents(res.events);
      } else {
        setEvents([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load Google Calendar events.');
    } finally {
      setLoading(false);
    }
  }, [orgId, timeZone]);

  useEffect(() => {
    void load();
  }, [load]);

  async function requestCalendarWriteScope() {
    if (!canManageOAuth) {
      setError('Only an organization administrator can grant Google Calendar write permissions.');
      return;
    }
    const scopes = Array.from(
      new Set([
        'openid',
        'email',
        CALENDAR_INCREMENTAL_SCOPES.readonly,
        ...calMeta.grantedScopes,
        CALENDAR_INCREMENTAL_SCOPES.events,
      ])
    );
    setBusy('oauth');
    setError('');
    setNotice('');
    try {
      await startIntegrationOAuthPopup({
        providerId: 'google-calendar',
        scopes,
        reason: 'Administrator authorized Google Calendar event creation and editing.',
        onComplete: (outcome) => {
          setBusy('');
          if (outcome.success) {
            setNotice('Google Calendar write permission (calendar.events) granted.');
            setMissingWriteScope(false);
            void load();
            onDataChanged();
          } else if (outcome.error) {
            setError(outcome.error);
          }
        },
      });
    } catch (e) {
      setBusy('');
      setError(e instanceof Error ? e.message : 'Unable to start Google Calendar consent.');
    }
  }

  function openCreateModal() {
    setEditingEvent(null);
    setSummary('');
    setDescription('');
    setLocation('');
    setStartLocal(toLocalDateTimeInput());
    setEndLocal(toLocalDateTimeInput(new Date(Date.now() + 2 * 3600 * 1000).toISOString()));
    setAttendeesText('');
    setModalCaseId('');
    setConfirmedAction(false);
    setEventModalOpen(true);
  }

  function openEditModal(ev: CalendarEventView) {
    setEditingEvent(ev);
    setSummary(ev.summary);
    setDescription(ev.description);
    setLocation(ev.location);
    setStartLocal(toLocalDateTimeInput(ev.startIso));
    setEndLocal(toLocalDateTimeInput(ev.endIso));
    setAttendeesText('');
    setModalCaseId(ev.linkedCaseId || '');
    setConfirmedAction(false);
    setEventModalOpen(true);
  }

  async function handleSubmitEvent() {
    if (!confirmedAction) return;
    setBusy('save_event');
    setError('');
    setNotice('');
    try {
      const startIso = new Date(startLocal).toISOString();
      const endIso = new Date(endLocal).toISOString();
      if (editingEvent) {
        await apiClient.updateCalendarEvent(editingEvent.id, {
          summary: summary.trim(),
          description: description.trim() || undefined,
          location: location.trim() || undefined,
          startIso,
          endIso,
          timeZone,
          confirmAction: true,
        });
        setNotice(`Updated Google Calendar event "${summary.trim()}".`);
      } else {
        const attendees = attendeesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        await apiClient.createCalendarEvent({
          summary: summary.trim(),
          description: description.trim() || undefined,
          location: location.trim() || undefined,
          startIso,
          endIso,
          timeZone,
          attendeeEmails: attendees.length ? attendees : undefined,
          caseId: modalCaseId || null,
          confirmAction: true,
        });
        setNotice(`Created Google Calendar event "${summary.trim()}".`);
      }
      setEventModalOpen(false);
      await load();
      onDataChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'incremental_scope_required') {
        setMissingWriteScope(true);
      }
      setError(e instanceof Error ? e.message : 'Unable to save calendar event.');
    } finally {
      setBusy('');
    }
  }

  async function handleSaveLink() {
    if (!linkModalEvent) return;
    setBusy('link_event');
    setError('');
    setNotice('');
    try {
      await apiClient.linkCalendarEvent(linkModalEvent.id, {
        eventSummary: linkModalEvent.summary,
        eventStartIso: linkModalEvent.startIso,
        caseId: linkCaseId || null,
        createReminderTask,
      });
      setNotice(
        `Linked "${linkModalEvent.summary}"${createReminderTask ? ' and created EXPERTOS reminder task' : ''}.`
      );
      setLinkModalEvent(null);
      await load();
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to link calendar event.');
    } finally {
      setBusy('');
    }
  }

  const todayEvents = useMemo(() => events.filter((e) => e.bucket === 'today'), [events]);
  const upcomingEvents = useMemo(() => events.filter((e) => e.bucket === 'upcoming'), [events]);
  const overdueDeadlines = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const overdueCases = cases
      .filter(
        (c) =>
          c.status !== 'closed' &&
          c.status !== 'approved' &&
          c.dueDate &&
          c.dueDate.slice(0, 10) < todayKey
      )
      .map((c) => ({
        id: `case_${c.id}`,
        title: `${c.referenceCode} · ${c.title}`,
        dueDate: c.dueDate!.slice(0, 10),
        kind: 'Case',
        caseId: c.id,
      }));
    const overdueTasks = tasks
      .filter((t) => t.status !== 'completed' && t.dueDate && t.dueDate.slice(0, 10) < todayKey)
      .map((t) => ({
        id: `task_${t.id}`,
        title: t.title,
        dueDate: t.dueDate!.slice(0, 10),
        kind: 'Task',
        caseId: t.caseId,
      }));
    return [...overdueCases, ...overdueTasks];
  }, [cases, tasks]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Google Calendar &amp; Operational Deadlines
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Smart Calendar
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-[#64748B]">
            Track today’s meetings, upcoming case deadlines, and overdue items in your chosen
            timezone. Link calendar meetings directly to EXPERTOS cases and confirm new events.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Calendar timezone"
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#111827]"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>

          <button
            type="button"
            disabled={!calMeta.connected}
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Calendar Event</span>
          </button>
        </div>
      </header>

      {/* Connection & Scope Strip */}
      <section className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3">
          <Calendar className="h-4 w-4 text-[#059669]" />
          <div>
            <p className="font-display text-sm font-semibold text-[#111827]">
              {calMeta.connected
                ? `Connected Calendar: ${calMeta.accountEmail || 'Primary Google Calendar'}`
                : 'Google Calendar is not connected'}
            </p>
            <p className="text-xs text-[#64748B]">
              {calMeta.writeAuthorized
                ? 'Read + Event Create/Edit permissions granted (confirmation always enforced).'
                : 'Read-only event access active (calendar.events.readonly). Grant calendar.events to create or edit events.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!calMeta.connected ? (
            <button
              type="button"
              onClick={onNavigateIntegrations}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#047857]"
            >
              <Plug className="h-3.5 w-3.5" />
              <span>Connect Google Calendar</span>
            </button>
          ) : (
            !calMeta.writeAuthorized &&
            canManageOAuth && (
              <button
                type="button"
                disabled={busy === 'oauth'}
                onClick={() => void requestCalendarWriteScope()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#059669]/35 bg-emerald-50/75 px-3 py-1.5 text-xs font-semibold text-[#047857] hover:bg-emerald-100/75"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Grant Create/Edit Access (calendar.events)</span>
              </button>
            )
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs font-medium text-rose-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            {missingWriteScope && canManageOAuth && (
              <button
                type="button"
                onClick={() => void requestCalendarWriteScope()}
                className="rounded-lg bg-[#059669] px-3 py-1 text-xs font-semibold text-white hover:bg-[#047857]"
              >
                Grant calendar.events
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

      {/* Overdue Items Highlight */}
      {overdueDeadlines.length > 0 && (
        <section className="rounded-2xl border border-rose-200/80 bg-rose-50/45 p-5">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-rose-900">
            <AlertTriangle className="h-4 w-4 text-rose-700" />
            <span>Overdue Operational Deadlines ({overdueDeadlines.length})</span>
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {overdueDeadlines.slice(0, 6).map((item) => (
              <div
                key={item.id}
                onClick={() => item.caseId && onSelectCase(item.caseId)}
                className="cursor-pointer rounded-xl border border-rose-200/70 bg-white p-3 text-xs transition-colors hover:bg-rose-50/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-rose-800">{item.kind}</span>
                  <span className="font-mono text-[11px] text-rose-700 tabular-nums">
                    Due {item.dueDate}
                  </span>
                </div>
                <p className="mt-1 truncate font-medium text-[#111827]">{item.title}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Today vs Upcoming Calendar Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="space-y-3 lg:col-span-5">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Today’s Schedule ({todayEvents.length})
          </h2>
          {todayEvents.length === 0 ? (
            <div className="surface-card rounded-2xl p-5 text-xs text-[#64748B]">
              No Google Calendar meetings scheduled for today in {timeZone}.
            </div>
          ) : (
            <div className="space-y-3">
              {todayEvents.map((ev) => (
                <EventCard
                  key={ev.id}
                  event={ev}
                  timeZone={timeZone}
                  onSelectCase={onSelectCase}
                  onLink={() => {
                    setLinkModalEvent(ev);
                    setLinkCaseId(ev.linkedCaseId || '');
                  }}
                  onEdit={() => openEditModal(ev)}
                />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 lg:col-span-7">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Upcoming Events ({upcomingEvents.length})
          </h2>
          {upcomingEvents.length === 0 ? (
            <div className="surface-card rounded-2xl p-5 text-xs text-[#64748B]">
              No upcoming events returned in the next 14 days.
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingEvents.map((ev) => (
                <EventCard
                  key={ev.id}
                  event={ev}
                  timeZone={timeZone}
                  onSelectCase={onSelectCase}
                  onLink={() => {
                    setLinkModalEvent(ev);
                    setLinkCaseId(ev.linkedCaseId || '');
                  }}
                  onEdit={() => openEditModal(ev)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingEvent ? 'Edit Google Calendar Event' : 'Create Google Calendar Event'}
        subtitle={`Timezone: ${timeZone}. External calendar mutations require explicit confirmation.`}
      >
        <div className="space-y-4 text-xs">
          <label className="block font-medium text-[#475569]">
            Event Title *
            <input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g., Customs inspection deadline review"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block font-medium text-[#475569]">
              Start ({timeZone}) *
              <input
                type="datetime-local"
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
              />
            </label>
            <label className="block font-medium text-[#475569]">
              End ({timeZone}) *
              <input
                type="datetime-local"
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
              />
            </label>
          </div>

          <label className="block font-medium text-[#475569]">
            Location / Video Link
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Conference Room B or Google Meet"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
            />
          </label>

          {!editingEvent && (
            <>
              <label className="block font-medium text-[#475569]">
                Link to EXPERTOS Case
                <select
                  value={modalCaseId}
                  onChange={(e) => setModalCaseId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                >
                  <option value="">No linked case</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.referenceCode} · {c.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block font-medium text-[#475569]">
                Attendee Emails (comma-separated)
                <input
                  value={attendeesText}
                  onChange={(e) => setAttendeesText(e.target.value)}
                  placeholder="partner@company.com, ops@company.com"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
                />
              </label>
            </>
          )}

          <label className="block font-medium text-[#475569]">
            Description
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#111827]"
            />
          </label>

          <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs text-amber-950">
            <input
              type="checkbox"
              checked={confirmedAction}
              onChange={(e) => setConfirmedAction(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 accent-[#059669]"
            />
            <span>
              I confirm {editingEvent ? 'updating' : 'creating'} this event on the connected Google
              Calendar ({calMeta.accountEmail || 'primary calendar'}).
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEventModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!summary.trim() || !confirmedAction || busy === 'save_event'}
              onClick={() => void handleSubmitEvent()}
              className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === 'save_event'
                ? 'Saving…'
                : editingEvent
                  ? 'Confirm & Update Event'
                  : 'Confirm & Create Event'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Link Event to Case Modal */}
      <Modal
        open={Boolean(linkModalEvent)}
        onClose={() => setLinkModalEvent(null)}
        title="Link Event to EXPERTOS Case"
        subtitle={linkModalEvent?.summary}
      >
        <div className="space-y-4 text-xs">
          <label className="block font-medium text-[#475569]">
            Select EXPERTOS Case
            <select
              value={linkCaseId}
              onChange={(e) => setLinkCaseId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
            >
              <option value="">No case linked</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.referenceCode} · {c.title}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
            <input
              type="checkbox"
              checked={createReminderTask}
              onChange={(e) => setCreateReminderTask(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 accent-[#059669]"
            />
            <span>
              Also create an EXPERTOS deadline/meeting reminder task highlighted in Overview
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLinkModalEvent(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy === 'link_event'}
              onClick={() => void handleSaveLink()}
              className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-50"
            >
              {busy === 'link_event' ? 'Linking…' : 'Save Case Link'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function EventCard({
  event,
  timeZone,
  onSelectCase,
  onLink,
  onEdit,
}: {
  event: CalendarEventView;
  timeZone: string;
  onSelectCase: (caseId: string) => void;
  onLink: () => void;
  onEdit: () => void;
}) {
  return (
    <article className="surface-card rounded-2xl p-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-[#111827]">{event.summary}</h3>
            {event.linkedCaseId && event.linkedCaseReferenceCode && (
              <button
                type="button"
                onClick={() => onSelectCase(event.linkedCaseId!)}
                className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#047857] hover:bg-emerald-100"
              >
                {event.linkedCaseReferenceCode}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
              <Clock3 className="h-3.5 w-3.5 text-[#94A3B8]" />
              {formatDateTime(event.startIso, timeZone, event.allDay)}
            </span>
            {event.location && (
              <span className="inline-flex items-center gap-1 truncate">
                <MapPin className="h-3.5 w-3.5 text-[#94A3B8]" />
                {event.location}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onLink}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F8FAFC]"
          >
            <Link2 className="h-3 w-3 text-[#059669]" />
            <span>{event.linkedCaseId ? 'Relink' : 'Link Case'}</span>
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F8FAFC]"
          >
            <Edit3 className="h-3 w-3 text-[#64748B]" />
            <span>Edit</span>
          </button>
          {event.htmlLink && (
            <a
              href={event.htmlLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:bg-[#F8FAFC]"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
      {event.description && (
        <p className="mt-2 line-clamp-2 text-xs text-[#64748B]">{event.description}</p>
      )}
    </article>
  );
}
