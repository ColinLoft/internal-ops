// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinanceWorkspace } from './FinanceWorkspace';

vi.mock('../../lib/useModuleVisibility', () => ({ useModuleVisibility: () => ({ isVisible: (key: string) => key === 'grants' }) }));
vi.mock('../../lib/useAppAccess', () => ({ useAllAppAccess: () => ({ finance: 2 }), useAppAccess: () => ({ canEdit: true }) }));
const counts = vi.hoisted(() => ({ grants: { data: [], count: 4 as number | null, error: null as unknown }, reimbursements: [] as unknown[] }));
const stripe = vi.hoisted(() => ({ status: { configured: false } as unknown, transactions: [] as unknown[], cards: [] as unknown[], cardTransactions: [] as unknown[] }));
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentUser: { id: 'u1', systemRole: 'member' } }) }));
vi.mock('../../lib/supabase', () => {
  const chain = (table: string): unknown => new Proxy({}, {
    get: (_target, key) => key === 'then'
      ? (resolve: (value: unknown) => void) => resolve(table === 'grants' ? counts.grants
        : table === 'finance_reimbursements' ? { data: counts.reimbursements, error: null } : { data: [], count: 0, error: null })
      : () => chain(table),
  });
  return { supabase: {
    from: (table: string) => chain(table),
    functions: { invoke: async (_name: string, { body }: { body: { action: string } }) =>
      ({ data: body.action === 'status' ? stripe.status
        : body.action === 'cards' ? { cards: stripe.cards, transactions: stripe.cardTransactions }
          : { transactions: stripe.transactions, invoices: [], payments: [], cards: [] }, error: null }) },
  } };
});

