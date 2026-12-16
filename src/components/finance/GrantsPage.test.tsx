// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GrantsPage } from './GrantsPage';
import { nextGrantDate, daysFromNow, OVERDUE_GRANT_FOLLOW_UPS } from './grantShared';
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentUser: { id: 'me', systemRole: 'admin' }, users: [] }) }));
vi.mock('./GrantImport', () => ({ GrantImport: () => null }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => {
    const data = [
      { id: 'later', name: 'Later grant', funder_name: 'Foundation', grant_type: 'money', stage: 'prospect', next_follow_up_at: '2026-12-01', next_action: 'Prepare budget', amount_requested: 0 },
      { id: 'sooner', name: 'Sooner grant', funder_name: 'City fund', grant_type: 'money', stage: 'applied', decision_due_at: '2026-11-15', next_action: 'Check decision', amount_requested: 5000 },
      { id: 'closed', name: 'Old closed grant', stage: 'closed', next_follow_up_at: '2026-11-01' },
      { id: 'unknown', name: 'Award without an amount', grant_type: 'money', stage: 'awarded', next_follow_up_at: '2026-12-15', amount_requested: 9000, amount_awarded: null },
      { id: 'both', name: 'Cash and cameras', grant_type: 'both', stage: 'awarded', amount_awarded: 500, in_kind_awarded: 'Two cameras' },
    ];
    const query = { select: () => query, order: () => query, range: () => query, then: (resolve: (value: unknown) => void) => resolve({ data, error: null }) };
    return query;
  } },
}));
describe('simple grant tracker', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    window.history.replaceState({}, '', '/company/grants');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
  it('opens on every grant, then separates Discover and Applying while preserving known zero amounts', async () => {
    await act(async () => root.render(<GrantsPage />));
    expect(host.querySelectorAll('li a')).toHaveLength(5);
    const tab = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('nav button')].find((button) => button.textContent?.toLowerCase().startsWith(name))!;
    await act(async () => tab('discover').click());
    expect([...host.querySelectorAll('li a')].map((link) => link.textContent)).toEqual(['Later grantFoundation']);
    expect(host.textContent).toContain('Prepare budget');
    expect(host.textContent).toContain('$0');
    expect(host.textContent).not.toContain('Old closed grant');
    expect(host.textContent).not.toContain('Upcoming deadlines & follow-ups');
    await act(async () => tab('applying').click());
    expect([...host.querySelectorAll('li a')].map((link) => link.textContent)).toEqual(['Sooner grantCity fund']);
  });
  it('does not substitute the ask or zero for an unknown award', async () => {
    window.history.replaceState({}, '', '/company/grants?view=awarded');
    await act(async () => root.render(<GrantsPage />));
    expect(host.textContent).toContain('Award without an amount');
    expect(host.textContent).toContain('2 amounts not recorded');
    expect(host.textContent).not.toContain('Unknown');
    expect(host.textContent).not.toContain('$9,000');
    expect(host.querySelector('li a[href="/company/grants/unknown"]')?.closest('li')?.textContent).not.toContain('$0');
  });
  it('keeps new-grant essentials visible and less-used metadata collapsed', async () => {
    await act(async () => root.render(<GrantsPage />));
    await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'New grant')!.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Next action');
    expect(dialog.textContent).toContain('Next date');
    expect(dialog.querySelector('input[type="date"]')?.closest('details')).toBeNull();
    expect(dialog.querySelector('input[type="email"]')?.closest('details')?.open).toBe(false);
  });
  it('filters out overdue decisions, closed grants and follow-ups due today from the overdue queue', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 15, 8, 0));
    try {
      window.history.replaceState({}, '', OVERDUE_GRANT_FOLLOW_UPS);
      await act(async () => root.render(<GrantsPage />));
      const hrefs = () => [...host.querySelectorAll('li a')].map((link) => link.getAttribute('href'));
      expect(hrefs()).toEqual(['/company/grants/later']);
      expect(host.querySelector('[aria-label="Grant views"] button[aria-current="page"]')?.textContent).toBe('all 1');
      expect(host.textContent).toContain('14 days overdue');
      const clear = host.querySelector<HTMLButtonElement>('[aria-label="Clear overdue follow-ups filter"]')!;
      await act(async () => clear.click());
      expect(hrefs()).toHaveLength(5);
      expect(location.search).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
  it('uses the earliest relevant date and does not show obsolete decision dates', () => {
    expect(nextGrantDate({ stage: 'applied', next_follow_up_at: '2026-12-01', decision_due_at: '2026-11-15', term_end: null })).toBe('2026-11-15');
    expect(nextGrantDate({ stage: 'awarded', next_follow_up_at: null, decision_due_at: '2026-11-15', term_end: null })).toBeNull();
    expect(nextGrantDate({ stage: 'closed', next_follow_up_at: '2026-11-15', decision_due_at: null, term_end: '2026-12-01' })).toBeNull();
  });
  it('separates cash and goods for a combined award', async () => {
    window.history.replaceState({}, '', '/company/grants?view=awarded');
    await act(async () => root.render(<GrantsPage />));
    const row = host.querySelector('li a[href="/company/grants/both"]')!.closest('li')!;
    expect([...row.querySelectorAll('p')].map((item) => item.textContent)).toContain('Cash amount $500');
    expect([...row.querySelectorAll('p')].map((item) => item.textContent)).toContain('In-kind Two cameras');
  });
  it('flags yesterday as overdue even before noon and never flags today', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 8, 0));
    expect(daysFromNow('2026-12-10')).toBe(-1);
    expect(daysFromNow('2026-12-11')).toBe(0);
    expect(daysFromNow(null)).toBeNull();
    vi.useRealTimers();
  });
});
