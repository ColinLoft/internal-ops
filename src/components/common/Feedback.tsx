import React from 'react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden className={`flown-skeleton rounded-md bg-white/10 ${className}`} />
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div role="status" aria-label="Loading" className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
    {Array.from({ length: rows }, (_, index) => <Skeleton key={index} className="h-8 w-full" />)}
  </div>
);

export const CardSkeleton: React.FC<{ lines?: number }> = ({ lines = 3 }) => (
  <div role="status" aria-label="Loading" className="space-y-2 rounded-xl bg-black p-4">
    <Skeleton className="h-4 w-1/3" />
    {Array.from({ length: lines }, (_, index) => <Skeleton key={index} className="h-3 w-full" />)}
  </div>
);

interface EmptyStateProps {
  icon?: React.ElementType;
  title?: string;
  text: string;
  action?: string;
  onClick?: () => void;
  secondary?: { label: string; onClick: () => void; className?: string };
  compact?: boolean;
  large?: boolean;
}

/** "Nothing here yet": one line saying what belongs here and at most one action. Icons are accepted for compatibility but not drawn. */
export const EmptyState: React.FC<EmptyStateProps> = ({ title, text, action, onClick, secondary, compact, large }) => (
  <div className={`flown-empty flex flex-col items-start ${large ? 'is-large gap-2 px-6 py-12' : compact ? 'gap-1 px-2 py-3' : 'gap-2 px-2 py-4'}`}>
    {title && <p className={`font-semibold text-slate-900 ${large ? 'text-base' : 'text-sm'}`}>{title}</p>}
    <p className="max-w-md text-sm text-slate-600 [text-wrap:pretty]">{text}</p>
    {((action && onClick) || secondary) && <div className="mt-1 flex flex-wrap items-center gap-2">
      {action && onClick && <button type="button" onClick={onClick} className="inline-flex min-h-9 items-center rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700">{action}</button>}
      {secondary && <button type="button" onClick={secondary.onClick} className={`flown-ghost inline-flex min-h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${secondary.className || ''}`}>{secondary.label}</button>}
    </div>}
  </div>
);

const provenance = {
  manual: { label: 'Manual', style: 'bg-slate-100 text-slate-600' },
  automated: { label: 'Automated', style: 'bg-emerald-50 text-emerald-700' },
  ai: { label: 'AI-assisted', style: 'bg-violet-50 text-violet-700' },
} as const;

/** Distinguishes manually completed, rule-automated and AI-assisted items. */
export const ProvenanceBadge: React.FC<{ kind: keyof typeof provenance }> = ({ kind }) => (
  <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${provenance[kind].style}`}>{provenance[kind].label}</span>
);
