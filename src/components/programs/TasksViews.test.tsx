// @vitest-environment jsdom
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksViews, TaskRow } from './TasksViews';
import { ProgramsPage } from './ProgramsPage';
import { assignedIds, formatTaskDate, formatTaskDue, plainTaskNotes, TaskDateField } from './taskFields';

const state = vi.hoisted(() => ({
  update: vi.fn(),
  save: vi.fn(),
  celebrate: vi.fn(),
  remove: vi.fn(),
  tasks: [] as TaskRow[],
}));
vi.mock('../../lib/milestones', () => ({ celebrateMilestone: state.celebrate }));
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentUser: { id: 'me' }, users: [{ id: 'me', name: 'Me' }, { id: 'other', name: 'Teammate' }] }),
}));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => ({
    select: () => ({ order: async () => ({ data: table === 'program_tasks' ? state.tasks : [], error: null }) }),
    update: (body: unknown) => {
      state.update(body);
      const query = { eq: () => query, select: () => ({ single: state.save }) };
      return query;
    },
    delete: () => ({ eq: () => ({ select: state.remove }) }),
  }), channel: () => ({ on: () => ({ subscribe: () => ({}) }) }), removeChannel: vi.fn() },
}));
vi.mock('../common/PanelLayout', () => ({
  PanelLayout: ({ children, right }: { children: React.ReactNode; right: React.ReactNode }) => <div>{children}{right}</div>,
}));

const task: TaskRow = {
  id: 'task', title: 'Review deployment', project_id: null, assignee_id: null,
  assigned_ids: [], status: 'not_started', priority: 'medium', due_date: '2026-11-20', progress: 0, notes: 'Initial notes',
};

