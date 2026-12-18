import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, ExternalLink, LayoutGrid, List, MoreHorizontal, PanelRight, Trash2, UserRound, X, type LucideIcon } from 'lucide-react';
import { CustomSelect } from '../common/CustomSelect';
import { supabase } from '../../lib/supabase';
import { celebrateMilestone } from '../../lib/milestones';
import { useWorkspace } from '../../context/WorkspaceContext';
import { PanelLayout } from '../common/PanelLayout';
import { TableSkeleton } from '../common/Feedback';
import { followWorkspaceLink, navigate } from '../../lib/navigate';
import { overdueText } from '../finance/grantShared';
import { useConfirm } from '../common/useConfirm';
import { AssignedField, assignedIds, formatTaskDate, formatTaskDue, localTaskToday, plainTaskNotes, TaskDateField } from './taskFields';

export type TaskRow = {
  id: string; project_id: string | null; eng_project_id?: string | null;
  assignee_id: string | null; assigned_ids?: string[]; title: string; status: string;
  priority: string; due_date: string | null; progress: number; parent_task_id?: string | null;
  notes?: string | null; grant_id?: string | null;
  description?: string | null;
  program_project?: { name: string } | null;
  grant?: { name: string } | null;
};
export const TASK_STATUS: Record<string, string> = { not_started: 'Not started', in_progress: 'In progress', blocked: 'Blocked', in_review: 'In review', completed: 'Completed' };
const field = 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs';

interface Props {
  tasks: TaskRow[]; allTasks: TaskRow[]; projects: { id: string; name: string; discipline?: string }[];
  loading: boolean; onChanged: () => Promise<void> | void; onError: (message: string) => void;
  onPatched?: (ids: string[], changes: Partial<TaskRow>) => void;
  empty?: React.ReactNode; label?: string;
}

type TaskAction = { label: string; icon: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean };

