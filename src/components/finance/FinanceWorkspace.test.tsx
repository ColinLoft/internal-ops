// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinanceWorkspace } from './FinanceWorkspace';

vi.mock('../../lib/useModuleVisibility', () => ({ useModuleVisibility: () => ({ isVisible: (key: string) => key === 'grants' }) }));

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

  it('shows a labeled preview with live grant links and excludes pending activity from cash flow', async () => {
    await render('/finance');
    expect(container.textContent).toContain('Stripe isn’t connected');
    expect(container.querySelector('a[href="/company/grants"]')).not.toBeNull();
    expect(container.querySelector('a[href$="/budget-expenses"]')).toBeNull();
    expect(container.textContent).not.toMatch(/hack club/i);
    expect(container.textContent).toContain('$631.50');
    await click('Nov');
    expect(container.textContent).toContain('$289.00');
    expect(container.textContent).not.toContain('$631.50');
  });

  it('keeps a reviewed invoice draft local without adding a transaction or changing balances', async () => {
    await render('/finance');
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
