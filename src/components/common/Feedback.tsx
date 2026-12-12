import React from 'react';
import { ArrowUpRight } from 'lucide-react';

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

/** "Nothing here yet", drawn around the blue beacon so empty screens read as designed rather than broken. */
export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, title, text, action, onClick, secondary, compact, large }) => (
  <div className={`flown-empty flex flex-col items-center justify-center rounded-xl bg-slate-50 text-center ${large ? 'is-large gap-2 px-6 py-10' : compact ? 'gap-1 p-3' : 'gap-2 px-6 py-8'}`}>
    <span aria-hidden className={`flown-beacon ${large ? 'h-[190px] w-[190px]' : compact ? 'h-[72px] w-[72px]' : 'h-[120px] w-[120px]'}`}>
      <img src="/brand/beacon-disc.png" alt="" width={480} height={480} loading="lazy" decoding="async" />
      {Icon && <Icon className={large ? 'h-7 w-7' : compact ? 'h-4 w-4' : 'h-5 w-5'} />}
    </span>
    {title && <p className={`font-semibold text-slate-800 ${large ? 'text-base' : 'text-sm'}`}>{title}</p>}
    <p className="max-w-sm text-sm text-slate-600 [text-wrap:balance]">{text}</p>
    {((action && onClick) || secondary) && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
      {action && onClick && <button type="button" onClick={onClick} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700">{action}<ArrowUpRight className="h-3.5 w-3.5" /></button>}
      {secondary && <button type="button" onClick={secondary.onClick} className={`flown-ghost inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${secondary.className || ''}`}>{secondary.label}</button>}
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