// Fixed-position so the menu is never clipped by the scrolling task list.
const TaskActionsMenu: React.FC<{ label: string; actions: TaskAction[] }> = ({ label, actions }) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const height = menu.current?.offsetHeight ?? 0;
    const below = rect.bottom + 4;
    setPosition({ top: below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 4) : below, right: Math.max(8, window.innerWidth - rect.right) });
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (event: MouseEvent) => { if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) close(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { close(); trigger.current?.focus(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);
  return <>
    <button ref={trigger} type="button" className="flown-task-more" aria-label={`Actions for ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><MoreHorizontal aria-hidden="true" /></button>
    {open && <div ref={menu} role="menu" aria-label={`Actions for ${label}`} className="flown-task-menu" style={position ? { top: position.top, right: position.right } : { visibility: 'hidden' }}>
      {actions.map(({ label: actionLabel, icon: Icon, onSelect, danger, disabled }) => <button key={actionLabel} type="button" role="menuitem" disabled={disabled} className={danger ? 'is-danger' : undefined} onClick={() => { setOpen(false); onSelect(); }}><Icon aria-hidden="true" />{actionLabel}</button>)}
    </div>}
  </>;
};

export const TasksViews: React.FC<Props> = ({ tasks, allTasks, projects, loading, onChanged, onError, onPatched, empty, label = 'Tasks' }) => {
  const { users, currentUser } = useWorkspace();
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'board'>('list');
  const [overrides, setOverrides] = useState<Record<string, Partial<TaskRow>>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const visibleTasks = tasks.filter((task) => !removed.has(task.id)).map((task) => ({ ...task, ...overrides[task.id] }));
  const selected = tasks.find((task) => task.id === openId) ?? allTasks.find((task) => task.id === openId);
  const open = selected && { ...selected, ...overrides[selected.id] };
  const patch = async (task: TaskRow, changes: Partial<TaskRow>, claiming = false) => {
    if (pending.has(task.id)) return;
    const body = { ...changes, ...(changes.status === 'completed' ? { progress: 100 } : {}) };
    setPending((current) => new Set(current).add(task.id));
    setOverrides((current) => ({ ...current, [task.id]: { ...current[task.id], ...body } }));
    try {
      let query = supabase.from('program_tasks').update(body).eq('id', task.id);
      if (claiming) query = query.eq('assigned_ids', '{}');
      const { data, error } = await query.select('*').single();
      if (error || !data) throw new Error(error?.message || 'The task update was not saved.');
      if (changes.status) celebrateMilestone('task', task.id, task.status, data.status);
      onPatched?.([task.id], data as TaskRow);
      setOverrides((current) => ({ ...current, [task.id]: data as TaskRow }));
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'The task update failed.');
    } finally {
      setOverrides((current) => { const next = { ...current }; delete next[task.id]; return next; });
      setPending((current) => { const next = new Set(current); next.delete(task.id); return next; });
    }
  };
  const assignedPeople = (task: TaskRow) => {
    const ids = assignedIds(task);
    return users.filter((user) => ids.includes(user.id));
  };
  const assignedNames = (task: TaskRow) => {
    const ids = assignedIds(task);
    return ids.length ? assignedPeople(task).map((user) => user.name).join(', ') || `${ids.length} people` : 'Unassigned';
  };
  const today = localTaskToday();
  const overdue = (task: TaskRow) => task.status !== 'completed' && Boolean(task.due_date && task.due_date < today);
  const projectFor = (task: TaskRow) => projects.find(({ id }) => id === task.eng_project_id);
  const projectName = (task: TaskRow) => projectFor(task)?.name ?? task.program_project?.name;
  const showProject = visibleTasks.some((task) => projectName(task) || task.grant_id);
  const claim = (task: TaskRow) => <button type="button" className="flown-task-claim" disabled={pending.has(task.id)} onClick={() => void patch(task, { assigned_ids: [currentUser.id] }, true)}>Claim task</button>;
  const remove = async (task: TaskRow) => {
    if (!await confirm({ title: 'Delete this task?', message: 'This cannot be undone.', confirmLabel: 'Delete' })) return;
    const { data, error } = await supabase.from('program_tasks').delete().eq('id', task.id).select('id');
    if (error || !data?.length) { onError(error?.message || 'You do not have permission to delete this task.'); return; }
    setRemoved((current) => new Set(current).add(task.id));
    if (openId === task.id) setOpenId(null);
    await onChanged();
  };
  const actions = (task: TaskRow): TaskAction[] => {
    const project = projectFor(task);
    return [
      { label: 'Open details', icon: PanelRight, onSelect: () => setOpenId(task.id) },
      { label: 'Open full task', icon: ArrowUpRight, onSelect: () => navigate(`/programs/task/${task.id}`) },
      ...(!assignedIds(task).length ? [{ label: 'Claim task', icon: UserRound, onSelect: () => void patch(task, { assigned_ids: [currentUser.id] }, true), disabled: pending.has(task.id) }] : []),
      ...(project ? [{ label: `Open ${project.name}`, icon: ExternalLink, onSelect: () => navigate(`/engineering/${project.discipline || 'software'}/${project.id}`) }] : []),
      ...(task.grant_id ? [{ label: 'Open grant', icon: ExternalLink, onSelect: () => navigate(`/company/grants/${task.grant_id}`) }] : []),
      { label: 'Delete task', icon: Trash2, onSelect: () => void remove(task), danger: true, disabled: pending.has(task.id) },
    ];
  };
  const title = (task: TaskRow) => <button type="button" className="flown-task-title" aria-label={`Open task details: ${task.title}`} onClick={() => setOpenId(task.id)}>{task.title}</button>;
  const context = (task: TaskRow) => {
    const text = plainTaskNotes(task.description || task.notes).replace(/\s+/g, ' ').trim();
    return text ? <span className="flown-task-context" title={text}>{text}</span> : null;
  };
  const relations = (task: TaskRow, className = 'flown-task-relations') => {
    const project = projectName(task);
    const grantPath = task.grant_id ? `/company/grants/${task.grant_id}` : undefined;
    return (project || grantPath) ? <span className={className}>
      {project && <span className="flown-task-project-name" title={project}>{project}</span>}
      {grantPath && <a href={grantPath} onClick={(event) => followWorkspaceLink(event, grantPath)}
        title={task.grant?.name ?? 'Open grant'}>{task.grant?.name ?? 'Linked grant'}</a>}
    </span> : null;
  };
  const avatar = (user: { id: string; name: string; avatar?: string }) => user.avatar
    ? <img key={user.id} src={user.avatar} alt="" className="flown-task-avatar" />
    : <span key={user.id} className="flown-task-avatar" aria-hidden="true">{user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'}</span>;
  const assignee = (task: TaskRow) => {
    const name = assignedNames(task);
    const people = assignedPeople(task);
    return <span className="flown-task-person" title={name}>
      {people.length ? <span className="flown-task-avatars">{people.slice(0, 2).map(avatar)}</span> : <UserRound aria-hidden="true" />}
      <span className={people.length || assignedIds(task).length ? undefined : 'is-unassigned'}>{people.length > 1 ? `${people[0].name} +${people.length - 1}` : name}</span>
      {people.length > 1 && <span className="sr-only">{name}</span>}
    </span>;
  };
  const priority = (task: TaskRow) => <span className={`flown-task-priority-value is-${task.priority}`}>{task.priority}<span className="sr-only"> priority</span></span>;
  const due = (task: TaskRow) => {
    if (!task.due_date) return <span className="flown-task-due is-empty" aria-label="No due date">—</span>;
    const late = overdue(task) ? overdueText(task.due_date) : null;
    return <time dateTime={task.due_date} title={[formatTaskDate(task.due_date), late].filter(Boolean).join(' · ')} className={overdue(task) ? 'flown-task-due is-overdue' : 'flown-task-due'}>
      {overdue(task) && <AlertTriangle aria-hidden="true" />}{formatTaskDue(task.due_date)}{late && <span className="sr-only">, {late}</span>}
    </time>;
  };
  const statusControl = (task: TaskRow) => <select aria-label={`Status for ${task.title}`} disabled={pending.has(task.id)} value={task.status} onChange={(event) => void patch(task, { status: event.target.value })} data-status={task.status} className="flown-task-status-select">{Object.entries(TASK_STATUS).map(([value, label]) => <option key={value} value={value}>{value === 'not_started' ? 'To do' : label}</option>)}</select>;
  const openFromRow = (event: React.MouseEvent, task: TaskRow) => {
    if ((event.target as HTMLElement).closest('button, a, select, input, [role="menu"]')) return;
    setOpenId(task.id);
  };
  const list = <div className="flown-task-table-wrap" data-project-column={showProject || undefined}>
    <table className="flown-task-table">
      <thead><tr>
        <th scope="col" className="flown-task-col-task">Task</th>
        <th scope="col" className="flown-task-col-status">Status</th>
        <th scope="col" className="flown-task-col-priority">Priority</th>
        {showProject && <th scope="col" className="flown-task-col-project">Project</th>}
        <th scope="col" className="flown-task-col-assignee">Assignee</th>
        <th scope="col" className="flown-task-col-due">Due date</th>
        <th scope="col" className="flown-task-col-actions"><span className="sr-only">Actions</span></th>
      </tr></thead>
      <tbody>{visibleTasks.map((task) => <tr key={task.id} onClick={(event) => openFromRow(event, task)} data-selected={openId === task.id || undefined} data-overdue={overdue(task) || undefined}>
          <td className="flown-task-col-task">{title(task)}{context(task)}{relations(task, 'flown-task-relations flown-task-inline-project')}</td>
          <td className="flown-task-col-status">{statusControl(task)}</td>
          <td className="flown-task-col-priority">{priority(task)}</td>
          {showProject && <td className="flown-task-col-project">{relations(task, 'flown-task-project') ?? <span className="flown-task-muted" aria-label="No project">—</span>}</td>}
          <td className="flown-task-col-assignee">
            {assignee(task)}
            {!assignedIds(task).length && claim(task)}
          </td>
          <td className="flown-task-col-due">{due(task)}</td>
          <td className="flown-task-col-actions"><TaskActionsMenu label={task.title} actions={actions(task)} /></td>
        </tr>)}</tbody>
    </table>
  </div>;
  const board = <div className="flown-task-board" role="region" aria-label="Task board" tabIndex={0}>
    {Object.entries(TASK_STATUS).map(([status, label]) => {
      const column = visibleTasks.filter((task) => task.status === status);
      return <section key={status} aria-label={label} onDragOver={(event) => { event.preventDefault(); if (dropTarget !== status) setDropTarget(status); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null); }} onDrop={(event) => {
        event.preventDefault(); setDropTarget(null); setDragId(null);
        const task = visibleTasks.find((item) => item.id === event.dataTransfer.getData('text/plain'));
        if (task && task.status !== status) void patch(task, { status });
      }} className={`flown-column flown-task-lane${dropTarget === status ? ' is-drop-target' : ''}`}>
        <h3 data-status={status}><span>{status === 'not_started' ? 'To do' : label}</span><span>{column.length}</span></h3>
        <div className="flown-task-lane-items">{column.map((task) => <article key={task.id} draggable={!pending.has(task.id)} onDragStart={(event) => { event.dataTransfer.setData('text/plain', task.id); setDragId(task.id); }} onDragEnd={() => { setDragId(null); setDropTarget(null); }} data-overdue={overdue(task) || undefined} className={`flown-task-tile${dragId === task.id ? ' is-dragging' : ''}`}>
          <div className="flown-task-tile-head">{title(task)}<TaskActionsMenu label={task.title} actions={actions(task)} /></div>
          {context(task)}
          {relations(task)}
          <div className="flown-task-tile-meta">{priority(task)}{due(task)}</div>
          <div className="flown-task-tile-meta">{assignee(task)}{!assignedIds(task).length && claim(task)}</div>
        </article>)}</div>
      </section>;
    })}
  </div>;
  const project = projects.find((item) => item.id === open?.eng_project_id);
  const panel = open ? <aside className="h-full overflow-y-auto border-l border-slate-200 bg-white p-4">
    <div className="flex items-start justify-between gap-3"><h2 className="text-sm font-semibold text-slate-900">{open.title}</h2><button type="button" onClick={() => setOpenId(null)} aria-label="Close panel"><X className="h-4 w-4" /></button></div>
    <fieldset disabled={pending.has(open.id)} className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-slate-500">Status<CustomSelect aria-label="Task status" value={open.status} onChange={(event) => void patch(open, { status: event.target.value })} className={field}>{Object.entries(TASK_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</CustomSelect></label>
        <label className="text-xs text-slate-500">Priority<CustomSelect value={open.priority} onChange={(event) => void patch(open, { priority: event.target.value })} className={field}>{['low', 'medium', 'high'].map((value) => <option key={value} value={value}>{value}</option>)}</CustomSelect></label>
      </div>
      <AssignedField value={assignedIds(open)} onChange={(ids) => void patch(open, { assigned_ids: ids })} />
      {assignedIds(open).length === 0 && <button type="button" onClick={() => void patch(open, { assigned_ids: [currentUser.id] }, true)} className="text-xs font-semibold text-brand-600">Claim task</button>}
      <TaskDateField value={open.due_date} onChange={(date) => void patch(open, { due_date: date })} />
      <label className="block text-xs font-semibold text-slate-500">Notes<textarea key={`${open.id}:${open.notes}`} defaultValue={plainTaskNotes(open.notes)} rows={7} onBlur={(event) => { if (event.target.value !== plainTaskNotes(open.notes)) void patch(open, { notes: event.target.value || null }); }} className={`${field} resize-y`} /></label>
    </fieldset>
    {open.grant_id && <button type="button" onClick={() => navigate(`/company/grants/${open.grant_id}`)} className="mt-4 flex items-center gap-2 text-xs font-semibold text-brand-600"><ExternalLink className="h-4 w-4" />Open grant</button>}
    {project && <button type="button" onClick={() => navigate(`/engineering/${project.discipline || 'software'}/${project.id}`)} className="mt-4 flex items-center gap-2 text-xs font-semibold text-brand-600"><ExternalLink className="h-4 w-4" />Open {project.name}</button>}
    <button type="button" onClick={() => navigate(`/programs/task/${open.id}`)} className="mt-4 flex items-center gap-2 text-xs font-semibold text-brand-600"><ArrowUpRight className="h-4 w-4" />Open full task</button>
  </aside> : undefined;
  return <div className="flown-tasks-results">
    <div className="flown-tasks-results-bar">
      <h2>{label}{!loading && visibleTasks.length > 0 && <span aria-live="polite">{visibleTasks.length}</span>}</h2>
      <div role="group" aria-label="Task layout" className="flown-tasks-view-toggle">
        <button type="button" aria-label="List view" title="List view" aria-pressed={view === 'list'} onClick={() => setView('list')}><List aria-hidden="true" /><span>List</span></button>
        <button type="button" aria-label="Board view" title="Grid view by status" aria-pressed={view === 'board'} onClick={() => setView('board')}><LayoutGrid aria-hidden="true" /><span>Grid</span></button>
      </div>
    </div>
    <div className="flown-tasks-result-frame" data-view={view} data-split={wide && !!panel || undefined}>
      <PanelLayout storageKey="tasks" rightLabel="task details" rightWidth={360} right={wide ? panel : undefined}>
        <div className="min-w-0 flex-1 overflow-auto">
          {loading ? <TableSkeleton rows={6} /> : visibleTasks.length ? view === 'list' ? list : board : empty || <p className="flown-tasks-empty"><span>No tasks match these filters.</span></p>}
        </div>
      </PanelLayout>
    </div>
    {!wide && panel && <div role="dialog" aria-modal="true" aria-label="Task details" className="fixed inset-0 z-50 bg-white">{panel}</div>}
    {confirmDialog}
  </div>;
};
