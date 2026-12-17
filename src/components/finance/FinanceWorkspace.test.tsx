// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinanceWorkspace } from './FinanceWorkspace';

vi.mock('../../lib/useModuleVisibility', () => ({ useModuleVisibility: () => ({ isVisible: (key: string) => key === 'grants' }) }));
vi.mock('../../lib/useAppAccess', () => ({ useAllAppAccess: () => ({ finance: 2 }), useAppAccess: () => ({ canEdit: true }) }));
const counts = vi.hoisted(() => ({ grants: { data: [], count: 4 as number | null, error: null as unknown } }));
vi.mock('../../lib/supabase', () => {
  const chain = (table: string): unknown => new Proxy({}, {
    get: (_target, key) => key === 'then'
      ? (resolve: (value: unknown) => void) => resolve(table === 'grants' ? counts.grants : { data: [], count: 0, error: null })
      : () => chain(table),
  });
  return { supabase: { from: (table: string) => chain(table) } };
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

  it('leads with live records and shows unconnected banking as unknown rather than $0', async () => {
    await render('/finance');
    const live = container.querySelector('.finance-live-list')!;
    expect(live.querySelector('a[href="/company/grants"]')?.textContent).toContain('4 records');
    expect(container.querySelector('a[href$="/budget-expenses"]')).toBeNull();
    expect(container.textContent).toContain('Not connected');
    expect(container.querySelector('.finance-balance-unknown strong')?.textContent).toBe('—');
    expect(container.textContent).not.toContain('$0.00');
    expect(container.textContent).not.toMatch(/Demo · sample data|Send money|Create invoice/);
    expect(container.querySelector('nav a[href="/finance/accounts"]')).toBeNull();
    expect(container.querySelector('nav a[href="/finance/activity"]')).not.toBeNull();
  });

  it('shows an unavailable count instead of zero when a record count fails', async () => {
    counts.grants = { data: [], count: null, error: { message: 'offline' } };
    await render('/finance');
    expect(container.querySelector('.finance-live-list a[href="/company/grants"]')?.textContent).toContain('Count unavailable');
    counts.grants = { data: [], count: 4, error: null };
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
    expect(container.querySelector('nav a[href="/finance/demo"]')?.getAttribute('aria-current')).toBe('page');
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
    await render('/finance/invoices');
    expect(container.textContent).toContain('Sample site visit');
    await render('/finance/transactions');
    expect(container.textContent).not.toContain('Sample site visit');
  });

  it('filters transactions and provides a clear no-results state', async () => {
    await render('/finance/transactions');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(10);
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Search transactions"]')!;
    await input(field, 'telemetry');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    await input(field, 'does not exist');
    expect(container.textContent).toContain('No transactions match these filters.');
    expect([...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Export CSV'))?.disabled).toBe(true);
  });
});
