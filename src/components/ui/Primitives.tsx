import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ApprovalStatus,
  CaseStatus,
  ConfidenceLevel,
  ExtractionStatus,
  PriorityLevel,
  TaskStatus,
  ValidationSeverity,
} from '../../../shared/types';

export function BrandLogo({
  compact = false,
  inverted = false,
}: {
  compact?: boolean;
  inverted?: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <div
        className={`flex h-7 w-7 items-center justify-center rounded-lg border shadow-2xs transition-colors ${
          inverted
            ? 'border-teal-500/40 bg-teal-700 text-white'
            : 'border-slate-200/90 bg-white text-teal-700'
        }`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M5 6.5H19M5 12H14.5M5 17.5H19"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <circle cx="18.5" cy="12" r="1.8" fill="#10B981" />
        </svg>
      </div>
      {!compact && (
        <div className="flex items-baseline gap-1.5">
          <span
            className={`font-display text-[15px] font-bold tracking-tight ${
              inverted ? 'text-white' : 'text-[#111827]'
            }`}
          >
            EXPERTOS
          </span>
        </div>
      )}
    </div>
  );
}

export function SemanticStatusBadge({
  tone,
  label,
}: {
  tone: 'emerald' | 'amber' | 'red' | 'slate' | 'navy';
  label: string;
}) {
  const styles: Record<typeof tone, string> = {
    emerald: 'bg-emerald-50/80 text-emerald-800 border-emerald-200/80',
    amber: 'bg-amber-50/80 text-amber-800 border-amber-200/80',
    red: 'bg-rose-50/80 text-rose-800 border-rose-200/80',
    slate: 'bg-slate-100/80 text-slate-700 border-slate-200/80',
    navy: 'bg-teal-50/75 text-teal-800 border-teal-200/80',
  };

  const Icon =
    tone === 'emerald'
      ? CheckCircle2
      : tone === 'amber'
        ? Clock
        : tone === 'red'
          ? AlertTriangle
          : ShieldCheck;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${styles[tone]}`}
    >
      <Icon className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function CaseStatusTag({ status }: { status: CaseStatus }) {
  const map: Record<
    CaseStatus,
    { tone: 'emerald' | 'amber' | 'red' | 'slate' | 'navy'; label: string }
  > = {
    intake: { tone: 'slate', label: 'Intake' },
    in_review: { tone: 'navy', label: 'In Review' },
    exception_flagged: { tone: 'red', label: 'Exception Flagged' },
    awaiting_approval: { tone: 'amber', label: 'Awaiting Approval' },
    approved: { tone: 'emerald', label: 'Human Approved' },
    closed: { tone: 'slate', label: 'Closed' },
  };
  const cfg = map[status];
  return <SemanticStatusBadge tone={cfg.tone} label={cfg.label} />;
}

export function ValidationSeverityTag({ severity }: { severity: ValidationSeverity }) {
  if (severity === 'pass') return <SemanticStatusBadge tone="emerald" label="Pass" />;
  if (severity === 'warning') return <SemanticStatusBadge tone="amber" label="Review Needed" />;
  return <SemanticStatusBadge tone="red" label="Discrepancy" />;
}

export function ExtractionStatusTag({ status }: { status: ExtractionStatus }) {
  if (status === 'extracted') return <SemanticStatusBadge tone="emerald" label="Extracted" />;
  if (status === 'extracting') return <SemanticStatusBadge tone="amber" label="Extracting" />;
  if (status === 'failed') return <SemanticStatusBadge tone="red" label="Extraction Failed" />;
  return <SemanticStatusBadge tone="slate" label="Pending Extraction" />;
}

export function ApprovalStatusTag({ status }: { status: ApprovalStatus }) {
  if (status === 'approved') return <SemanticStatusBadge tone="emerald" label="Approved" />;
  if (status === 'approved_with_edits')
    return <SemanticStatusBadge tone="emerald" label="Approved with Edits" />;
  if (status === 'rejected') return <SemanticStatusBadge tone="red" label="Rejected" />;
  return <SemanticStatusBadge tone="amber" label="Pending Review" />;
}

export function TaskStatusTag({ status }: { status: TaskStatus }) {
  if (status === 'completed') return <SemanticStatusBadge tone="emerald" label="Completed" />;
  if (status === 'blocked') return <SemanticStatusBadge tone="red" label="Blocked" />;
  if (status === 'in_progress') return <SemanticStatusBadge tone="navy" label="In Progress" />;
  return <SemanticStatusBadge tone="slate" label="To Do" />;
}

export function PriorityLabel({ priority }: { priority: PriorityLevel }) {
  const colors: Record<PriorityLevel, string> = {
    low: 'text-[#64748B]',
    medium: 'text-[#111827]',
    high: 'text-amber-700 font-semibold',
    critical: 'text-rose-700 font-semibold',
  };
  const labels: Record<PriorityLevel, string> = {
    low: 'Low',
    medium: 'Standard',
    high: 'High',
    critical: 'Critical',
  };
  return <span className={`text-xs whitespace-nowrap ${colors[priority]}`}>{labels[priority]}</span>;
}

export function ConfidenceIndicator({ level }: { level: ConfidenceLevel }) {
  if (level === 'high') {
    return <SemanticStatusBadge tone="emerald" label="High Confidence" />;
  }
  if (level === 'moderate') {
    return <SemanticStatusBadge tone="amber" label="Moderate · Verify Evidence" />;
  }
  return <SemanticStatusBadge tone="red" label="Low · Escalate" />;
}

export function ProvenanceMarker({
  kind,
}: {
  kind: 'extracted_fact' | 'deterministic_check' | 'ai_suggestion' | 'human_decision';
}) {
  const config = {
    extracted_fact: {
      icon: FileSearch,
      label: 'Extracted Fact',
      cls: 'text-slate-700 bg-[#F1F5F9] border-slate-200/90',
    },
    deterministic_check: {
      icon: ShieldCheck,
      label: 'Deterministic Check',
      cls: 'text-teal-800 bg-teal-50/80 border-teal-200/80',
    },
    ai_suggestion: {
      icon: Sparkles,
      label: 'AI Suggestion',
      cls: 'text-amber-800 bg-amber-50/80 border-amber-200/80',
    },
    human_decision: {
      icon: UserCheck,
      label: 'Human Decision',
      cls: 'text-emerald-800 bg-emerald-50/80 border-emerald-200/80',
    },
  }[kind];

  const Icon = config.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${config.cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}) {
  return (
    <div className="surface-card rounded-xl p-10 text-center">
      <div className="mx-auto max-w-md space-y-3">
        <h3 className="font-display text-base font-semibold text-[#111827]">{title}</h3>
        <p className="text-sm leading-relaxed text-[#64748B]">{description}</p>
        {(actionLabel || secondaryActionLabel) && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {actionLabel && onAction && (
              <button
                type="button"
                onClick={onAction}
                className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white shadow-2xs transition-colors hover:bg-[#115E59] whitespace-nowrap shrink-0"
              >
                {actionLabel}
              </button>
            )}
            {secondaryActionLabel && onSecondaryAction && (
              <button
                type="button"
                onClick={onSecondaryAction}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
              >
                {secondaryActionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-xl border border-rose-200/90 bg-rose-50/75 px-4 py-3 text-sm text-rose-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded p-0.5 text-rose-700 transition-colors hover:bg-rose-100 hover:text-rose-950"
          aria-label="Dismiss error"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return (
    <div className="surface-card space-y-3 rounded-xl p-6">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 rounded-lg bg-[#F1F5F9]" />
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 p-4 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200/90 bg-white shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#64748B]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}
