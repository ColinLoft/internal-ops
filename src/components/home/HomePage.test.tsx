// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attentionSummary, buildAttention } from './needsAttention';

const data = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  failures: [] as string[],
  userName: 'Colin Loftus',
  events: [] as Record<string, unknown>[],
  limits: {} as Record<string, number>,
  setActiveTab: (_tab: string) => {},
}));
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentUser: { id: 'me', name: data.userName }, users: [{ id: 'lars', name: 'Lars' }], calendarEvents: data.events,
    setActiveTab: (tab: string) => data.setActiveTab(tab), setIsAddEventOpen: vi.fn(),
  }),
}));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    let limit = Infinity;
    const query: Record<string, unknown> = {
      then: (resolve: (value: unknown) => void) => resolve({
        data: (data.rows[table] || []).slice(0, limit),
        error: data.failures.includes(table) ? { message: 'unavailable' } : null,
        count: data.failures.includes(table) ? null : (data.rows[table] || []).length,
      }),
    };
    ['select', 'or', 'eq', 'not', 'in', 'gte', 'lt', 'lte', 'order', 'is'].forEach((name) => { query[name] = () => query; });
    query.limit = (count: number) => { limit = count; data.limits[table] = count; return query; };
    return query;
  } },
}));
import { HomePage } from './HomePage';

