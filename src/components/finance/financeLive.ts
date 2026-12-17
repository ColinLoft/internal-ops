import { knownNumber, sumKnownAmounts } from '../../lib/amounts';
import { supabase } from '../../lib/supabase';

export const grantPath = '/company/grants';
export const budgetPath = '/engineering/flown/budget-expenses';
export const giftPath = '/engineering/flown/donations';
export const sponsorPath = '/engineering/flown/fiscal-sponsor';
export const financePeriods = { month: 'This month', quarter: 'This quarter', year: 'This year', all: 'All time' } as const;
export type Period = keyof typeof financePeriods;

type Grant = { id: string; name: string; stage: string; grant_type: string; amount_requested: number | null; amount_awarded: number | null; award_date: string | null; decision_due_at: string | null };
type Payment = { id: string; grant_id: string; amount: number; status: string; received_date: string | null };
type Report = { id: string; grant_id: string; title: string; due_date: string | null };
type RecordRow = { id: string; record_type: string; title: string; status: string; fields: Record<string, unknown> };
export type Source<T> = T[] | 'unavailable' | 'restricted' | 'loading';
export type Sources = { grants: Source<Grant>; payments: Source<Payment>; reports: Source<Report>; gifts: Source<RecordRow>; expenses: Source<RecordRow> };
export const initialSources: Sources = { grants: 'loading', payments: 'loading', reports: 'loading', gifts: 'loading', expenses: 'loading' };

async function readPages<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<Source<T>> {
  const rows: T[] = [];
  try {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await load(offset, offset + 499);
      if (error || !data) throw error ?? new Error('Empty Finance query response');
      rows.push(...data);
      if (data.length < 500) return rows;
    }
  } catch (error) {
    console.error('Finance records could not be loaded:', error);
    return 'unavailable';
  }
}

function readRecords(module: string, type: string) {
  return readPages<RecordRow>((from, to) => supabase.from('flown_records').select('id,record_type,title,status,fields')
    .eq('module_key', module).eq('record_type', type).is('deleted_at', null).eq('is_test', false).order('id').range(from, to));
}

export async function readFinance(paths: string[]): Promise<Sources> {
  const grantsVisible = paths.includes(grantPath);
  const restricted = 'restricted' as const;
  const [grants, payments, reports, gifts, expenses] = await Promise.all([
    grantsVisible ? readPages<Grant>((from, to) => supabase.from('grants')
      .select('id,name,stage,grant_type,amount_requested,amount_awarded,award_date,decision_due_at').order('id').range(from, to)) : restricted,
    grantsVisible ? readPages<Payment>((from, to) => supabase.from('grant_payments')
      .select('id,grant_id,amount,status,received_date').eq('status', 'received').order('id').range(from, to)) : restricted,
    grantsVisible ? readPages<Report>((from, to) => supabase.from('grant_reports')
      .select('id,grant_id,title,due_date').in('status', ['upcoming', 'overdue']).order('id').range(from, to)) : restricted,
    paths.includes(giftPath) ? readRecords('donations', 'gift') : restricted,
    paths.includes(budgetPath) ? readRecords('budget-expenses', 'expense') : restricted,
  ]);
  return { grants, payments, reports, gifts, expenses };
}

export function financeToday(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export type Activity = { id: string; title: string; href: string; category: string; amount: number | null; date: string | null; status: string; incoming: boolean };
type Amount = { amount: unknown; date: string | null };
const pendingStages = new Set(['applied', 'submitted', 'under_review', 'in_motion']);
const awardStages = new Set(['awarded', 'active', 'reporting', 'closed', 'closed_out']);
const recordLink = (path: string, id: string) => `${path}?record=${encodeURIComponent(id)}`;
const fieldDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;

export function summarizeFinance(sources: Sources, period: Period, today = financeToday()) {
  const [year, month] = today.split('-');
  const start = period === 'month' ? `${year}-${month}-01`
    : period === 'quarter' ? `${year}-${String(Math.floor((Number(month) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`
      : `${year}-01-01`;
  const within = (date: string | null) => period === 'all' ? !date || date <= today : !!date && date >= start && date <= today;
  const total = (rows: Amount[]) => {
    const matches = rows.filter(({ date }) => within(date));
    const undated = period === 'all' ? 0 : rows.filter(({ date }) => !date).length;
    const { total: amount, unknownCount } = sumKnownAmounts(matches.map(({ amount }) => amount));
    return { amount: matches.length && !undated ? amount : null, count: matches.length, missing: unknownCount + undated };
  };
  const grants = Array.isArray(sources.grants) ? sources.grants : [];
  const gifts = Array.isArray(sources.gifts) ? sources.gifts : [];
  const payments = Array.isArray(sources.payments) ? sources.payments : [];
  const expenses = Array.isArray(sources.expenses) ? sources.expenses : [];
  const reports = Array.isArray(sources.reports) ? sources.reports : [];
  const byGrant = new Map(grants.map((grant) => [grant.id, grant]));
  const pending = grants.filter((grant) => pendingStages.has(grant.stage));
  const giftRows: Activity[] = gifts.filter(({ status }) => ['received', 'receipted', 'acknowledged', 'recognized'].includes(status))
    .map((row) => ({ id: row.id, title: row.title, href: recordLink(giftPath, row.id), category: row.fields.type === 'cash' ? 'Cash gift' : row.fields.type === 'in-kind' ? 'In-kind gift' : 'Gift',
      amount: knownNumber(row.fields.value), date: fieldDate(row.fields.received_at), status: row.status, incoming: true }));
  const grantRows: Activity[] = payments.filter(({ status }) => status === 'received').map((row) => ({
    id: row.id, title: byGrant.get(row.grant_id)?.name ?? 'Grant payment', href: `${grantPath}/${row.grant_id}`,
    category: 'Grant payment', amount: knownNumber(row.amount), date: row.received_date, status: row.status, incoming: true,
  }));
  const expenseRows: Activity[] = expenses.map((row) => ({
    id: row.id, title: row.title, href: recordLink(budgetPath, row.id), category: 'Expense',
    amount: knownNumber(row.fields.amount), date: fieldDate(row.fields.expense_date), status: row.status, incoming: false,
  }));
  const newest = (a: Activity, b: Activity) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title);
  const upcoming = [
    ...pending.map((grant) => ({ id: grant.id, title: grant.name, date: grant.decision_due_at, kind: 'Decision expected', grantId: grant.id })),
    ...reports.map((report) => ({ id: report.id, title: report.title, date: report.due_date, kind: 'Report due', grantId: report.grant_id })),
  ].filter((item) => item.date && item.date >= today).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  const cashGifts = giftRows.filter(({ category }) => category === 'Cash gift');
  return {
    awards: total(grants.filter((grant) => awardStages.has(grant.stage) && grant.grant_type !== 'product')
      .map((grant) => ({ amount: grant.amount_awarded, date: grant.award_date }))),
    grantReceipts: total(grantRows),
    cashDonations: total(cashGifts),
    receipts: total([...grantRows, ...cashGifts]),
    expenses: total(expenseRows.filter(({ status }) => status === 'paid')),
    pending: { count: pending.length, ...sumKnownAmounts(pending.filter(({ grant_type }) => grant_type !== 'product').map(({ amount_requested }) => amount_requested)) },
    upcoming,
    donations: giftRows.filter(({ date }) => within(date)).sort(newest),
    activity: [...grantRows, ...cashGifts, ...expenseRows].filter(({ date }) => within(date)).sort(newest),
  };
}
