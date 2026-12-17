// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attentionSummary, buildAttention } from './needsAttention';

const data = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  failures: [] as string[],
  overdueGrantCount: undefined as number | null | undefined,
  userName: 'Colin Loftus',
}));
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentUser: { id: 'me', name: data.userName }, users: [{ id: 'lars', name: 'Lars' }], calendarEvents: [],
    setActiveTab: vi.fn(), setIsAddEventOpen: vi.fn(),
  }),
}));
vi.mock('../../lib/useActiveTicketCount', () => ({ useActiveTicketCount: () => ({ count: 0, error: '' }) }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    let overdueFollowUpQuery = false;
    const query: Record<string, unknown> = {
      lt: (field: string) => { overdueFollowUpQuery = table === 'grants' && field === 'next_follow_up_at'; return query; },
      then: (resolve: (value: unknown) => void) => resolve({
        data: data.rows[table] || [],
        error: data.failures.includes(table) ? { message: 'unavailable' } : null,
        count: data.failures.includes(table) ? null : overdueFollowUpQuery && data.overdueGrantCount !== undefined ? data.overdueGrantCount : (data.rows[table] || []).length,
      }),
    };
    ['select', 'or', 'eq', 'not', 'in', 'gte', 'lte', 'order', 'limit', 'is'].forEach((name) => { query[name] = () => query; });
    return query;
  } },
}));
import { HomePage } from './HomePage';

describe('Home needs attention', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    data.rows = {}; data.failures = []; data.overdueGrantCount = undefined; data.userName = 'Colin Loftus';
    localStorage.clear();
    window.history.replaceState({}, '', '/home');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  it('puts Needs attention right after the greeting with compact links and no Home self-link', async () => {
    data.rows.grants = [{ id: 'g1', name: 'Prop 4 wildfire grant', owner_id: 'lars', next_action: 'Send the budget sheet', next_follow_up_at: '2020-01-01', decision_due_at: null, term_end: null, stage: 'applied' }];
    data.rows.program_tasks = [{ id: 't1', title: 'Mount camera arm', status: 'blocked', due_date: null, assignee_id: null, assigned_ids: [], notes: null, updated_at: '2026-12-01T10:00:00Z' }];
    await act(async () => root.render(<HomePage />));
    const section = host.querySelector('[aria-labelledby="needs-attention-title"]')!;
    const frame = host.querySelector('.flown-home-frame')!;
    expect([...frame.children].map((child) => child.tagName)).toEqual(['HEADER', 'SECTION', 'DIV']);
    expect(frame.children[1]).toBe(section);
    expect(host.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening), Colin$/);
    const links = [...host.querySelectorAll<HTMLAnchorElement>('[aria-label="Workspace shortcuts"] a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['Chat', '/chat'], ['Meetings', '/meetings'], ['Calendar', '/calendar'], ['Stations', '/wildfire/deployments']]);
    expect(host.querySelector('a[href="/home"], a[href^="#"]')).toBeNull();
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).not.toContain('Workspace online');
    await act(async () => links[3].click());
    expect(location.pathname).toBe('/wildfire/deployments');
    expect(host.querySelector('[aria-label="At a glance"]')?.textContent).toContain('1 overdue follow-up');
    expect(section.textContent).toContain('Prop 4 wildfire grant');
    expect(section.textContent).toContain('Follow-up was due Jan 1');
    expect(section.textContent).toContain('Handling: Lars');
    expect(section.textContent).toContain('Send the budget sheet');
    expect(section.querySelector('a[href="/company/grants/g1"]')?.textContent).toContain('Follow up');
    expect(section.querySelector('a[href="/programs/task/t1"]')?.textContent).toContain('Unblock');
    expect(section.textContent).toContain('Handling: Nobody yet');
    expect(section.querySelector('a[href="/company/grants/g1"]')).not.toBeNull();
  });

  it('links the banner and grant counts to the relevant destinations', async () => {
    data.rows.grants = [{ id: 'g1', name: 'Active grant', owner_id: 'lars', next_follow_up_at: null }];
    data.overdueGrantCount = 3;
    await act(async () => root.render(<HomePage />));
    const counts = host.querySelector('[aria-label="At a glance"]')!;
    const overdue = counts.querySelector<HTMLAnchorElement>('a[href="/company/grants?followUp=overdue"]')!;
    expect(overdue.textContent).toBe('3 overdue follow-ups');
    expect(counts.querySelector('a[href="/company/grants"]')?.textContent).toBe('1 grant');
    await act(async () => overdue.click());
    expect(location.search).toBe('?followUp=overdue');
  });

  it('drops the trailing comma when the user has no name', async () => {
    data.userName = '';
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening)$/);
  });

  it('keeps multiple attention records actionable and expands beyond the initial queue', async () => {
    data.rows.flown_records = Array.from({ length: 9 }, (_, index) => ({
      id: `r${index}`, title: `Review request ${index}`, created_at: '2026-01-01', created_by: 'lars', due_at: '2026-01-02',
    }));
    data.rows.grant_reports = [{ id: 'report', grant_id: 'g1', title: 'Quarterly report', due_date: '2026-01-02' }];
    await act(async () => root.render(<HomePage />));
    const list = host.querySelector('#home-attention-items')!;
    const showAll = host.querySelector<HTMLButtonElement>('[aria-controls="home-attention-items"]')!;
    expect(list.children).toHaveLength(8);
    expect(list.querySelectorAll('a[data-tone="overdue"]')).toHaveLength(8);
    await act(async () => showAll.click());
    expect(list.children).toHaveLength(10);
    expect(list.querySelector('a[href="/company/grants/g1?tab=funding"]')?.getAttribute('data-tone')).toBe('overdue');
    expect(showAll.getAttribute('aria-expanded')).toBe('true');
    expect(list.querySelector('a[href="/engineering/flown/requests?record=r8"]')?.textContent).toContain('Approve or decline it');
    await act(async () => showAll.click());
    expect(list.children).toHaveLength(8);
  });

  it('does not claim all clear or zero when a source fails', async () => {
    data.failures = ['program_tasks'];
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    expect(host.textContent).toContain('may be incomplete');
    expect(host.textContent).not.toContain('Workspace online');
    expect(host.textContent).not.toContain('All clear');
    const glance = host.querySelector('[aria-label="At a glance"]')?.textContent || '';
    expect(glance).not.toContain('Unknown');
    expect(glance).not.toMatch(/\b0 /);
  });

  it('points the empty Deadlines panel at the calendar', async () => {
    await act(async () => root.render(<HomePage />));
    const deadlines = [...host.querySelectorAll('article')].find((article) => article.querySelector('h2')?.textContent === 'Deadlines');
    expect(deadlines?.textContent).toContain('Open calendar');
    expect(deadlines?.textContent).not.toContain('Open tasks');
  });

  it('names the next deadline when nothing needs attention', async () => {
    data.rows.grant_reports = [{ id: 'report', grant_id: 'g1', title: 'Quarterly report', due_date: '2099-01-05', status: 'upcoming' }];
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('.flown-home-attention-clear')?.textContent).toContain('You’re all clear. Next deadline: Quarterly report, Jan 5.');
  });

  it('keeps zero-count stats out of the way', async () => {
    await act(async () => root.render(<HomePage />));
    expect(host.textContent).toContain('Nothing is overdue, blocked or waiting on anyone.');
    expect(host.textContent).toContain('You’re all clear. No upcoming deadlines.');
    expect(host.textContent).toContain('Open tasks');
    expect(host.querySelector('[aria-label="At a glance"]')).toBeNull();
  });
});