describe('Home needs attention', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    data.rows = {}; data.failures = []; data.userName = 'Colin Loftus'; data.events = []; data.limits = {}; data.setActiveTab = () => {};
    localStorage.clear();
    window.history.replaceState({}, '', '/home');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  it('leads with the greeting, date, summary and Needs attention, with compact shortcuts', async () => {
    data.rows.grants = [{ id: 'g1', name: 'Prop 4 wildfire grant', owner_id: 'lars', next_action: 'Send the budget sheet', next_follow_up_at: '2020-01-01', decision_due_at: null, term_end: null, stage: 'applied' }];
    data.rows.program_tasks = [{ id: 't1', title: 'Mount camera arm', status: 'blocked', due_date: null, assignee_id: null, assigned_ids: [], notes: null, updated_at: '2026-12-01T10:00:00Z' }];
    await act(async () => root.render(<HomePage />));
    const frame = host.querySelector('.flown-home-frame')!;
    expect([...frame.children].map((child) => child.className.split(' ')[0])).toEqual(['home-welcome', 'home-summary', 'home-grid']);
    expect(host.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening), Colin$/);
    expect(host.querySelector('.home-date')?.textContent).toBe(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }));
    const links = [...host.querySelectorAll<HTMLAnchorElement>('[aria-label="Workspace shortcuts"] a')];
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['Chat', '/chat'], ['Meetings', '/meetings'], ['Calendar', '/calendar'], ['Stations', '/wildfire/deployments']]);
    expect(host.querySelector('a[href="/home"], a[href^="#"]')).toBeNull();
    await act(async () => links[3].click());
    expect(location.pathname).toBe('/wildfire/deployments');
    const section = host.querySelector('[aria-labelledby="needs-attention-title"]')!;
    expect(host.querySelector('.home-col-main')?.firstElementChild).toBe(section);
    expect(section.textContent).toContain('Follow-up was due Jan 1');
    expect(section.textContent).toContain('Handling: Lars');
    expect(section.textContent).toContain('Send the budget sheet');
    const grantRow = section.querySelector('a.home-att-title[href="/company/grants/g1"]')?.closest('.home-att-row');
    expect(grantRow?.getAttribute('data-tone')).toBe('overdue');
    expect(grantRow?.querySelector('a.home-att-action')?.getAttribute('href')).toBe('/company/grants/g1');
    expect(grantRow?.querySelector('a.home-att-action')?.textContent).toContain('Follow up');
    expect(grantRow?.querySelector('a.home-att-action a, a.home-att-title a')).toBeNull();
    expect(section.querySelector('a.home-att-action[href="/programs/task/t1"]')?.textContent).toContain('Unblock');
    expect(section.textContent).toContain('Handling: Nobody yet');
    expect(host.textContent).not.toContain('Deadlines');
  });

  it('shows three summary figures and filters Needs attention to overdue from the summary', async () => {
    data.rows.grants = [{ id: 'g1', name: 'Late grant', owner_id: 'me', next_action: null, next_follow_up_at: '2020-01-01', decision_due_at: null, term_end: null, stage: 'applied' }];
    data.rows.flown_records = [{ id: 'r1', title: 'Buy filament', created_at: '2026-01-01', created_by: 'lars', due_at: null }];
    await act(async () => root.render(<HomePage />));
    const cells = [...host.querySelectorAll<HTMLButtonElement>('.home-summary-cell')];
    expect(cells.map((cell) => cell.querySelector('.home-summary-label')?.textContent)).toEqual(['Overdue', 'My tasks', 'Upcoming']);
    expect(cells[0].querySelector('.home-summary-value')?.textContent).toBe('1');
    expect(cells[0].hasAttribute('data-alert')).toBe(true);
    const list = () => host.querySelector('#home-attention-items')!;
    expect(list().children).toHaveLength(2);
    await act(async () => cells[0].click());
    expect(cells[0].getAttribute('aria-pressed')).toBe('true');
    expect(list().children).toHaveLength(1);
    expect(host.querySelector('[aria-label="Filter attention items"] [aria-pressed="true"]')?.textContent).toContain('Overdue');
    await act(async () => cells[0].click());
    expect(list().children).toHaveLength(2);
    const awaiting = [...host.querySelectorAll<HTMLButtonElement>('.home-filter')].find((button) => button.textContent?.startsWith('Awaiting response'))!;
    await act(async () => awaiting.click());
    expect(list().textContent).toContain('Buy filament');
    expect(list().textContent).not.toContain('Late grant');
  });

  it('opens my assigned tasks and the calendar from the other summary figures', async () => {
    const tabs: string[] = [];
    data.setActiveTab = (tab) => tabs.push(tab);
    await act(async () => root.render(<HomePage />));
    const cells = [...host.querySelectorAll<HTMLButtonElement>('.home-summary-cell')];
    await act(async () => cells[2].click());
    expect(tabs).toEqual(['calendar']);
    await act(async () => cells[1].click());
    expect(location.pathname + location.search).toBe('/programs/tasks?mine=1');
  });

  it('moves deadlines beyond this week to the Upcoming timeline instead of repeating them', async () => {
    const inDays = (days: number) => { const date = new Date(Date.now() + days * 86400000); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
    data.rows.grant_reports = [
      { id: 'soon', grant_id: 'g1', title: 'Interim report', due_date: inDays(3) },
      { id: 'later', grant_id: 'g2', title: 'Final report', due_date: inDays(10) },
    ];
    data.events = [{ id: 'e1', title: 'Field test', date: inDays(2), startTime: '15:30', endTime: '17:00', location: 'Ridge Ranch' }];
    await act(async () => root.render(<HomePage />));
    const attention = host.querySelector('[aria-labelledby="needs-attention-title"]')!;
    const upcoming = host.querySelector('[aria-labelledby="home-upcoming-title"]')!;
    expect(attention.textContent).toContain('Interim report');
    expect(attention.textContent).not.toContain('Final report');
    expect(upcoming.textContent).toContain('Final report');
    expect(upcoming.textContent).not.toContain('Interim report');
    expect(upcoming.textContent).toContain('3:30 PM');
    expect(upcoming.textContent).toContain('Ridge Ranch');
    expect(host.querySelectorAll('.home-summary-value')[2].textContent).toBe('2');
  });

  it('drops the trailing comma when the user has no name', async () => {
    data.userName = '';
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening)$/);
  });

  it('keeps multiple attention records actionable and expands beyond the initial queue', async () => {
    data.rows.flown_records = Array.from({ length: 6 }, (_, index) => ({
      id: `r${index}`, title: `Review request ${index}`, created_at: '2026-01-01', created_by: 'lars', due_at: '2026-01-02',
    }));
    data.rows.grant_reports = [{ id: 'report', grant_id: 'g1', title: 'Quarterly report', due_date: '2026-01-02' }];
    await act(async () => root.render(<HomePage />));
    const list = host.querySelector('#home-attention-items')!;
    const showAll = host.querySelector<HTMLButtonElement>('[aria-controls="home-attention-items"]')!;
    expect(list.children).toHaveLength(5);
    expect(list.querySelectorAll('.home-att-row[data-tone="overdue"]')).toHaveLength(5);
    await act(async () => showAll.click());
    expect(list.children).toHaveLength(7);
    expect(list.querySelector('a[href="/company/grants/g1?tab=funding"]')?.closest('.home-att-row')?.getAttribute('data-tone')).toBe('overdue');
    expect(showAll.getAttribute('aria-expanded')).toBe('true');
    expect(list.querySelector('a[href="/engineering/flown/requests?record=r5"]')?.closest('.home-att-row')?.textContent).toContain('Approve or decline it');
    await act(async () => showAll.click());
    expect(list.children).toHaveLength(5);
  });

  it('does not claim all clear or zero when a source fails', async () => {
    data.failures = ['program_tasks'];
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    expect(host.textContent).toContain('may be incomplete');
    expect(host.textContent).not.toContain('all clear');
    const [overdue, tasks] = [...host.querySelectorAll('.home-summary-value')].map((cell) => cell.textContent);
    expect(overdue).toBe('—');
    expect(tasks).toBe('—');
    expect(host.querySelector('[aria-labelledby="home-tasks-title"]')?.textContent).toContain('Count unavailable');
  });

  it('gives empty sections one clear next step', async () => {
    await act(async () => root.render(<HomePage />));
    expect(host.textContent).toContain('Nothing is overdue, blocked or waiting on anyone.');
    expect(host.querySelector('.home-clear')?.textContent).toContain('You’re all clear. Nothing is scheduled in the next two weeks.');
    const tasks = host.querySelector('[aria-labelledby="home-tasks-title"]')!;
    expect(tasks.textContent).toContain('Nothing assigned to you');
    expect(tasks.querySelector('.home-empty a')?.getAttribute('href')).toBe('/programs/tasks?newTask=');
    expect(host.querySelector('[aria-labelledby="home-upcoming-title"]')?.textContent).toContain('Add event');
    expect(host.querySelector('[aria-label="Filter attention items"]')).toBeNull();
    expect([...host.querySelectorAll('.home-summary-value')].map((cell) => cell.textContent)).toEqual(['0', '0', '0']);
  });

  it('names the next upcoming item when nothing needs attention', async () => {
    const date = new Date(Date.now() + 2 * 86400000);
    const soon = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    data.events = [{ id: 'e1', title: 'Board call', date: soon, startTime: '09:00', endTime: '10:00' }];
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('.home-clear')?.textContent).toContain(`You’re all clear. Next up: Board call, ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`);
  });

  it('groups recent activity by day and shows attached files as files', async () => {
    data.rows.entity_activity = [{ id: 'a1', entity_type: 'grant', entity_id: 'g1', action: 'Attached a file', detail: 'invoice_85452.pdf', created_by: 'lars', created_at: new Date().toISOString() }];
    data.rows.grants = [{ id: 'g1', name: 'Proto-pasta', owner_id: 'lars', next_follow_up_at: null }];
    await act(async () => root.render(<HomePage />));
    const feed = host.querySelector('[aria-labelledby="home-activity-title"]')!;
    expect(feed.querySelector('.home-day-label')?.textContent).toBe('Today');
    expect(feed.querySelector('.home-file')?.textContent).toBe('invoice_85452.pdf');
    expect(feed.textContent).toContain('Lars attached a file on Proto-pasta');
    expect(feed.querySelector('a[href="/company/grants/g1"]')).not.toBeNull();
    expect(feed.textContent).not.toContain('View all');
  });

  it('loads more activity into the feed from View all', async () => {
    data.rows.entity_activity = Array.from({ length: 12 }, (_, index) => ({ id: `a${index}`, entity_type: 'note', entity_id: `n${index}`, action: 'Edited', detail: `Change ${index}`, created_by: 'lars', created_at: new Date(Date.now() - index * 60000).toISOString() }));
    await act(async () => root.render(<HomePage />));
    const feed = host.querySelector('[aria-labelledby="home-activity-title"]')!;
    expect(feed.querySelectorAll('.home-feed-row')).toHaveLength(8);
    const viewAll = [...feed.querySelectorAll('button')].find((button) => button.textContent?.includes('View all'))!;
    await act(async () => viewAll.click());
    expect(data.limits.entity_activity).toBe(40);
    expect(feed.querySelectorAll('.home-feed-row')).toHaveLength(12);
    expect(feed.textContent).not.toContain('View all');
    expect(feed.textContent).not.toContain('Load more');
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
