// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardPage } from './LegalOverview';
import { DocumentsPage } from './LegalDocuments';
import { SignaturesPage } from './LegalSignatures';
import { LegalContext, type LegalApi } from './legalStore';
import { EMPTY_DATA, EMPTY_LOOKUPS, todayIso, type LegalData } from './legalModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; window.history.replaceState(null, '', '/'); });

const fakeApi = (data: Partial<LegalData> = {}): LegalApi => ({
  data: { ...EMPTY_DATA, ...data }, lookups: EMPTY_LOOKUPS, users: [], me: { id: 'u1' } as LegalApi['me'], loading: false, error: '',
  reload: vi.fn(async () => {}), userName: (id) => (id ? 'Colin' : ''), notify: vi.fn(), openForm: vi.fn(), confirm: vi.fn(async () => true),
  save: vi.fn(async () => ({ error: null })), patch: vi.fn(async () => null), insert: vi.fn(async () => ({ error: null })), remove: vi.fn(async () => true),
  rpc: vi.fn(async () => ({ error: null })), upload: vi.fn(async () => ({ error: null })), addVersion: vi.fn(async () => null),
  openVersion: vi.fn(async () => null), link: vi.fn(async () => null), unlink: vi.fn(async () => {}),
});

function render(node: React.ReactNode, api: LegalApi) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<LegalContext.Provider value={api}>{node}</LegalContext.Provider>));
  return host;
}
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll('button')].find((el) => el.textContent?.trim() === label) as HTMLButtonElement;
const choose = (select: HTMLSelectElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
});

describe('Legal overview', () => {
  it('shows calm empty states and no invented compliance status when nothing is recorded', () => {
    const el = render(<DashboardPage />, fakeApi({ entities: [{ id: 'e1', name: 'Flown', status: 'active', legal_name: 'Flown', entity_type: 'nonprofit', state: 'MA', formation_date: '2025-01-01', ein: '00-0000000' }] }));
    expect(el.querySelector('h1')?.textContent).toBe('Legal & Governance');
    const metrics = [...el.querySelectorAll('.lgo-metric')].map((node) => node.textContent);
    expect(metrics).toHaveLength(4);
    expect(metrics[3]).toContain('—');
    expect(metrics[3]).toContain('No requirements recorded');
    expect(el.textContent).toContain('Nothing needs attention');
    expect(el.textContent).not.toContain('compliant');
    expect([...el.querySelectorAll('.lgo-status-row')].pop()?.textContent).toContain('None recordedNot recorded');
  });

  it('counts pending signatures and lists recent documents from real records', () => {
    const el = render(<DashboardPage />, fakeApi({
      contracts: [{ id: 'c1', name: 'Pilot site agreement', status: 'pending_signature' }],
      parties: [{ id: 'p1', contract_id: 'c1', name: 'County', signature_status: 'pending' }],
      documents: [{ id: 'd1', title: 'Bylaws', category: 'governance', status: 'final', updated_at: '2026-12-01T00:00:00Z' }, { id: 'd2', title: 'Old lease', status: 'archived' }],
    }));
    expect(el.querySelectorAll('.lgo-metric')[1].querySelector('strong')?.textContent).toBe('1');
    const docs = [...el.querySelectorAll('.lgo-doc')];
    expect(docs.map((node) => node.querySelector('strong')?.textContent)).toEqual(['Bylaws']);
    expect(docs[0].getAttribute('href')).toBe('/legal/documents?preview=d1');
  });
});

describe('Legal document library', () => {
  const documents = [
    { id: 'd1', title: 'Bylaws', category: 'governance', status: 'final', current_version: 2 },
    { id: 'd2', title: 'Old lease', category: 'contracts', status: 'archived' },
  ];

  it('keeps archived documents in the archive view only', () => {
    let el = render(<DocumentsPage />, fakeApi({ documents }));
    expect(el.textContent).toContain('Bylaws');
    expect(el.textContent).not.toContain('Old lease');
    expect(el.textContent).toContain('1 in the archive');
    act(() => root!.unmount());
    window.history.replaceState(null, '', '/legal/documents?view=archive');
    el = render(<DocumentsPage />, fakeApi({ documents }));
    expect(el.textContent).toContain('Old lease');
    expect(el.textContent).not.toContain('Bylaws');
  });

  it('opens the preview panel from the URL and archives through the existing patch', async () => {
    window.history.replaceState(null, '', '/legal/documents?preview=d1');
    const api = fakeApi({ documents });
    const el = render(<DocumentsPage />, api);
    const panel = el.querySelector('.lgd-panel')!;
    expect(panel.querySelector('h2')?.textContent).toBe('Bylaws');
    await act(async () => { button(panel, 'Archive').click(); });
    expect(api.patch).toHaveBeenCalledWith('legal_documents', 'd1', { status: 'archived' }, 'Bylaws archived.');
  });
});

describe('Legal signatures', () => {
  it('records a signature on an existing party with its method and date', async () => {
    const api = fakeApi({
      contracts: [{ id: 'c1', name: 'Pilot site agreement', status: 'pending_signature' }],
      parties: [{ id: 'p1', contract_id: 'c1', name: 'County', signature_status: 'pending' }, { id: 'p2', contract_id: 'c1', name: 'Northfield Trust', signature_status: 'signed' }],
    });
    const el = render(<SignaturesPage />, api);
    expect(el.textContent).toContain('County');
    expect(el.textContent).not.toContain('Northfield Trust');
    act(() => button(el, 'Record signature').click());
    const dialog = document.body.querySelector('[role="dialog"]') ?? document.body;
    const selects = [...dialog.querySelectorAll('select')];
    choose(selects[0], 'c1');
    choose([...dialog.querySelectorAll('select')][1], 'p1');
    await act(async () => { (dialog.querySelector('form') as HTMLFormElement).requestSubmit(); });
    expect(api.patch).toHaveBeenCalledWith('legal_contract_parties', 'p1', expect.objectContaining({ signature_status: 'signed', signed_at: expect.stringContaining(todayIso()) }), 'Signature recorded.');
  });
});
