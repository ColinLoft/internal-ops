import React from 'react';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const toneClasses: Record<StatusTone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  info: 'bg-blue-50 text-blue-700',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  danger: 'bg-rose-50 text-rose-700',
};

const statusesByTone: Record<Exclude<StatusTone, 'neutral'>, ReadonlySet<string>> = {
  info: new Set(['applied', 'contacted', 'in_motion', 'negotiating', 'prospect', 'researching', 'sent', 'under_review']),
  success: new Set(['accepted', 'active', 'approved', 'awarded', 'complete', 'completed', 'deployed', 'fulfilled', 'live', 'paid', 'received', 'reporting', 'resolved', 'signed', 'won']),
  warning: new Set(['awaiting', 'draft', 'expected', 'in_progress', 'in_review', 'pending', 'scheduled', 'upcoming']),
  danger: new Set(['blocked', 'canceled', 'cancelled', 'closed', 'declined', 'discontinued', 'expired', 'failed', 'lost', 'overdue', 'rejected']),
};

const normalizeStatus = (status: string) => status.trim().toLowerCase().replace(/[\s-]+/g, '_');

export const statusTone = (status: string): StatusTone => {
  const normalized = normalizeStatus(status);
  if (normalized.startsWith('awaiting_')) return 'warning';
  for (const tone of ['info', 'success', 'warning', 'danger'] as const) {
    if (statusesByTone[tone].has(normalized)) return tone;
  }
  return 'neutral';
};

export const statusPillClasses = (tone: StatusTone) => `inline-flex min-h-[22px] shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium leading-none ${toneClasses[tone]}`;

export const StatusPill: React.FC<{ status: string; label?: string; tone?: StatusTone; className?: string }> = ({ status, label, tone = statusTone(status), className = '' }) => (
  <span data-status-tone={tone} className={`${statusPillClasses(tone)} ${className}`.trim()}>
    {label ?? status.replace(/[_-]+/g, ' ')}
  </span>
);
