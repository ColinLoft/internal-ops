// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const data = vi.hoisted(() => ({
  tasks: [] as { id: string; title: string; status: string; priority: string; due_date: string }[],
  failures: [] as string[],
  approvals: 0, followUps: 0, requests: 0,
  taskCount: null as number | null, overdueCount: null as number | null,
  upcomingGrants: [] as Record<string, unknown>[],
  grantOwnerFilter: false,
}));
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentUser: { id: 'me', name: 'Team member' }, users: [], calendarEvents: [],
    conversations: [], channels: [], messages: {}, notifications: [],
    setActiveTab: vi.fn(), setActiveConversationId: vi.fn(), setActiveChannelId: vi.fn(),
  }),
}));
vi.mock('../../lib/useActiveTicketCount', () => ({ useActiveTicketCount: () => ({ count: 0, error: '' }) }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    let overdue = false;
    let followUp = false;
    const query = {
      select: () => query, or: () => query, eq: (column: string) => { if (table === 'grants' && column === 'owner_id') data.grantOwnerFilter = true; return query; }, not: () => query, in: () => query, gte: () => query, lte: () => query, lt: (column: string) => { overdue = column === 'due_date'; followUp = column === 'next_follow_up_at'; return query; }, order: () => query, limit: () => query,
      then: (resolve: (value: unknown) => void) => resolve({
        data: table === 'program_tasks' ? data.tasks : table === 'grants' ? (followUp ? data.followUps ? [{ id: 'awarded-follow-up', name: 'Overdue grant', stage: 'awarded', next_follow_up_at: '2020-01-01', next_action: 'Send update' }] : [] : data.upcomingGrants) : [],
        error: data.failures.includes(table) ? { message: 'unavailable' } : null,
        count: table === 'program_tasks' ? (overdue ? data.overdueCount : data.taskCount) ?? data.tasks.length : table === 'operation_approvals' ? data.approvals : table === 'grants' ? data.followUps : table === 'flown_records' ? data.requests : 0,
      }),
    };
    return query;
  } },
}));
import { HomePage } from './HomePage';

describe('personal Home attention', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    data.tasks = []; data.failures = []; data.approvals = 0; data.followUps = 0; data.requests = 0;
    data.taskCount = null; data.overdueCount = null;
    data.upcomingGrants = []; data.grantOwnerFilter = false;
    localStorage.clear();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
  it('shows overdue work, pending approvals and missed follow-ups even without notifications', async () => {
    data.tasks = [{ id: 'task', title: 'Check station power', status: 'in_progress', priority: 'high', due_date: '2020-01-01' }];
    data.approvals = 1; data.requests = 2; data.followUps = 1;
    await act(async () => root.render(<HomePage />));
    expect(host.textContent).toContain('1 of your tasks is overdue');
    expect(host.textContent).toContain('3 requests waiting on your approval');
    expect(host.textContent).toContain('1 missed grant follow-ups');
    expect(host.textContent).not.toContain('All caught up');
    expect(host.textContent).not.toContain('Nothing overdue');
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Review grants'))!.click());
    expect(window.location.pathname).toBe('/company/grants/awarded-follow-up');
  });
  it('does not claim quiet or zero overdue work when a source fails', async () => {
    data.failures = ['program_tasks'];
    await act(async () => root.render(<HomePage />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Tasks could not be loaded');
    expect(host.textContent).toContain('could not be verified');
    expect(host.querySelector('[aria-label="Key metrics"]')?.textContent).toContain('Unknown');
    expect(host.textContent).not.toContain('All caught up');
    expect(host.textContent).not.toContain('Nothing urgent');
    expect(host.textContent).not.toContain('No tasks are assigned to you.');
  });
  it('uses exact counts rather than counting a capped task preview', async () => {
    data.tasks = [{ id: 'first', title: 'Oldest overdue task', status: 'in_progress', priority: 'high', due_date: '2020-01-01' }];
    data.taskCount = 1005; data.overdueCount = 1005;
    await act(async () => root.render(<HomePage />));
    expect(host.textContent).toContain('1005 of your tasks are overdue');
    expect(host.textContent).toContain('1005 items need attention');
  });
  it('puts accessible grant follow-ups and deadlines above tasks with record links', async () => {
    data.followUps = 1;
    data.upcomingGrants = [{ id: 'upcoming', name: 'Upcoming decision', stage: 'submitted', decision_due_at: '2099-01-01', next_action: 'Check funder portal' }];
    await act(async () => root.render(<HomePage />));
    const section = host.querySelector('[aria-label="Grant follow-ups and deadlines"]')!;
    expect(section.textContent).toContain('Overdue follow-up');
    expect(section.textContent).toContain('Send update');
    expect(section.querySelector('a[href="/company/grants/awarded-follow-up"]')).not.toBeNull();
    expect(section.querySelector('a[href="/company/grants/upcoming"]')).not.toBeNull();
    expect(data.grantOwnerFilter).toBe(false);
    expect(host.textContent!.indexOf('Grant follow-ups and deadlines')).toBeLessThan(host.textContent!.indexOf('My tasks'));
  });
});
