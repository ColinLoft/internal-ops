import { knownNumber } from '../../lib/amounts';
import { budgetPath, financeToday, giftPath, grantPath, type Sources } from './financeLive';
import type { TreasuryTransaction } from './financeStripe';

export const overviewRanges = { '7d': '7 days', '30d': '30 days', '90d': '90 days', year: 'This year' } as const;
export type OverviewRange = keyof typeof overviewRanges;

/** One money movement, from Stripe Treasury or from records kept in Flown. Amounts are signed cents. */
export type Movement = {
  id: string; title: string; category: string; date: string | null; cents: number | null;
  status: 'completed' | 'pending' | 'failed'; refund: boolean; href?: string; source: 'stripe' | 'records';
};

/** Stripe returns the latest 100 Treasury transactions; a full page may not reach back to the start of a range. */
export const STRIPE_TRANSACTION_PAGE = 100;

const flowLabels: Record<string, string> = {
  received_credit: 'Money received', received_debit: 'Debit received', outbound_payment: 'Payment sent', outbound_transfer: 'Transfer out',
  inbound_transfer: 'Transfer in', issuing_authorization: 'Card purchase', credit_reversal: 'Credit reversed', debit_reversal: 'Debit reversed', other: 'Other',
};

const localDate = (seconds: number) => financeToday(new Date(seconds * 1000));

export function stripeMovements(rows: TreasuryTransaction[]): Movement[] {
  return rows.map((row) => ({
    id: row.id,
    title: row.description || flowLabels[row.flowType ?? 'other'] || 'Transaction',
    category: flowLabels[row.flowType ?? 'other'] ?? 'Transaction',
    date: localDate(row.created),
    cents: row.amount,
    status: row.status === 'posted' ? 'completed' : row.status === 'open' ? 'pending' : 'failed',
    refund: /reversal/.test(row.flowType ?? ''),
    source: 'stripe',
  }));
}

const toCents = (value: unknown) => { const amount = knownNumber(value); return amount === null ? null : Math.round(amount * 100); };
const fieldDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
const recordLink = (path: string, id: string) => `${path}?record=${encodeURIComponent(id)}`;
const receivedGift = ['received', 'receipted', 'acknowledged', 'recognized'];

/**
 * Cash that actually moved, as recorded in Flown: received grant payments, received cash gifts and expenses.
 * Grant awards, pending applications, pledges and in-kind gifts are not cash and never appear.
 * Expenses that are not yet paid are listed as pending and never counted in totals.
 */
export function recordMovements(sources: Sources): Movement[] {
  const grants = Array.isArray(sources.grants) ? sources.grants : [];
  const byGrant = new Map(grants.map((grant) => [grant.id, grant.name]));
  const payments = Array.isArray(sources.payments) ? sources.payments.filter(({ status }) => status === 'received') : [];
  const gifts = Array.isArray(sources.gifts) ? sources.gifts.filter((row) => receivedGift.includes(row.status) && row.fields.type === 'cash') : [];
  const expenses = Array.isArray(sources.expenses) ? sources.expenses : [];
  return [
    ...payments.map((row): Movement => ({ id: `grant:${row.id}`, title: byGrant.get(row.grant_id) ?? 'Grant payment', category: 'Grant payment',
      date: row.received_date, cents: toCents(row.amount), status: 'completed', refund: false, href: `${grantPath}/${row.grant_id}`, source: 'records' })),
    ...gifts.map((row): Movement => ({ id: `gift:${row.id}`, title: row.title, category: 'Cash donation',
      date: fieldDate(row.fields.received_at), cents: toCents(row.fields.value), status: 'completed', refund: false, href: recordLink(giftPath, row.id), source: 'records' })),
    ...expenses.map((row): Movement => {
      const cents = toCents(row.fields.amount);
      const line = typeof row.fields.budget_line === 'string' && row.fields.budget_line.trim() ? row.fields.budget_line.trim() : 'Expense';
      return { id: `expense:${row.id}`, title: row.title, category: line, date: fieldDate(row.fields.expense_date), cents: cents === null ? null : -cents,
        status: row.status === 'paid' ? 'completed' : 'pending', refund: false, href: recordLink(budgetPath, row.id), source: 'records' };
    }),
  ];
}

