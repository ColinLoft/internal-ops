// @vitest-environment jsdom
import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskDeadline } from './taskEvents';

const mock = vi.hoisted(() => ({
  tasks: [] as TaskDeadline[],
  error: null as null | { message: string },
  calendarError: null as null | { message: string },
  deadlines: [] as Record<string, unknown>[],
  reports: [] as Record<string, unknown>[],
  writes: [] as { table: string; action: string; payload: Record<string, unknown>; id?: string }[],
  access: { level: 2, loaded: true, error: '', canView: true, canEdit: true },
  refresh: undefined as undefined | (() => Promise<void>),
  navigate: vi.fn(),
  deleteEvent: vi.fn(),
}));
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    calendarEvents: [], deleteCalendarEvent: mock.deleteEvent,
    setIsAddEventOpen: vi.fn(), startCall: vi.fn(),
    currentUser: { id: 'me', systemRole: 'admin' }, users: [],
  }),
}));
vi.mock('../../lib/navigate', () => ({ navigate: mock.navigate }));
vi.mock('../../hooks/useLiveRefresh', () => ({
  useLiveRefresh(load: () => Promise<void>) {
    if (!mock.refresh) mock.refresh = load;
    useEffect(() => { void load(); }, [load]);
  },
}));
vi.mock('../../lib/useAppAccess', () => ({
  useAppAccess: () => mock.access,
}));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    let action = 'select';
    let payload: Record<string, unknown> | null = null;
    let id: string | undefined;
    const rows = table === 'compliance_deadlines' ? mock.deadlines : table === 'grant_reports' ? mock.reports : [];
    const query = {
      select: () => query,
      not: () => query,
      in: () => query,
      eq: (_field: string, value: string) => { id = value; return query; },
      order: () => query,
      range: async (start: number, end: number) => ({ data: mock.tasks.slice(start, end + 1), error: mock.error }),
      insert: (values: Record<string, unknown>) => {
        action = 'insert';
        payload = values;
        mock.writes.push({ table, action, payload: values });
        mock.deadlines.push({ id: `new-${mock.deadlines.length + 1}`, ...values });
        return query;
      },
      update: (values: Record<string, unknown>) => {
        action = 'update';
        payload = values;
        return query;
      },
      then: (resolve: (value: { data: Record<string, unknown>[]; error: null | { message: string } }) => unknown, reject?: (reason: unknown) => unknown) => {
        if (action === 'update' && payload) {
          mock.writes.push({ table, action, payload, id });
          const target = rows.find((row) => row.id === id);
          if (target) Object.assign(target, payload);
        }
        return Promise.resolve({ data: rows, error: mock.calendarError }).then(resolve, reject);
      },
    };
    return query;
  } },
}));
import { CalendarView } from './CalendarView';

let root: Root;
let container: HTMLDivElement;
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
async function click(text: string) {
  const button = [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
describe('task deadlines in Calendar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/');
    mock.tasks = [{ id: 'task-1', title: 'Review release', status: 'in_progress', due_date: today(), notes: null, assigned_ids: ['me'], assignee_id: null }];
    mock.error = null;
    mock.calendarError = null;
    mock.deadlines = [];
    mock.reports = [];
    mock.writes = [];
    mock.access = { level: 2, loaded: true, error: '', canView: true, canEdit: true };
    mock.refresh = undefined;
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('shows deadlines in month, week and day, and opens the original task rather than deleting an event', async () => {
    await act(async () => root.render(<CalendarView />));
    expect(container.textContent).toContain('Review release');
    await click('Week');
    expect(container.textContent).toContain('Review release');
    expect(container.textContent).toContain('All day');
    await click('Day');
    expect(container.textContent).toContain('Review release');
    await act(async () => container.querySelector<HTMLElement>('[role="button"]')!.click());
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('All day');
    expect(dialog.textContent).not.toContain('Delete');
    await click('Open task');
    expect(mock.navigate).toHaveBeenCalledWith('/programs/task/task-1');
    expect(mock.deleteEvent).not.toHaveBeenCalled();
  });

  it('refreshes changed deadlines and removes entries when the due date is cleared or the task is deleted', async () => {
    await act(async () => root.render(<CalendarView />));
    mock.tasks[0] = { ...mock.tasks[0], title: 'Updated release', due_date: '2027-01-02' };
    await act(async () => mock.refresh!());
    expect(container.textContent).not.toContain('Review release');
    expect(container.textContent).toContain('Updated release');
    mock.tasks[0].due_date = null;
    await act(async () => mock.refresh!());
    expect(container.textContent).not.toContain('Updated release');
    mock.tasks = [];
    await act(async () => mock.refresh!());
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('loads beyond the first page and surfaces a query failure rather than pretending there are no deadlines', async () => {
    mock.tasks = Array.from({ length: 501 }, (_, index) => ({ ...mock.tasks[0], id: `task-${index}`, title: `Deadline ${index}` }));
    await act(async () => root.render(<CalendarView />));
    await click('+ 499 more');
    expect(container.textContent).toContain('Deadline 500');
    mock.error = { message: 'Permission denied' };
    await act(async () => mock.refresh!());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Task deadlines could not be loaded');
  });

  it('shows grant reports and compliance deadlines on Calendar and can complete or create a deadline', async () => {
    window.history.replaceState({}, '', '/calendar?deadline=renewal-1');
    mock.deadlines = [{
      id: 'renewal-1', title: 'Insurance renewal', deadline_type: 'renewal',
      due_date: today(), notes: 'Send updated certificate.', status: 'open',
    }];
    mock.reports = [{
      id: 'report-1', grant_id: 'grant-1', title: 'Quarterly report',
      due_date: today(), status: 'overdue',
    }];
    await act(async () => root.render(<CalendarView />));
    expect(container.textContent).toContain('Insurance renewal');
    expect(container.textContent).toContain('Quarterly report');
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Send updated certificate.');
    await click('Mark complete');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'compliance_deadlines',
      action: 'update',
      payload: { status: 'completed' },
      id: 'renewal-1',
    }));

    await click('Add deadline');
    const form = container.querySelector<HTMLFormElement>('form[aria-label="Add compliance deadline"]')!;
    const title = form.elements.namedItem('deadline_title') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(title, 'Sponsor closeout');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Save deadline');
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'compliance_deadlines',
      action: 'insert',
      payload: expect.objectContaining({ title: 'Sponsor closeout', deadline_type: 'sponsor_report' }),
    }));
    expect(container.textContent).toContain('Sponsor closeout');
  });
});
