import { describe, expect, it, vi } from 'vitest';
import { summarizeFinance, type Sources } from './financeLive';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));

const sources: Sources = {
  grants: [
    { id: 'a', name: 'Station grant', stage: 'awarded', grant_type: 'both', amount_requested: 1200, amount_awarded: 1000, award_date: '2026-04-01', decision_due_at: null },
    { id: 'p', name: 'Pending grant', stage: 'under_review', grant_type: 'money', amount_requested: 2500, amount_awarded: null, award_date: null, decision_due_at: '2026-04-18' },
    { id: 'i', name: 'In-kind award', stage: 'awarded', grant_type: 'product', amount_requested: 50, amount_awarded: 50, award_date: '2026-04-01', decision_due_at: null },
  ],
  payments: [
    { id: 'received', grant_id: 'a', amount: 300, received_date: '2026-04-17', status: 'received' },
    { id: 'prior', grant_id: 'a', amount: 100, received_date: '2026-03-31', status: 'received' },
    { id: 'expected', grant_id: 'a', amount: 600, received_date: null, status: 'expected' },
    { id: 'future', grant_id: 'a', amount: 200, received_date: '2026-04-18', status: 'received' },
  ],
  reports: [
    { id: 'report', grant_id: 'a', title: 'Progress report', due_date: '2026-04-17' },
    { id: 'past', grant_id: 'a', title: 'Past report', due_date: '2026-04-16' },
  ],
  gifts: [
    { id: 'cash', record_type: 'gift', title: 'Cash gift', status: 'received', fields: { type: 'cash', value: 25, received_at: '2026-04-17' } },
    { id: 'inkind', record_type: 'gift', title: 'Materials', status: 'acknowledged', fields: { type: 'in-kind', value: 80, received_at: '2026-04-17' } },
  ],
  expenses: [
    { id: 'paid', record_type: 'expense', title: 'Paid parts', status: 'paid', fields: { amount: 10, expense_date: '2026-04-16' } },
    { id: 'unpaid', record_type: 'expense', title: 'Pending parts', status: 'approved', fields: { amount: 60, expense_date: '2026-04-16' } },
  ],
};

describe('Finance period totals', () => {
  it('separates awards, received cash, pending funding, and paid expenses across period boundaries', () => {
    const result = summarizeFinance(sources, 'quarter', '2026-04-17');
    expect(result.awards.amount).toBe(1000);
    expect(result.grantReceipts.amount).toBe(300);
    expect(result.receipts.amount).toBe(325);
    expect(result.pending.total).toBe(2500);
    expect(result.expenses.amount).toBe(10);
    expect(result.activity.map(({ id }) => id)).toEqual(['cash', 'received', 'paid', 'unpaid']);
    expect(result.upcoming.map(({ id }) => id)).toEqual(['report', 'p']);
    expect(result.donations.map(({ id }) => id)).toContain('inkind');
  });

  it('does not turn a missing date or amount into zero; preserves a recorded zero', () => {
    const expense = { id: 'legacy', record_type: 'expense', title: 'Legacy paid expense', status: 'paid', fields: { amount: 0 } };
    const input = { ...sources, expenses: [expense] };
    expect(summarizeFinance(input, 'month', '2026-04-17').expenses).toMatchObject({ amount: null, missing: 1 });
    expect(summarizeFinance(input, 'all', '2026-04-17').expenses).toMatchObject({ amount: 0, missing: 0 });
    expect(summarizeFinance({ ...input, expenses: [{ ...expense, fields: {} }] }, 'all', '2026-04-17').expenses.amount).toBeNull();
  });
});