const shift = (date: string, days: number) => {
  const [year, month, day] = date.split('-').map(Number);
  return financeToday(new Date(year, month - 1, day + days, 12));
};

export function rangeStart(range: OverviewRange, today = financeToday()) {
  if (range === 'year') return `${today.slice(0, 4)}-01-01`;
  return shift(today, -(Number(range.replace('d', '')) - 1));
}

export const newestFirst = (a: Movement, b: Movement) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title);

export type Bucket = { label: string; start: string; end: string; income: number; expenses: number };
export type Flow = {
  income: number; expenses: number; net: number; buckets: Bucket[]; settled: number;
  /** Rows in the range that could not be counted because the amount is missing. */
  unknown: number;
  /** Records with no date, which can't be placed in any range. */
  undated: number;
  /** Earliest date the data covers when the provider returned only a partial page; null when the range is fully covered. */
  coveredFrom: string | null;
};

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

function buckets(range: OverviewRange, start: string, today: string): Bucket[] {
  const make = (from: string, to: string, label: string): Bucket => ({ label, start: from, end: to, income: 0, expenses: 0 });
  if (range === 'year') {
    const months = Number(today.slice(5, 7));
    return Array.from({ length: months }, (_, index) => {
      const month = String(index + 1).padStart(2, '0');
      const from = `${today.slice(0, 4)}-${month}-01`;
      const last = financeToday(new Date(Number(today.slice(0, 4)), index + 1, 0, 12));
      return make(from, last < today ? last : today, monthLabel.format(utc(from)));
    });
  }
  const step = range === '90d' ? 7 : 1;
  const result: Bucket[] = [];
  for (let from = start; from <= today; from = shift(from, step)) {
    const to = shift(from, step - 1);
    result.push(make(from, to < today ? to : today, dayLabel.format(utc(from))));
  }
  return result;
}

/** Totals and chart buckets for settled cash in a range. Pending, failed and amount-less rows never count. */
export function cashFlow(rows: Movement[], range: OverviewRange, options: { partialPage?: boolean } = {}, today = financeToday()): Flow {
  const start = rangeStart(range, today);
  const inRange = rows.filter(({ date }) => date && date >= start && date <= today);
  const settled = inRange.filter(({ status }) => status === 'completed');
  const counted = settled.filter(({ cents }) => cents !== null);
  const chart = buckets(range, start, today);
  for (const row of counted) {
    const bucket = chart.find(({ start: from, end }) => row.date! >= from && row.date! <= end);
    if (!bucket) continue;
    if (row.cents! > 0) bucket.income += row.cents!; else bucket.expenses += -row.cents!;
  }
  const income = counted.reduce((sum, { cents }) => sum + Math.max(0, cents!), 0);
  const expenses = counted.reduce((sum, { cents }) => sum + Math.max(0, -cents!), 0);
  const oldest = rows.reduce<string | null>((min, { date }) => date && (!min || date < min) ? date : min, null);
  return {
    income, expenses, net: income - expenses, buckets: chart, settled: counted.length,
    unknown: settled.length - counted.length,
    undated: rows.filter(({ date, status }) => !date && status === 'completed').length,
    coveredFrom: options.partialPage && oldest && oldest > start ? oldest : null,
  };
}

/** Money actually received from grants and cash gifts, all time. Awards and pledges are not receipts. */
export function fundingTotals(sources: Sources) {
  const rows = recordMovements(sources).filter(({ status }) => status === 'completed');
  const sum = (category: string) => {
    const matches = rows.filter((row) => row.category === category);
    return { cents: matches.reduce((total, { cents }) => total + (cents ?? 0), 0), count: matches.length, unknown: matches.filter(({ cents }) => cents === null).length };
  };
  const activeGrants = Array.isArray(sources.grants) ? sources.grants.filter(({ stage }) => ['awarded', 'active', 'reporting'].includes(stage)).length : null;
  return { grants: sum('Grant payment'), gifts: sum('Cash donation'), activeGrants };
}
