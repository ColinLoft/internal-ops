import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden className={`animate-pulse motion-reduce:animate-none rounded-md bg-white/10 ${className}`} />
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div role="status" aria-label="Loading" className="space-y-2 rounded-xl bg-black p-3">
    {Array.from({ length: rows }, (_, index) => <Skeleton key={index} className="h-8 w-full" />)}
  </div>
);

export const CardSkeleton: React.FC<{ lines?: number }> = ({ lines = 3 }) => (
  <div role="status" aria-label="Loading" className="space-y-2 rounded-xl bg-black p-4">
    <Skeleton className="h-4 w-1/3" />
    {Array.from({ length: lines }, (_, index) => <Skeleton key={index} className="h-3 w-full" />)}
  </div>
);

export const EmptyState: React.FC<{ icon?: React.ElementType; title?: string; text: string; action?: string; onClick?: () => void; compact?: boolean }> = ({ icon: Icon, title, text, action, onClick, compact }) => (
  <div className={`flown-empty flex flex-col items-center rounded-xl bg-slate-50 text-center ${compact ? 'gap-1 p-3' : 'gap-2 px-6 py-8'}`}>
    {Icon && <Icon className={compact ? 'h-4 w-4 text-slate-400' : 'h-5 w-5 text-slate-400'} />}
    {title && <p className="text-sm font-semibold text-slate-800">{title}</p>}
    <p className="text-sm text-slate-600">{text}</p>
    {action && onClick && <button type="button" onClick={onClick} className="mt-1 inline-flex min-h-9 items-center gap-1 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-700">{action}<ArrowUpRight className="h-3.5 w-3.5" /></button>}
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