describe('attentionSummary', () => {
  it('counts items with correct plurals', () => {
    expect(attentionSummary(1, 0, 0)).toBe('1 overdue.');
    expect(attentionSummary(2, 1, 1)).toBe('2 overdue, 1 item needs action, 1 item is coming up in the next two weeks.');
    expect(attentionSummary(0, 0, 3)).toBe('3 items are coming up in the next two weeks.');
  });
});

describe('buildAttention', () => {
  it('ranks overdue and blocked before waiting and coming up, mine first within a tier', () => {
    const items = buildAttention({
      grants: [{ id: 'soon', name: 'Soon grant', owner_id: 'me', next_action: null, next_follow_up_at: null, decision_due_at: '2026-12-15', term_end: null, stage: 'applied' }],
      reports: [],
      tasks: [
        { id: 'a', title: 'Their overdue', status: 'in_progress', due_date: '2026-12-01', assignee_id: 'lars', updated_at: '2026-12-01' },
        { id: 'b', title: 'My overdue', status: 'in_progress', due_date: '2026-12-05', assignee_id: 'me', updated_at: '2026-12-01' },
      ],
      requests: [{ id: 'r', title: 'Buy filament', created_by: 'lars', created_at: '2026-12-10T10:00:00Z', due_at: null }],
      tickets: [],
    }, '2026-12-11', 'me', (id) => (id === 'me' ? 'You' : id === 'lars' ? 'Lars' : null));
    expect(items.map((item) => item.title)).toEqual(['My overdue', 'Their overdue', 'Buy filament', 'Soon grant']);
    expect(items[3]).toMatchObject({ happened: 'Decision expected Dec 15 · in 4 days', next: 'Set a next action', owner: 'You' });
    expect(items[2]).toMatchObject({ happened: 'Lars asked yesterday', next: 'Approve or decline it' });
  });

  it('keeps a blocked task actionable when late and does not mark a request due today overdue', () => {
    const items = buildAttention({
      grants: [], reports: [], tickets: [],
      tasks: [{ id: 'a', title: 'Missing part', status: 'blocked', due_date: '2026-12-10', assignee_id: 'me', notes: 'Ask the vendor for a new ETA', updated_at: '2026-12-09' }],
      requests: [{ id: 'r', title: 'Buy filament', created_by: 'lars', created_at: '2026-12-10', due_at: '2026-12-11' }],
    }, '2026-12-11', 'me', (id) => id);
    expect(items[0]).toMatchObject({ tone: 'overdue', happened: 'Was due Dec 10 · yesterday · Blocked', next: 'Ask the vendor for a new ETA', action: 'Unblock' });
    expect(items[1]).toMatchObject({ tone: 'waiting' });
  });
});
