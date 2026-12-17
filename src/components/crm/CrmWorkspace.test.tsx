// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrmWorkspace } from './CrmWorkspace';
import { crmRoute, pipelineValue, upcomingDates, type CrmContract, type CrmOpportunity } from './crmModel';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  writes: [] as { table: string; op: string; values?: unknown; filters: [string, unknown][] }[],
  failTable: '' as string,
}));
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentUser: { id: 'me' }, users: [{ id: 'me', name: 'Colin' }] }) }));
vi.mock('../../lib/useAppAccess', () => ({ useAppAccess: (app: string) => ({ canView: app === 'customers', canEdit: true, canManage: true }) }));
vi.mock('../../hooks/useLiveRefresh', () => ({ useLiveRefresh: () => {} }));
vi.mock('../support/SupportPage', () => ({ SupportPage: () => null }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    const write = { table, op: 'select', values: undefined as unknown, filters: [] as [string, unknown][] };
    const q: Record<string, unknown> = {};
    const chain = () => q;
    Object.assign(q, {
      select: chain, order: chain, limit: chain, in: chain, not: chain,
      eq: (column: string, value: unknown) => { write.filters.push([column, value]); return q; },
      insert: (values: unknown) => { write.op = 'insert'; write.values = values; db.writes.push(write); return q; },
      update: (values: unknown) => { write.op = 'update'; write.values = values; db.writes.push(write); return q; },
      delete: () => { write.op = 'delete'; db.writes.push(write); return q; },
      single: () => Promise.resolve({ data: { id: 'new-opportunity' }, error: null }),
      then: (resolve: (value: unknown) => void) => resolve(db.failTable === table
        ? { data: null, error: { code: '42P01', message: `relation "public.${table}" does not exist` } }
        : { data: write.op === 'select' ? db.tables[table] ?? [] : null, error: null }),
    });
    return q;
  } },
}));

const opportunity = (values: Partial<CrmOpportunity>): CrmOpportunity => ({
  id: 'o1', pipeline: 'customer', name: 'Ridge ranch pilot', stage: 'proposal', organization_id: 'org', contact_id: 'lead', grant_id: null,
  amount: null, currency: 'USD', in_kind: null, expected_close: null, next_step: null, next_step_due: null, source: null, details: {},
  lost_reason: null, notes: null, owner_id: 'me', stage_changed_at: '2026-12-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z', ...values,
});

describe('CRM workspace', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = async (path: string) => {
    history.replaceState({}, '', path);
    await act(async () => root.render(<CrmWorkspace routePath={location.pathname} />));
    await act(async () => { await Promise.resolve(); });
  };
  const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent?.trim() === text)!;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } },
    });
    db.writes = [];
    db.failTable = '';
    db.tables = {
      crm_organizations: [{ id: 'org', name: 'Ridge Ranch', category: 'prospect', created_at: '2026-10-01' }],
      crm_contacts: [{ id: 'lead', organization_id: 'org', name: 'Dana Ruiz', lifecycle: 'lead', pipeline: 'customer', created_at: '2026-12-01' }],
      crm_opportunities: [
        opportunity({ amount: 12000 }),
        opportunity({ id: 'o2', pipeline: 'grant', name: 'County fire grant', stage: 'submitted', amount: null }),
      ],
      crm_opportunity_contacts: [], crm_interactions: [], customer_contracts: [],
    };
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); history.replaceState({}, '', '/'); });

  it('shows known open value and counts unknown amounts instead of zero', async () => {
    await render('/crm');
    expect(container.textContent).toContain('$12,000');
    expect(container.textContent).toContain('1 without a USD amount');
    expect(container.textContent).toContain('Grant funders');
  });

  it('converts a lead into an opportunity, marks them active and makes them the primary contact', async () => {
    await render('/crm/contacts?contact=lead');
    await act(async () => button('Convert to opportunity').click());
    const form = document.querySelector<HTMLFormElement>('dialog form')!;
    await act(async () => { form.requestSubmit(); });
    await act(async () => { await Promise.resolve(); });
    const insert = db.writes.find((write) => write.table === 'crm_opportunities' && write.op === 'insert');
    expect(insert?.values).toMatchObject({ pipeline: 'customer', stage: 'lead', contact_id: 'lead', organization_id: 'org' });
    expect(db.writes.find((write) => write.table === 'crm_contacts' && write.op === 'update')?.values).toMatchObject({ lifecycle: 'active' });
    expect(db.writes.find((write) => write.table === 'crm_opportunity_contacts')?.values).toMatchObject({ opportunity_id: 'new-opportunity', contact_id: 'lead', role: 'Primary contact' });
    expect(location.pathname).toBe('/crm/opportunities/new-opportunity');
  });

  it('moves an opportunity along its own pipeline from the stepper', async () => {
    await render('/crm/opportunities/o2');
    expect([...container.querySelectorAll('.crm-stepper li')].map((item) => [item.textContent?.replace(/^\d/, ''), item.getAttribute('data-state')])).toEqual([
      ['Researching', 'done'], ['Preparing', 'done'], ['Submitted', 'current'], ['Awarded', 'todo'], ['Reporting', 'todo']]);
    await act(async () => button('4Awarded').click());
    expect(db.writes[db.writes.length - 1]).toMatchObject({ table: 'crm_opportunities', op: 'update', values: { stage: 'awarded' }, filters: [['id', 'o2']] });
  });

  it('shows Members a preview with working links instead of migration steps when the new tables are missing', async () => {
    db.failTable = 'crm_opportunities';
    await render('/crm');
    expect(container.querySelector('h1')?.textContent).toBe('CRM is in preview');
    expect(container.textContent).not.toMatch(/migration|\.sql/i);
    expect([...container.querySelectorAll('.crm-preview-links a')].map((link) => link.getAttribute('href'))).toContain('/customers/organizations');
  });

  it('sends old CRM contract links to Legal', async () => {
    await render('/crm/contracts?contract=c1');
    expect(location.pathname).toBe('/legal/contracts/c1');
    expect([...container.querySelectorAll('nav a')].map((link) => link.textContent)).not.toContain('Contracts');
  });
});

describe('CRM model', () => {
  it('lists dated work soonest first, skipping closed-lost records and ended contracts', () => {
    const rows = [
      opportunity({ id: 'a', next_step: 'Site walk', next_step_due: '2026-12-20' }),
      opportunity({ id: 'b', pipeline: 'grant', stage: 'awarded', details: { report_due: '2027-01-15' } }),
      opportunity({ id: 'c', stage: 'lost', next_step_due: '2026-12-01' }),
    ];
    const contracts = [
      { id: 'k', name: 'Ridge service', status: 'active', renewal_date: '2026-12-18', end_date: null },
      { id: 'x', name: 'Old', status: 'ended', renewal_date: '2026-12-02', end_date: null },
    ] as CrmContract[];
    expect(upcomingDates(rows, contracts).map((item) => [item.label, item.date])).toEqual([
      ['Contract renewal', '2026-12-18'], ['Site walk', '2026-12-20'], ['Next report due', '2027-01-15'],
    ]);
    expect(pipelineValue([opportunity({ amount: 5 }), opportunity({ amount: 7, currency: 'CAD' })])).toEqual({ total: 5, known: 1, unknown: 1 });
  });

  it('reads CRM routes', () => {
    expect(crmRoute('/crm')).toEqual({ section: 'overview' });
    expect(crmRoute('/crm/opportunities/abc')).toEqual({ section: 'opportunities', id: 'abc' });
    expect(crmRoute('/crm/nope').section).toBeNull();
  });
});
