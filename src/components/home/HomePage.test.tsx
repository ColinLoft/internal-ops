// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attentionSummary, buildAttention } from './needsAttention';

const data = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  failures: [] as string[],
}));
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentUser: { id: 'me', name: 'Colin Loftus' }, users: [{ id: 'lars', name: 'Lars' }], calendarEvents: [],
    setActiveTab: vi.fn(), setIsAddEventOpen: vi.fn(),
  }),
}));
vi.mock('../../lib/useActiveTicketCount', () => ({ useActiveTicketCount: () => ({ count: 0, error: '' }) }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    const query: Record<string, unknown> = {
      then: (resolve: (value: unknown) => void) => resolve({ data: data.rows[table] || [], error: data.failures.includes(table) ? { message: 'unavailable' } : null, count: data.failures.includes(table) ? null : (data.rows[table] || []).length }),
    };
    ['select', 'or', 'eq', 'not', 'in', 'gte', 'lte', 'lt', 'order', 'limit', 'is'].forEach((name) => { query[name] = () => query; });
    return query;
  } },
}));
import { HomePage } from './HomePage';

describe('Home needs attention', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    data.rows = {}; data.failures = [];
    localStorage.clear();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

  it('keeps the live dashboard linked from the Home shortcut', async () => {
    data.rows.grants = [{ id: 'g1', name: 'Prop 4 wildfire grant', owner_id: 'lars', next_action: 'Send the budget sheet', next_follow_up_at: '2020-01-01', decision_due_at: null, term_end: null, stage: 'applied' }];
    data.rows.program_tasks = [{ id: 't1', title: 'Mount camera arm', status: 'blocked', due_date: null, assignee_id: null, assigned_ids: [], notes: null, updated_at: '2026-12-01T10:00:00Z' }];
    await act(async () => root.render(<HomePage />));
    const section = host.querySelector('[aria-labelledby="needs-attention-title"]')!;
    const homeShortcut = host.querySelector<HTMLAnchorElement>('[aria-label="Workspace shortcuts"] a');
    expect(homeShortcut?.hash).toBe('#needs-attention-title');
    expect(host.querySelector(homeShortcut!.hash)).toBe(section.querySelector('h2'));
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

  it('does not claim all clear or zero when a source fails', async () => {
    data.failures = ['program_tasks'];
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    expect(host.textContent).toContain('may be incomplete');
    expect(host.textContent).toContain('Some data unavailable');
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

  it('keeps zero-count stats out of the way', async () => {
    await act(async () => root.render(<HomePage />));
    expect(host.textContent).toContain('Nothing is overdue, blocked or waiting on anyone.');
    expect(host.querySelector('[aria-label="At a glance"]')?.textContent).not.toMatch(/\b0 /);
  });
});

describe('attentionSummary', () => {
  it('counts items with correct plurals', () => {
    expect(attentionSummary(1, 0)).toBe('1 item needs action now.');
    expect(attentionSummary(2, 1)).toBe('2 items need action now, 1 item is coming up in the next two weeks.');
    expect(attentionSummary(0, 3)).toBe('3 items are coming up in the next two weeks.');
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
});
