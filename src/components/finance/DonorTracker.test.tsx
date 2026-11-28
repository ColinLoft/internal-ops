// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  donations: [] as Record<string, unknown>[],
  companies: [{ id: 'company-1', name: 'Acorn Foundation' }] as Record<string, unknown>[],
  writes: [] as { action: string; payload: Record<string, unknown>; id?: string }[],
  financeLevel: 2,
  customersLevel: 1,
  failLoad: false,
  failCompanyLoad: false,
  failWrite: false,
  refresh: null as null | (() => Promise<void>),
}));
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentUser: { id: 'staff-1' } }) }));
vi.mock('../../lib/useAppAccess', () => ({
  useAppAccess: (app: string) => {
    const level = app === 'finance' ? mock.financeLevel : mock.customersLevel;
    return { loaded: true, canView: level >= 1, canEdit: level >= 2, error: '', retry: vi.fn() };
  },
}));
vi.mock('../../hooks/useLiveRefresh', () => ({
  useLiveRefresh: (load: () => Promise<void>) => { mock.refresh = load; React.useEffect(() => { void load(); }, [load]); },
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      let action = 'select';
      let payload: Record<string, unknown> = {};
      let id = '';
      const result = () => {
        if (table === 'donations' && mock.failLoad && action === 'select') return { data: null, error: { message: 'Load failed' } };
        if (table === 'crm_organizations' && mock.failCompanyLoad) return { data: null, error: { message: 'Companies unavailable' } };
        if (action !== 'select' && mock.failWrite) return { data: null, error: { message: 'Write failed' } };
        if (action === 'insert') {
          mock.writes.push({ action, payload });
          mock.donations.push({ id: `donation-${mock.donations.length + 1}`, ...payload });
        }
        if (action === 'update') {
          mock.writes.push({ action, payload, id });
          const donation = mock.donations.find((row) => row.id === id);
          if (donation) Object.assign(donation, payload);
        }
        return { data: table === 'donations' ? [...mock.donations] : [...mock.companies], error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        range: () => q,
        insert: (values: Record<string, unknown>) => { action = 'insert'; payload = values; return q; },
        update: (values: Record<string, unknown>) => { action = 'update'; payload = values; return q; },
        eq: (_field: string, value: string) => { id = value; return q; },
        single: async () => result(),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject),
      };
      return q;
    },
  },
}));

import { DonorTracker } from './DonorTracker';
import { getSectionTabs } from '../navigation/sectionTabs';

let container: HTMLDivElement;
let root: Root;
const setValue = async (selector: string, value: string) => {
  const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)!;
  expect(element).not.toBeNull();
  await act(async () => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};
const click = async (label: string) => {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
};
const submit = async () => {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('donor tracker', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.donations = [];
    mock.writes = [];
    mock.financeLevel = 2;
    mock.customersLevel = 1;
    mock.failLoad = false;
    mock.failCompanyLoad = false;
    mock.failWrite = false;
    mock.refresh = null;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('records an in-kind gift, links a company, and tracks both follow-up flags', async () => {
    await act(async () => root.render(<DonorTracker />));
    await click('Log a donation');
    await setValue('[name="donor_name"]', 'Acorn');
    await setValue('[name="gift_type"]', 'in_kind');
    await setValue('[name="description"]', 'Sensors');
    await setValue('[name="organization_id"]', 'company-1');
    await submit();
    expect(mock.writes[0]).toMatchObject({ action: 'insert', payload: {
      donor_name: 'Acorn', gift_type: 'in_kind', description: 'Sensors',
      amount: null, organization_id: 'company-1', created_by: 'staff-1',
    } });
    expect(container.textContent).toContain('Acorn Foundation');

    await setValue('[aria-label="Filter donations"]', 'unthanked');
    const acknowledgment = container.querySelector<HTMLInputElement>('[aria-label="Website acknowledgment for Acorn"]')!;
    await act(async () => { acknowledgment.click(); await Promise.resolve(); });
    expect(mock.writes[1]).toMatchObject({ action: 'update', id: 'donation-1', payload: { website_acknowledged: true } });
    const thankYou = container.querySelector<HTMLInputElement>('[aria-label="Thank-you sent for Acorn"]')!;
    await act(async () => { thankYou.click(); await Promise.resolve(); });
    expect(mock.writes[2]).toMatchObject({ action: 'update', id: 'donation-1', payload: { thank_you_sent: true } });
    expect(container.textContent).toContain('No matching donations');
  });

  it('validates cash amount and saves a cash gift without a company', async () => {
    await act(async () => root.render(<DonorTracker />));
    await click('Log a donation');
    await setValue('[name="donor_name"]', 'Robin');
    await setValue('[name="description"]', 'General donation');
    await setValue('[name="amount"]', '0');
    await submit();
    expect(mock.writes).toHaveLength(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('greater than zero');
    await setValue('[name="amount"]', '25.50');
    await submit();
    expect(mock.writes[0]).toMatchObject({ payload: { amount: '25.50', organization_id: null, gift_type: 'cash' } });
  });

  it('keeps viewers read-only and reports a load failure instead of an empty list', async () => {
    mock.financeLevel = 1;
    mock.failLoad = true;
    await act(async () => root.render(<DonorTracker />));
    expect(container.textContent).not.toContain('Log a donation');
    expect(container.textContent).not.toContain('No donations logged');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Donations could not be loaded');
    expect(getSectionTabs('company', '')?.find((item) => item.path === '/company/donors')?.access).toBe('finance');
  });

  it('retains a failed save message after a live refresh', async () => {
    mock.failWrite = true;
    await act(async () => root.render(<DonorTracker />));
    await click('Log a donation');
    await setValue('[name="donor_name"]', 'Robin');
    await setValue('[name="gift_type"]', 'in_kind');
    await setValue('[name="description"]', 'Tools');
    await submit();
    expect(container.textContent).toContain('Donation could not be saved');
    await act(async () => { await mock.refresh!(); });
    expect(container.textContent).toContain('Donation could not be saved');
    expect(container.querySelector('form')).not.toBeNull();
  });

  it('reports company loading failures and retries without losing the form', async () => {
    mock.failCompanyLoad = true;
    await act(async () => root.render(<DonorTracker />));
    await click('Log a donation');
    await setValue('[name="donor_name"]', 'Robin');
    expect(container.textContent).toContain('Companies could not be loaded');
    mock.failCompanyLoad = false;
    await click('Retry companies');
    expect(container.textContent).not.toContain('Companies could not be loaded');
    expect(container.querySelector<HTMLInputElement>('[name="donor_name"]')?.value).toBe('Robin');
    expect(container.querySelector('[name="organization_id"]')?.textContent).toContain('Acorn Foundation');
  });
});
