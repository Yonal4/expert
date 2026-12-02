import React from 'react';
import { Calculator, ShieldAlert, Ship, Stethoscope } from 'lucide-react';
import type { IndustryId } from '../../../shared/types';

export interface IndustryTheme {
  id: IndustryId;
  icon: React.ComponentType<{ className?: string }>;
  accentHex: string;
  softBg: string;
  softBorder: string;
  iconText: string;
  barBg: string;
}

export const INDUSTRY_THEME: Record<IndustryId, IndustryTheme> = {
  trade: {
    id: 'trade',
    icon: Ship,
    accentHex: '#0F766E',
    softBg: 'bg-teal-50/75',
    softBorder: 'border-teal-200/80',
    iconText: 'text-teal-700',
    barBg: 'bg-teal-600',
  },
  claims: {
    id: 'claims',
    icon: ShieldAlert,
    accentHex: '#0369A1',
    softBg: 'bg-sky-50/75',
    softBorder: 'border-sky-200/80',
    iconText: 'text-sky-700',
    barBg: 'bg-sky-600',
  },
  medical: {
    id: 'medical',
    icon: Stethoscope,
    accentHex: '#047857',
    softBg: 'bg-emerald-50/75',
    softBorder: 'border-emerald-200/80',
    iconText: 'text-emerald-700',
    barBg: 'bg-emerald-600',
  },
  finance: {
    id: 'finance',
    icon: Calculator,
    accentHex: '#4338CA',
    softBg: 'bg-indigo-50/75',
    softBorder: 'border-indigo-200/80',
    iconText: 'text-indigo-700',
    barBg: 'bg-indigo-600',
  },
};

export function MetricRing({
  percentage,
  size = 76,
  strokeWidth = 7,
  color = '#0F766E',
  label,
}: {
  percentage: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percentage));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#F1F5F9"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-sm font-semibold text-[#111827] tabular-nums">
          {clamped}%
        </span>
        {label && <span className="text-[10px] text-[#64748B]">{label}</span>}
      </div>
    </div>
  );
}

export function HorizontalBarList({
  items,
  emptyLabel = 'No records yet',
}: {
  items: Array<{
    id: string;
    label: string;
    value: number;
    secondaryValue?: number;
    secondaryLabel?: string;
    colorHex?: string;
  }>;
  emptyLabel?: string;
}) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-xs text-[#64748B]">{emptyLabel}</p>;
  }
  const max = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="space-y-3.5">
      {items.map((item) => {
        const widthPct = Math.round((item.value / max) * 100);
        const secPct =
          typeof item.secondaryValue === 'number' && item.value > 0
            ? Math.min(widthPct, Math.round((item.secondaryValue / max) * 100))
            : 0;
        return (
          <div key={item.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-[#111827] truncate">{item.label}</span>
              <span className="font-mono text-[11px] text-[#64748B] tabular-nums shrink-0">
                {item.value}
                {typeof item.secondaryValue === 'number' && item.secondaryValue > 0
                  ? ` · ${item.secondaryValue} ${item.secondaryLabel || 'flagged'}`
                  : ''}
              </span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(widthPct, item.value > 0 ? 4 : 0)}%`,
                  backgroundColor: item.colorHex || '#0F766E',
                }}
              />
              {secPct > 0 && (
                <div
                  className="absolute left-0 top-0 h-full rounded-full bg-rose-500/85"
                  style={{ width: `${Math.max(secPct, 3)}%` }}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function StackedProportionBar({
  segments,
}: {
  segments: Array<{ label: string; value: number; colorHex: string }>;
}) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total === 0) {
    return (
      <div className="space-y-2">
        <div className="h-2.5 w-full rounded-full bg-[#F1F5F9]" />
        <p className="text-xs text-[#64748B]">No case volume recorded yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
        {segments.map((seg) => {
          if (seg.value <= 0) return null;
          const pct = (seg.value / total) * 100;
          return (
            <div
              key={seg.label}
              style={{ width: `${pct}%`, backgroundColor: seg.colorHex }}
              title={`${seg.label}: ${seg.value}`}
              className="h-full first:rounded-l-full last:rounded-r-full"
            />
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center gap-1.5 text-xs text-[#64748B]">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: seg.colorHex }}
            />
            <span>{seg.label}</span>
            <span className="font-mono text-[11px] font-medium text-[#111827] tabular-nums">
              {seg.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