describe('shared tasks', () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove(); vi.unstubAllGlobals();
  });
  const render = async (onChanged = vi.fn(), onError = vi.fn()) => {
    await act(async () => { root.render(<TasksViews tasks={[task]} allTasks={[task]} projects={[]} loading={false} onChanged={onChanged} onError={onError} />); });
  };
  const showBoard = async () => {
    if (container.querySelector('.flown-column')) return;
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Board view"]')!.click(); });
  };
  const drop = async (label: string) => {
    await showBoard();
    const target = container.querySelector(`[aria-label="${label}"]`)!;
    const event = new Event('drop', { bubbles: true });
    Object.defineProperty(event, 'dataTransfer', { value: { getData: () => task.id } });
    await act(async () => { target.dispatchEvent(event); });
  };
  const column = (label: string) => container.querySelector(`[aria-label="${label}"]`)!;

  it('starts with the task list and preserves the board view without calendar controls', async () => {
    localStorage.setItem('flown-tasks-mode', 'calendar');
    await render();
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelector('.flown-task-table')?.textContent).toContain(task.title);
    expect(container.querySelector('[aria-label="List view"]')?.getAttribute('aria-pressed')).toBe('true');
    await showBoard();
    expect(column('Not started').textContent).toContain(task.title);
    expect(container.querySelector('time[datetime="2026-11-20"]')?.getAttribute('title')).toContain('Nov 20, 2026');
    expect(container.textContent).toContain('Claim task');
  });

  it('filters both layouts from summary metrics and reconciles counts with search and assignment', async () => {
    state.tasks = [
      { ...task, priority: 'high', assigned_ids: ['me'] },
      { ...task, id: 'completed', title: 'Send report', priority: 'high', status: 'completed', grant_id: 'g1', grant: { name: 'Ridge grant' } },
      { ...task, id: 'other', title: 'Print bracket', assigned_ids: ['other'] },
    ];
    await act(async () => { root.render(<ProgramsPage />); });
    const metric = (name: string) => container.querySelector<HTMLButtonElement>(`[data-metric="${name}"]`)!;
    await act(async () => metric('high_priority').click());
    expect(container.querySelector('.flown-task-table')?.textContent).toContain(task.title);
    expect(container.querySelector('.flown-task-table')?.textContent).not.toContain('Send report');
    await showBoard();
    expect(column('Not started').textContent).toContain(task.title);
    expect(column('Completed').textContent).not.toContain('Send report');
    const search = container.querySelector<HTMLInputElement>('[aria-label="Search tasks"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'ridge grant');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(metric('high_priority').textContent).toContain('0');
    await act(async () => metric('completed').click());
    expect(column('Completed').querySelector('a')?.textContent).toBe('Ridge grant');
    const mine = [...container.querySelectorAll('button')].find((item) => item.textContent === 'Assigned to me')!;
    await act(async () => mine.click());
    expect(metric('completed').textContent).toContain('0');
    expect(container.textContent).toContain('No tasks match these filters');
    expect(container.querySelector('.flown-tasks-results-bar h2 span')).toBeNull();
  });

  it('opens with Assigned to me on when Home links to my tasks', async () => {
    window.history.replaceState({}, '', '/programs/tasks?mine=1');
    state.tasks = [{ ...task, id: 'mine', title: 'Mount camera', assigned_ids: ['me'] }, { ...task, id: 'other', title: 'Print bracket', assigned_ids: ['other'] }];
    await act(async () => { root.render(<ProgramsPage />); });
    const mine = [...container.querySelectorAll('button')].find((item) => item.textContent === 'Assigned to me')!;
    expect(mine.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Mount camera');
    expect(container.textContent).not.toContain('Print bracket');
    window.history.replaceState({}, '', '/');
  });

  it('updates task status from the list and keeps the row current', async () => {
    state.save.mockResolvedValue({ data: { ...task, status: 'in_progress' }, error: null });
    await render();
    const status = container.querySelector<HTMLSelectElement>('[aria-label="Status for Review deployment"]')!;
    await act(async () => { status.value = 'in_progress'; status.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(state.update).toHaveBeenCalledWith({ status: 'in_progress' });
  });

  it('moves a card immediately while saving and never writes assignment on a status edit', async () => {
    let finish!: (value: unknown) => void;
    state.save.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render();
    await drop('In progress');
    expect(column('In progress').textContent).toContain(task.title);
    expect(column('Not started').textContent).not.toContain(task.title);
    expect(state.update).toHaveBeenCalledWith({ status: 'in_progress' });
    await act(async () => { finish({ data: { ...task, status: 'in_progress' }, error: null }); });
  });
  it('keeps review work visible on the shared board', async () => {
    let finish!: (value: unknown) => void;
    state.save.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render();
    await drop('In review');
    expect(column('In review').textContent).toContain(task.title);
    expect(state.update).toHaveBeenCalledWith({ status: 'in_review' });
    await act(async () => { finish({ data: { ...task, status: 'in_review' }, error: null }); });
  });

  it('rolls back denied board updates and reports the failure', async () => {
    const onError = vi.fn();
    state.save.mockResolvedValue({ data: null, error: { message: 'Permission denied' } });
    await render(vi.fn(), onError);
    await drop('In progress');
    expect(column('Not started').textContent).toContain(task.title);
    expect(onError).toHaveBeenCalledWith('Permission denied');
    expect(state.celebrate).not.toHaveBeenCalled();
  });

  it('waits for persisted status before celebrating completion, never optimistic movement', async () => {
    let finish!: (value: unknown) => void;
    state.save.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render();
    expect(state.celebrate).not.toHaveBeenCalled();
    await drop('Completed');
    expect(column('Completed').textContent).toContain(task.title);
    expect(state.celebrate).not.toHaveBeenCalled();
    await act(async () => { finish({ data: { ...task, status: 'completed' }, error: null }); });
    expect(state.celebrate).toHaveBeenCalledExactlyOnceWith('task', task.id, 'not_started', 'completed');
  });

  it('never celebrates a denied completion or an unconfirmed empty result', async () => {
    await render();
    state.save.mockResolvedValue({ data: null, error: { message: 'Permission denied' } });
    await drop('Completed');
    expect(state.celebrate).not.toHaveBeenCalled();
    state.save.mockResolvedValue({ data: null, error: null });
    await drop('Completed');
    expect(state.celebrate).not.toHaveBeenCalled();
  });

  it('claims an unassigned task only when explicitly requested', async () => {
    state.save.mockResolvedValue({ data: { ...task, assigned_ids: ['me'] }, error: null });
    await render();
    const claim = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Claim task')!;
    await act(async () => { claim.click(); });
    expect(state.update).toHaveBeenCalledWith({ assigned_ids: ['me'] });
  });

  it('supports selecting multiple people without rendering activity or comments', async () => {
    let finish!: (value: unknown) => void;
    state.save.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render();
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Open task details: Review deployment"]')!.click(); });
    expect(container.querySelector('textarea')?.value).toBe('Initial notes');
    expect(container.textContent).not.toContain('Activity');
    expect(container.textContent).not.toContain('Comments');
    const checks = container.querySelectorAll<HTMLInputElement>('details input');
    await act(async () => { checks[0].click(); });
    expect(state.update).toHaveBeenLastCalledWith({ assigned_ids: ['me'] });
    await act(async () => { finish({ data: { ...task, assigned_ids: ['me'] }, error: null }); });
    // The parent reload supplies the saved assignment before selecting another person.
    await act(async () => { root.render(<TasksViews tasks={[{ ...task, assigned_ids: ['me'] }]} allTasks={[task]} projects={[]} loading={false} onChanged={vi.fn()} onError={vi.fn()} />); });
    state.save.mockResolvedValue({ data: { ...task, assigned_ids: ['me', 'other'] }, error: null });
    await act(async () => { container.querySelectorAll<HTMLInputElement>('details input')[1].click(); });
    expect(state.update).toHaveBeenLastCalledWith({ assigned_ids: ['me', 'other'] });
  });

  it('shows the real empty state only when no tasks exist, and a clearable no-match state otherwise', async () => {
    state.tasks = [];
    await act(async () => { root.render(<ProgramsPage />); });
    expect(container.textContent).toContain('Nothing on your plate');
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'Create task')).toBe(true);
    state.tasks = [task];
    await act(async () => { root.unmount(); root = createRoot(container); root.render(<ProgramsPage />); });
    const search = container.querySelector<HTMLInputElement>('[aria-label="Search tasks"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'nothing like this');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.textContent).toContain('No tasks match these filters');
    expect(container.textContent).not.toContain('Nothing on your plate');
    const clear = [...container.querySelectorAll<HTMLButtonElement>('.flown-tasks-empty button')].find((button) => button.textContent === 'Clear filters')!;
    await act(async () => clear.click());
    expect(container.querySelector('.flown-task-table')?.textContent).toContain(task.title);
  });

  it('deletes from the row menu only after confirmation and keeps rows the database did not delete', async () => {
    const onError = vi.fn();
    await render(vi.fn(), onError);
    const openMenu = async () => act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Actions for Review deployment"]')!.click());
    const choose = async (label: string) => act(async () => [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === label)!.click());
    const confirmDelete = async () => act(async () => [...container.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((button) => button.textContent === 'Delete')!.click());
    await openMenu();
    expect([...container.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)).toEqual(['Open details', 'Open full task', 'Claim task', 'Delete task']);
    state.remove.mockResolvedValue({ data: [], error: null });
    await choose('Delete task');
    expect(state.remove).not.toHaveBeenCalled();
    await confirmDelete();
    expect(onError).toHaveBeenCalledWith('You do not have permission to delete this task.');
    expect(container.querySelector('.flown-task-table')?.textContent).toContain(task.title);
    state.remove.mockResolvedValue({ data: [{ id: task.id }], error: null });
    await openMenu();
    await choose('Delete task');
    await confirmDelete();
    expect(container.querySelector('.flown-task-table')).toBeNull();
  });

  it('labels due dates relative to today', () => {
    const now = new Date(2026, 11, 17, 18);
    expect(formatTaskDue('2026-12-17', now)).toBe('Today');
    expect(formatTaskDue('2026-12-18', now)).toBe('Tomorrow');
    expect(formatTaskDue('2026-12-22', now)).toBe('Dec 22');
    expect(formatTaskDue('2027-01-04', now)).toBe('Jan 4, 2027');
    expect(formatTaskDue(null, now)).toBe('No due date');
  });

  it('reads legacy assignment but respects explicitly empty assignments', () => {
    expect(assignedIds({ assignee_id: 'other' })).toEqual(['other']);
    expect(assignedIds({ assignee_id: 'other', assigned_ids: [] })).toEqual([]);
    expect(formatTaskDate('2026-01-02')).toBe('Jan 2, 2026');
    expect(plainTaskNotes('<p>First note</p><p>Second note</p>')).toBe('First note\nSecond note');
  });

  it('uses month/day/year date fields and rejects impossible dates', async () => {
    const onChange = vi.fn();
    await act(async () => { root.render(<TaskDateField value="2026-11-20" onChange={onChange} />); });
    const input = container.querySelector('input')!;
    expect(input.value).toBe('11/20/2026');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '02/30/2026');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect(onChange).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Enter a valid date');
  });
});
