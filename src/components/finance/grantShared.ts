import { supabase } from '../../lib/supabase';
import { formatMoney, knownNumber } from '../../lib/amounts';

export type Grant = {
  id: string; name: string; funder_name: string | null; funder_org_id: string | null; contact_id: string | null; contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  funder_emails: string[]; website_url: string | null; portal_url: string | null; application_url: string | null; stage: string; source: string | null; source_detail: string | null;
  secured_by_id: string | null; owner_id: string | null; amount_requested: number | null; amount_awarded: number | null; in_kind_requested: string | null; in_kind_awarded: string | null;
  match_required: string | null; restrictions: string | null; obligations: string | null; application_submitted_at: string | null; decision_due_at: string | null; decision_at: string | null;
  award_date: string | null; term_start: string | null; term_end: string | null; next_follow_up_at: string | null; funder_response: string | null; decision_notes: string | null; notes: string | null;
  project_id: string | null; grant_type: string; created_at: string; updated_at: string;
  next_action: string | null;
  logo_url?: string | null;
  funder_domain?: string | null;
};

export const CLOSED_GRANT_STAGES = ['closed', 'closed_out', 'declined'];
export const OVERDUE_GRANT_FOLLOW_UPS = '/company/grants?followUp=overdue';

export const nextGrantDate = (grant: Pick<Grant, 'stage' | 'next_follow_up_at' | 'decision_due_at' | 'term_end'>) => {
  if (CLOSED_GRANT_STAGES.includes(grant.stage)) return null;
  const dates = [grant.next_follow_up_at, ['applied', 'submitted', 'under_review'].includes(grant.stage) ? grant.decision_due_at : null, ['awarded', 'active', 'reporting'].includes(grant.stage) ? grant.term_end : null].filter((date): date is string => Boolean(date));
  return dates.sort()[0] || null;
};

export type GrantView = 'discover' | 'applying' | 'awarded';
export const grantView = (stage: string): GrantView => ['awarded', 'active', 'reporting', 'closed', 'closed_out'].includes(stage)
  ? 'awarded' : ['writing', 'internal_review', 'applied', 'submitted', 'under_review', 'in_motion', 'declined'].includes(stage) ? 'applying' : 'discover';

export const GRANT_TYPES = [['money', 'Money (cash)'], ['product', 'Product / in-kind'], ['both', 'Money + product']] as const;
export const typeLabel = (type: string) => (type === 'product' ? 'Product' : type === 'both' ? 'Money + product' : 'Money');
export const typeTone = (type: string) => (type === 'product' ? 'bg-slate-100 text-slate-800' : type === 'both' ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-800');

export const GRANT_STAGES = [
  ['spotted', 'Spotted'], ['screening', 'Screening'], ['writing', 'Writing'], ['internal_review', 'Internal review'],
  ['submitted', 'Submitted'], ['under_review', 'Under review'], ['awarded', 'Awarded'], ['declined', 'Declined'], ['closed_out', 'Closed out'],
] as const;
export const stageLabel = (stage: string) => GRANT_STAGES.find(([value]) => value === stage)?.[1] || ({ prospect: 'Spotted', applied: 'Submitted', reporting: 'Reporting', closed: 'Closed out' } as Record<string, string>)[stage] || stage;
// Colour means status only: green done, blue in progress with someone else, everything else neutral. Red and amber are kept for overdue and due soon.
/** Pipeline tint: slate while discovering, blue while applying, green once awarded. Closed and declined stay neutral. */
export const stageTone = (stage: string) => (['declined', 'closed', 'closed_out'].includes(stage) ? 'bg-slate-100 text-slate-700' : grantView(stage) === 'awarded' ? 'bg-emerald-50 text-emerald-700' : grantView(stage) === 'applying' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700');
/** Next-date colour on the Grants list: red when overdue, blue inside a week, muted after. */
export const nextDateTone = (date: string | null | undefined) => { const days = daysFromNow(date); return days == null ? 'text-slate-500' : days < 0 ? 'font-semibold text-rose-600' : days <= 7 ? 'font-semibold text-[#78abff]' : 'text-slate-500'; };
export const SOURCES = ['Research / search', 'Referral', 'Board member', 'Staff connection', 'Funder outreach', 'Event / conference', 'Newsletter / listing', 'Previous funder', 'Other'];
export const money = (value: unknown) => formatMoney(value, 'USD', 0);
/** A cash cell: a missing amount reads as a dash, never as Unknown or $0. */
export const cashText = (value: unknown) => (knownNumber(value) === null ? '—' : money(value));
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
  const target = new Date(`${date.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  return Math.round((Date.UTC(target.getFullYear(), target.getMonth(), target.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
};
export const overdueText = (date: string | null | undefined) => { const days = daysFromNow(date); return days != null && days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} overdue` : null; };
export const hasOverdueGrantFollowUp = (grant: Pick<Grant, 'stage' | 'next_follow_up_at'>) =>
  !CLOSED_GRANT_STAGES.includes(grant.stage) && (daysFromNow(grant.next_follow_up_at) ?? 0) < 0;
export const dueTone = (date: string | null | undefined) => { const days = daysFromNow(date); return days == null ? 'text-slate-500' : days < 0 ? 'font-semibold text-rose-600' : days <= 7 ? 'font-semibold text-amber-600' : 'text-slate-500'; };
