import { supabase } from '../../lib/supabase';
import { statusPillClasses, type StatusTone } from '../common/StatusPill';

export type Grant = {
  id: string; name: string; funder_name: string | null; funder_org_id: string | null; contact_id: string | null; contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  funder_emails: string[]; website_url: string | null; portal_url: string | null; application_url: string | null; stage: string; source: string | null; source_detail: string | null;
  secured_by_id: string | null; owner_id: string | null; amount_requested: number | null; amount_awarded: number | null; in_kind_requested: string | null; in_kind_awarded: string | null;
  match_required: string | null; restrictions: string | null; obligations: string | null; application_submitted_at: string | null; decision_due_at: string | null; decision_at: string | null;
  award_date: string | null; term_start: string | null; term_end: string | null; next_follow_up_at: string | null; funder_response: string | null; decision_notes: string | null; notes: string | null;
  project_id: string | null; grant_type: string; created_at: string; updated_at: string;
  next_action: string | null;
};

export const nextGrantDate = (grant: Pick<Grant, 'stage' | 'next_follow_up_at' | 'decision_due_at' | 'term_end'>) => {
  if (['closed', 'declined'].includes(grant.stage)) return null;
  const dates = [grant.next_follow_up_at, grant.stage === 'applied' ? grant.decision_due_at : null, ['active', 'reporting'].includes(grant.stage) ? grant.term_end : null].filter((date): date is string => Boolean(date));
  return dates.sort()[0] || null;
};

export const GRANT_TYPES = [['money', 'Money (cash)'], ['product', 'Product / in-kind'], ['both', 'Money + product']] as const;
export const typeLabel = (type: string) => (type === 'product' ? 'Product' : type === 'both' ? 'Money + product' : 'Money');
export const typeTone = (_type: string) => 'bg-slate-100 text-slate-700';

export const GRANT_STAGES = [
  ['not_started', 'Not started'],
  ['researching', 'Research / eligibility'],
  ['contacted', 'Contacted'],
  ['in_motion', 'In motion'],
  ['applied', 'Applied'],
  ['awarded', 'Awarded / granted'],
  ['active', 'Active / obligations'],
  ['reporting', 'Reporting'],
  ['declined', 'Declined / archived'],
] as const;
export const stageLabel = (stage: string) => GRANT_STAGES.find(([value]) => value === stage)?.[1] || stage;
export const stageTone = (stage: string) => {
  const tone: StatusTone = stage === 'not_started' ? 'neutral'
    : ['researching', 'contacted', 'in_motion'].includes(stage) ? 'info'
      : stage === 'applied' ? 'warning'
        : ['awarded', 'active', 'reporting'].includes(stage) ? 'success'
          : ['declined', 'closed'].includes(stage) ? 'danger' : 'neutral';
  return statusPillClasses(tone);
};
export const SOURCES = ['Research / search', 'Referral', 'Board member', 'Staff connection', 'Funder outreach', 'Event / conference', 'Newsletter / listing', 'Previous funder', 'Other'];
export const money = (value: number | null | undefined) => (value == null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(value)));
export const csvEscape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
export const downloadCsv = (name: string, rows: unknown[][]) => {
  const blob = new Blob([rows.map((row) => row.map(csvEscape).join(',')).join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  URL.revokeObjectURL(url);
};
export const goTo = (path: string) => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); };

export const askGrantAi = async <T = { text?: string }>(body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.functions.invoke('grant-ai', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    const detail = context instanceof Response ? await context.clone().json().catch(() => null) as { error?: string } | null : null;
    throw new Error(detail?.error || error.message);
  }
  if (data && typeof data === 'object' && 'error' in data) throw new Error(String((data as { error: unknown }).error));
  return data as T;
};

export const daysFromNow = (date: string | null | undefined) => {
  if (!date) return null;
  const target = new Date(`${date}T12:00:00`);
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
};
export const dueTone = (date: string | null | undefined) => { const days = daysFromNow(date); return days == null ? 'text-slate-500' : days < 0 ? 'font-semibold text-rose-600' : days <= 7 ? 'font-semibold text-amber-600' : 'text-slate-500'; };
