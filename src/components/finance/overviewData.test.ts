import { describe, expect, it } from 'vitest';
import type { Sources } from './financeLive';
import { cashFlow, fundingTotals, rangeStart, recordMovements, stripeMovements, type Movement } from './overviewData';

const today = '2026-12-17';
const sources = (overrides: Partial<Sources>): Sources => ({ grants: [], payments: [], reports: [], gifts: [], expenses: [], ...overrides });
const row = (id: string, cents: number | null, date: string | null, status: Movement['status'] = 'completed'): Movement =>
  ({ id, title: id, category: 'Test', date, cents, status, refund: false, source: 'records' });

describe('Finance overview data', () => {
  it('counts only cash that moved: no awards, pledges, in-kind gifts or unpaid expenses', () => {
    const rows = recordMovements(sources({
      grants: [{ id: 'g1', name: 'Prop 4', stage: 'awarded', grant_type: 'state', amount_requested: 90000, amount_awarded: 90000, award_date: '2026-12-01', decision_due_at: null }],
      payments: [{ id: 'p1', grant_id: 'g1', amount: 10000, status: 'received', received_date: '2026-12-10' }],
      gifts: [
        { id: 'c1', record_type: 'gift', title: 'Cash gift', status: 'received', fields: { type: 'cash', value: 250, received_at: '2026-12-11' } },
        { id: 'k1', record_type: 'gift', title: 'Donated printer', status: 'received', fields: { type: 'in-kind', value: 1200, received_at: '2026-12-11' } },
        { id: 'pl', record_type: 'gift', title: 'Pledge', status: 'pledged', fields: { type: 'cash', value: 5000, received_at: null } },
      ],
      expenses: [
        { id: 'e1', record_type: 'expense', title: 'Filament', status: 'paid', fields: { amount: 80, expense_date: '2026-12-12' } },
        { id: 'e2', record_type: 'expense', title: 'Camera', status: 'approved', fields: { amount: 400, expense_date: '2026-12-13' } },
      ],
    }));
    expect(rows.map(({ title }) => title).sort()).toEqual(['Camera', 'Cash gift', 'Filament', 'Prop 4']);
    expect(rows.find(({ title }) => title === 'Camera')?.status).toBe('pending');
    const flow = cashFlow(rows, '30d', {}, today);
    expect([flow.income, flow.expenses, flow.net]).toEqual([1025000, 8000, 1017000]);
    expect(fundingTotals(sources({ payments: [{ id: 'p1', grant_id: 'g1', amount: 10000, status: 'received', received_date: '2026-12-10' }],
      grants: [{ id: 'g1', name: 'Prop 4', stage: 'applied', grant_type: 'state', amount_requested: 1, amount_awarded: null, award_date: null, decision_due_at: null }] })))
      .toMatchObject({ grants: { cents: 1000000, count: 1 }, activeGrants: 0 });
  });

  it('classifies Stripe Treasury rows by status and flow', () => {
    const [posted, open, voided, reversal] = stripeMovements([
      { id: 'a', amount: 100, description: '', flowType: 'received_credit', status: 'posted', created: 0 },
      { id: 'b', amount: -100, description: 'Rent', flowType: 'outbound_payment', status: 'open', created: 0 },
      { id: 'c', amount: -100, description: '', flowType: 'outbound_payment', status: 'void', created: 0 },
      { id: 'd', amount: 100, description: '', flowType: 'credit_reversal', status: 'posted', created: 0 },
    ]);
    expect([posted.status, open.status, voided.status]).toEqual(['completed', 'pending', 'failed']);
    expect([posted.title, open.title, reversal.refund]).toEqual(['Money received', 'Rent', true]);
  });

  it('limits totals to the range and leaves pending, failed and amount-less rows out', () => {
    expect(rangeStart('7d', today)).toBe('2026-12-11');
    expect(rangeStart('90d', today)).toBe('2026-09-19');
    expect(rangeStart('year', today)).toBe('2026-01-01');
    const rows = [row('in', 500, '2026-12-11'), row('old', 900, '2026-12-10'), row('out', -200, today), row('wait', -50, today, 'pending'),
      row('void', -70, today, 'failed'), row('blank', null, today), row('undated', 40, null)];
    const flow = cashFlow(rows, '7d', {}, today);
    expect([flow.income, flow.expenses, flow.unknown, flow.undated]).toEqual([500, 200, 1, 1]);
    expect(flow.buckets).toHaveLength(7);
    expect(flow.buckets[0]).toMatchObject({ start: '2026-12-11', income: 500 });
    expect(cashFlow(rows, 'year', {}, today).buckets.map(({ label }) => label).slice(-1)).toEqual(['Dec']);
    expect(cashFlow(rows, '90d', {}, today).buckets.every(({ start, end }) => start <= end)).toBe(true);
  });

  it('flags a partial Stripe page that does not reach the start of the range', () => {
    const rows = [row('a', 100, '2026-12-01'), row('b', 100, today)];
    expect(cashFlow(rows, '90d', { partialPage: true }, today).coveredFrom).toBe('2026-12-01');
    expect(cashFlow(rows, '7d', { partialPage: true }, today).coveredFrom).toBeNull();
    expect(cashFlow(rows, '90d', {}, today).coveredFrom).toBeNull();
  });
});