describe('Finance demo workspace', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  const render = async (routePath: string) => act(async () => root.render(<FinanceWorkspace routePath={routePath} />));
  const click = async (label: string) => act(async () => {
    [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === label)!.click();
  });
  const input = async (element: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });

  const connected = { configured: true, checkedAt: '2026-12-17T15:00:00Z', treasuryError: null,
    account: { id: 'acct_1', name: 'Flown', email: null, chargesEnabled: true, payoutsEnabled: true }, payments: { available: 0, pending: 0 },
    financialAccounts: [{ id: 'fa_1', nickname: null, status: 'open', cash: 1234500, inboundPending: 0, outboundPending: 0, networks: ['ach'],
      aba: { bankName: 'Evolve Bank & Trust', holder: 'Flown', routingNumber: '084106768', accountNumber: '9876543210', last4: '3210' } }] };

  it('shows a disconnected account honestly, with no fabricated balance or card', async () => {
    await render('/finance');
    expect(container.querySelector('h1')?.textContent).toBe('Finance');
    const account = container.querySelector('.fo-account')!;
    expect(account.textContent).toContain('Connect your bank account');
    expect(account.textContent).not.toMatch(/\$\d/);
    expect(account.querySelector('a[href="/finance/account"]')?.textContent).toBe('Connect account');
    const createCard = [...container.querySelectorAll<HTMLButtonElement>('.fo-cards button')].find((button) => button.textContent === 'Create card');
    expect(container.querySelector('.fo-cards')?.textContent).toContain('No cards issued yet');
    expect(createCard?.disabled).toBe(true);
    expect(container.querySelector('.fo-card-number')).toBeNull();
    expect(container.textContent).toContain('No financial activity yet');
    expect(container.textContent).toContain('From records kept in Flown');
    expect(container.querySelector('.fo-actions a[href="/finance/invoices?new=invoice"]')?.textContent).toBe('Create invoice');
    expect(container.querySelector('.fo-actions a[href="/finance/cards"]')?.textContent).toBe('Manage cards');
    expect(container.querySelector('.fo-actions a[href="/finance/activity"]')?.textContent).toBe('View transactions');
    expect(container.querySelector('a[href$="/budget-expenses?new=expense"]')).toBeNull();
    expect(container.querySelector('.fo-funding a[href="/company/grants"]')?.textContent).toContain('Received from grants');
    expect(container.querySelector('.finance-live-list')).toBeNull();
    expect(container.textContent).not.toMatch(/Demo · sample data|Send money|Live records|Funding overview/);
    expect(container.querySelector('nav a[href="/finance/accounts"]')).toBeNull();
    expect(container.querySelector('nav a[href="/finance/activity"]')).not.toBeNull();
    expect(container.querySelector('nav a[href="/finance/reimbursements"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/fiscal sponsor/i);
  });

  it('shows the Treasury balance, masked cards and classified Stripe transactions once connected', async () => {
    const now = Math.floor(Date.now() / 1000);
    stripe.status = connected;
    stripe.transactions = [
      { id: 'trxn_in', amount: 500000, description: 'Foundation deposit', flowType: 'received_credit', status: 'posted', created: now },
      { id: 'trxn_out', amount: -120000, description: 'Lumber yard', flowType: 'outbound_payment', status: 'open', created: now - 60 },
      { id: 'trxn_back', amount: 2500, description: '', flowType: 'debit_reversal', status: 'posted', created: now - 120 },
    ];
    stripe.cards = [{ id: 'ic_1', last4: '4821', brand: 'visa', type: 'virtual', status: 'active', cardholder: 'Colin Loftus', expMonth: 3, expYear: 2029,
      limits: [{ amount: 50000, interval: 'monthly' }] }];
    stripe.cardTransactions = [{ id: 'ipi_1', card: 'ic_1', amount: -1999, merchant: 'Prusa Research', category: 'hardware', created: now, type: 'capture' }];
    await render('/finance');
    expect(container.querySelector('.fo-balance')?.textContent).toBe('$12,345.00');
    expect(container.textContent).toContain('•••• 3210');
    expect(container.textContent).not.toContain('9876543210');
    expect(container.textContent).toContain('From Stripe Treasury');
    const summary = [...container.querySelectorAll('.fo-summary dd')].map((cell) => cell.textContent);
    expect(summary).toEqual(['$5,025.00', '$0.00', '+$5,025.00']);
    const rows = [...container.querySelectorAll('.fo-txn')].map((row) => row.textContent);
    expect(rows.find((row) => row?.includes('Lumber yard'))).toMatch(/−\$1,200\.00Pending/);
    expect(rows.find((row) => row?.includes('Debit reversed'))).toMatch(/Refund/);
    const card = container.querySelector<HTMLButtonElement>('button.fo-bank-card')!;
    expect(card.querySelector('.fo-card-number')?.textContent).toBe('•••• •••• •••• 4821');
    expect(card.textContent).toContain('Colin Loftus');
    expect(card.textContent).toContain('03/29');
    await act(async () => card.click());
    expect(card.getAttribute('aria-pressed')).toBe('true');
    const dialog = container.querySelector('dialog')!;
    expect(dialog.textContent).toContain('Card ending 4821');
    expect(dialog.textContent).toContain('$500.00 a month');
    expect(dialog.textContent).toContain('Prusa Research');
    stripe.status = { configured: false };
    stripe.transactions = [];
    stripe.cards = [];
    stripe.cardTransactions = [];
  });

  it('shows funding as unknown rather than zero when grant records fail to load', async () => {
    counts.grants = { data: [], count: null, error: { message: 'offline' } };
    await render('/finance');
    const grants = container.querySelector('.fo-funding a[href="/company/grants"]')!;
    expect(grants.querySelector('strong')?.textContent).toBe('—');
    expect(grants.textContent).toContain('Records unavailable');
    counts.grants = { data: [], count: 4, error: null };
  });

  it('opens the new invoice form from the overview quick action', async () => {
    window.history.pushState(null, '', '/finance/invoices?new=invoice');
    await render('/finance/invoices');
    expect(container.querySelector('dialog')?.textContent).toContain('New invoice');
    expect(window.location.search).toBe('');
    window.history.pushState(null, '', '/');
  });

  it('keeps the live transactions page separate from the sample ledger', async () => {
    await render('/finance/activity');
    expect(container.querySelector('nav a[href="/finance/activity"]')?.getAttribute('aria-current')).toBe('page');
    expect(container.textContent).toContain('No recorded transactions in this period');
    expect(container.textContent).not.toMatch(/Telemetry hosting|Export CSV|Demo · sample data/);
  });

  it('keeps sample banking and money actions in the labeled demo view', async () => {
    await render('/finance/demo');
    expect(container.textContent).toContain('Demo · sample data');
    expect(container.textContent).toContain('Stripe and bank feeds aren’t connected');
    expect(container.querySelector('h1')?.textContent).toBe('Banking preview');
    expect(container.textContent).not.toMatch(/hack club/i);
    expect(container.textContent).toContain('$631.50');
    await click('Nov');
    expect(container.textContent).toContain('$289.00');
    expect(container.textContent).not.toContain('$631.50');
  });

  it('keeps a reviewed invoice draft local without adding a transaction or changing balances', async () => {
    await render('/finance/demo');
    const originalBalance = container.querySelector('.finance-balance')!.textContent;
    await click('Create invoice');
    const fields = container.querySelectorAll<HTMLInputElement>('dialog input');
    await input(fields[0], 'Sample site visit');
    await input(fields[1], '125.50');
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(container.querySelector('dialog')?.textContent).toContain('Review demo draft');
    expect(container.querySelector('dialog')?.textContent).toContain('$125.50');
    await click('Save demo draft');
    expect(container.querySelector('.finance-balance')!.textContent).toBe(originalBalance);
    await render('/finance/demo/invoices');
    expect(container.textContent).toContain('Sample site visit');
    await render('/finance/demo/transactions');
    expect(container.textContent).not.toContain('Sample site visit');
  });

  it('filters transactions and provides a clear no-results state', async () => {
    await render('/finance/demo/transactions');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(10);
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Search transactions"]')!;
    await input(field, 'telemetry');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    await input(field, 'does not exist');
    expect(container.textContent).toContain('No transactions match these filters.');
    expect([...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Export CSV'))?.disabled).toBe(true);
  });

  it('lets a member without Finance access request and cancel only their own reimbursements', async () => {
    counts.reimbursements = [{ id: 'r1', requester_id: 'u1', title: 'Filament', amount_cents: 4250, expense_date: '2026-12-01', category: 'tooling',
      description: '', receipt_path: 'u1/receipts/r.pdf', status: 'submitted', reviewed_by: null, reviewed_at: null, review_note: '',
      paid_by: null, paid_at: null, payment_method: null, payout_last4: null, created_at: '2026-12-01T00:00:00Z' }];
    await render('/finance/reimbursements');
    expect([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['My requests1']);
    expect(container.textContent).toContain('$42.50');
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual(expect.arrayContaining(['Cancel', ' Request reimbursement']));
    expect(container.textContent).not.toMatch(/Approve|Pay with Stripe/);
    counts.reimbursements = [];
  });
});
