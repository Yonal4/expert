import React, { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { INDUSTRY_DEFINITIONS, INDUSTRY_LIST } from '../../shared/industries';
import type {
  CaseRecord,
  DocumentRecord,
  IndustryId,
  PriorityLevel,
  TaskRecord,
  TaskStatus,
  TeamMemberView,
} from '../../shared/types';
import {
  CaseStatusTag,
  EmptyState,
  ErrorBanner,
  Modal,
  PriorityLabel,
  TaskStatusTag,
} from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

export function TasksAndCasesScreen({
  cases,
  tasks,
  documents,
  members,
  onSelectCase,
  onOpenNewCase,
  onTaskCreated,
  onTaskUpdated,
}: {
  cases: CaseRecord[];
  tasks: TaskRecord[];
  documents: DocumentRecord[];
  members: TeamMemberView[];
  onSelectCase: (caseId: string) => void;
  onOpenNewCase: (industry?: IndustryId) => void;
  onTaskCreated: (t: TaskRecord) => void;
  onTaskUpdated: (t: TaskRecord) => void;
}) {
  const [activeTab, setActiveTab] = useState<'cases' | 'tasks'>('cases');
  const [industryFilter, setIndustryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [taskModalOpen, setTaskModalOpen] = useState(false);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskIndustry, setTaskIndustry] = useState<IndustryId>('trade');
  const [taskCaseId, setTaskCaseId] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [taskPriority, setTaskPriority] = useState<PriorityLevel>('medium');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskDocId, setTaskDocId] = useState('');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (industryFilter !== 'all' && c.industry !== industryFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (q) {
        return (
          c.title.toLowerCase().includes(q) ||
          c.referenceCode.toLowerCase().includes(q) ||
          c.counterpartyName.toLowerCase().includes(q) ||
          (c.assignedUserName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [cases, industryFilter, statusFilter, searchQuery]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (industryFilter !== 'all' && t.industry !== industryFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (q) {
        return (
          t.title.toLowerCase().includes(q) ||
          (t.caseReferenceCode || '').toLowerCase().includes(q) ||
          (t.assignedUserName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tasks, industryFilter, statusFilter, searchQuery]);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await apiClient.createTask({
        title: taskTitle,
        description: taskDesc,
        industry: taskIndustry,
        caseId: taskCaseId || null,
        assignedUserId: taskAssigneeId || null,
        priority: taskPriority,
        dueDate: taskDueDate || null,
        associatedDocumentIds: taskDocId ? [taskDocId] : [],
        requiresHumanApproval: requiresApproval,
      });
      onTaskCreated(res.task);
      setTaskTitle('');
      setTaskDesc('');
      setTaskModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create task.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTaskStatusChange(taskId: string, status: TaskStatus) {
    try {
      const res = await apiClient.updateTask(taskId, { status });
      onTaskUpdated(res.task);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update task.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Operations Queue
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Tasks & Cases
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Manage cross-workspace cases, assign employee tasks, set deadlines, and track associated
            source documents.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTaskModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Create Task</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNewCase('trade')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Open Case</span>
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="flex w-fit items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('cases');
              setStatusFilter('all');
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === 'cases'
                ? 'bg-white text-[#111827] shadow-2xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Cases ({filteredCases.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('tasks');
              setStatusFilter('all');
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === 'tasks'
                ? 'bg-white text-[#111827] shadow-2xs'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Operational Tasks ({filteredTasks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'cases'
                  ? 'Search reference, title, counterparty...'
                  : 'Search task or assignee...'
              }
              className="w-56 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#059669] focus:outline-none"
          >
            <option value="all">All Statuses</option>
            {activeTab === 'cases' ? (
              <>
                <option value="intake">Intake</option>
                <option value="in_review">In Review</option>
                <option value="exception_flagged">Exception Flagged</option>
                <option value="awaiting_approval">Awaiting Approval</option>
                <option value="approved">Approved</option>
                <option value="closed">Closed</option>
              </>
            ) : (
              <>
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="blocked">Blocked</option>
                <option value="completed">Completed</option>
              </>
            )}
          </select>

          <select
            aria-label="Filter by industry"
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#059669] focus:outline-none"
          >
            <option value="all">All Industries</option>
            {INDUSTRY_LIST.map((ind) => (
              <option key={ind.id} value={ind.id}>
                {ind.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeTab === 'cases' ? (
        filteredCases.length === 0 ? (
          <EmptyState
            title="No cases match the current filter"
            description="Open a new case in Trade, Claims, Medical, or Finance to start processing documents and deterministic checks."
            actionLabel="Open New Case"
            onAction={() => onOpenNewCase('trade')}
          />
        ) : (
          <div className="surface-card overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Reference</th>
                  <th className="px-4 py-2.5 font-medium">Title & Counterparty</th>
                  <th className="px-4 py-2.5 font-medium">Workspace</th>
                  <th className="px-4 py-2.5 font-medium">Assignee</th>
                  <th className="px-4 py-2.5 font-medium">Due Date</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Priority</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCases.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onSelectCase(c.id)}
                    className="cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                  >
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#111827] whitespace-nowrap">
                      {c.referenceCode}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-[#111827]">{c.title}</p>
                      <p className="text-xs text-[#64748B]">{c.counterpartyName}</p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#64748B]">
                      {INDUSTRY_DEFINITIONS[c.industry].shortName}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#64748B]">
                      {c.assignedUserName || 'Unassigned'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#64748B] tabular-nums">
                      {c.dueDate || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <CaseStatusTag status={c.status} />
                    </td>
                    <td className="px-4 py-2.5">
                      <PriorityLabel priority={c.priority} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          title="No tasks match the current filter"
          description="Create operational tasks assigned to team members with due dates, linked documents, and human approval requirements."
          actionLabel="Create First Task"
          onAction={() => setTaskModalOpen(true)}
        />
      ) : (
        <div className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/75 bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#64748B]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Task</th>
                <th className="px-4 py-2.5 font-medium">Case / Industry</th>
                <th className="px-4 py-2.5 font-medium">Assigned Employee</th>
                <th className="px-4 py-2.5 font-medium">Due Date</th>
                <th className="px-4 py-2.5 font-medium">Priority</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTasks.map((t) => (
                <tr key={t.id} className="transition-colors hover:bg-[#F8FAFC]">
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-[#111827]">{t.title}</p>
                    {t.description && (
                      <p className="line-clamp-1 text-xs text-[#64748B]">{t.description}</p>
                    )}
                    {t.requiresHumanApproval && (
                      <p className="mt-0.5 text-[11px] font-medium text-amber-700">
                        Requires human supervisor approval
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-[#64748B]">
                    {t.caseReferenceCode ? (
                      <button
                        type="button"
                        onClick={() => t.caseId && onSelectCase(t.caseId)}
                        className="font-mono text-[#059669] hover:underline"
                      >
                        {t.caseReferenceCode}
                      </button>
                    ) : (
                      INDUSTRY_DEFINITIONS[t.industry].shortName
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-[#111827]">
                    {t.assignedUserName || 'Unassigned'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-[#64748B] tabular-nums">
                    {t.dueDate || '—'}
                  </td>
                  <td className="px-4 py-2.5">
                    <PriorityLabel priority={t.priority} />
                  </td>
                  <td className="px-4 py-2.5">
                    <TaskStatusTag status={t.status} />
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      aria-label={`Update status for ${t.title}`}
                      value={t.status}
                      onChange={(e) => handleTaskStatusChange(t.id, e.target.value as TaskStatus)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-[#111827]"
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="blocked">Blocked</option>
                      <option value="completed">Completed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Task Modal */}
      <Modal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title="Create Operational Task"
        subtitle="Assign work to an employee with case linkage, due date, and optional approval gate."
      >
        <form onSubmit={handleCreateTask} className="space-y-4">
          <div>
            <label htmlFor="task-title" className="block text-xs font-medium text-[#111827]">
              Task Title
            </label>
            <input
              id="task-title"
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Verify amended Commercial Invoice unit quantity with supplier"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827] focus:border-[#059669] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="task-industry" className="block text-xs font-medium text-[#111827]">
                Industry
              </label>
              <select
                id="task-industry"
                value={taskIndustry}
                onChange={(e) => setTaskIndustry(e.target.value as IndustryId)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
              >
                {INDUSTRY_LIST.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-case" className="block text-xs font-medium text-[#111827]">
                Associated Case (Optional)
              </label>
              <select
                id="task-case"
                value={taskCaseId}
                onChange={(e) => setTaskCaseId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
              >
                <option value="">None</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.referenceCode} — {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="task-assignee" className="block text-xs font-medium text-[#111827]">
                Assign Employee
              </label>
              <select
                id="task-assignee"
                value={taskAssigneeId}
                onChange={(e) => setTaskAssigneeId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-priority" className="block text-xs font-medium text-[#111827]">
                Priority
              </label>
              <select
                id="task-priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as PriorityLevel)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
              >
                <option value="low">Low</option>
                <option value="medium">Standard</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label htmlFor="task-due" className="block text-xs font-medium text-[#111827]">
                Due Date
              </label>
              <input
                id="task-due"
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#111827]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="task-doc" className="block text-xs font-medium text-[#111827]">
              Associated Document (Optional)
            </label>
            <select
              id="task-doc"
              value={taskDocId}
              onChange={(e) => setTaskDocId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#111827]"
            >
              <option value="">None</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fileName} ({d.classification})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="task-desc" className="block text-xs font-medium text-[#111827]">
              Instructions
            </label>
            <textarea
              id="task-desc"
              rows={2}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-[#111827]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#475569]">
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e) => setRequiresApproval(e.target.checked)}
              className="rounded border-slate-300 text-[#059669]"
            />
            <span>Mark as requiring supervisor approval before completion</span>
          </label>

          <div className="flex justify-end gap-2.5 border-t border-slate-200/75 pt-4">
            <button
              type="button"
              onClick={() => setTaskModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Create Task'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
