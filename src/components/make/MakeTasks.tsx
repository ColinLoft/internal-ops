import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { CalendarClock, Columns3, List, ListChecks, Plus, Search, UserCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { Link, RecordEditor, type Access, type Person } from './MakeRecords';
import { VIEWS, makeHref, pretty, text, type Row } from './makeModel';
import { Avatar, Empty, Pill, Priority, dateLabel, isOverdue, type PersonLike } from './makeUi';

export const TASK_STATUSES = ['not_started', 'in_progress', 'blocked', 'completed'] as const;
type Scope = 'assigned' | 'created' | 'following' | 'all';
const TASK_COLUMNS = 'id,title,status,priority,due_date,assignee_id,assigned_ids,created_by,eng_project_id,updated_at,completed_at,created_at';

/** The patch sent when a task changes column; it matches the Flown Tasks page. */
export function statusPatch(status: string) {
  return { status, completed_at: status === 'completed' ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    ...(status === 'completed' ? { progress: 100 } : {}) };
}

export function taskAssignees(task: Row): string[] {
  const ids = Array.isArray(task.assigned_ids) ? (task.assigned_ids as string[]) : [];
  return ids.length ? ids : text(task.assignee_id) ? [text(task.assignee_id)] : [];
}

export function TaskBoard({ me, people, access, mode, projectId }: { me: string; people: (Person & PersonLike)[]; access: Access; mode: 'mine' | 'all' | 'project'; projectId?: string }) {
  const [scope, setScope] = useState<Scope>(mode === 'mine' ? 'assigned' : 'all');
  const [view, setView] = useState<'list' | 'board'>(() => (localStorage.getItem('mk-task-view') === 'board' ? 'board' : 'list'));
  const [status, setStatus] = useState('open');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ rows: Row[]; error: string; loading: boolean }>({ rows: [], error: '', loading: true });
  const [projects, setProjects] = useState<Record<string, string>>({});
  const [refresh, setRefresh] = useState(0);
  const [creating, setCreating] = useState(false);
  const [moveError, setMoveError] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const canEdit = !!access.project;
  useEffect(() => { localStorage.setItem('mk-task-view', view); }, [view]);
  useEffect(() => {
    let active = true;
    if (scope === 'following') { setResult({ rows: [], error: '', loading: false }); return; }
    setResult(current => ({ ...current, loading: true }));
    let request = supabase.from('program_tasks').select(TASK_COLUMNS).not('eng_project_id', 'is', null);
    if (projectId) request = request.eq('eng_project_id', projectId);
    if (scope === 'assigned') request = request.contains('assigned_ids', [me]);
    if (scope === 'created') request = request.eq('created_by', me);
    void request.order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }).limit(300).then(({ data, error }) => {
      if (active) setResult({ rows: (data ?? []) as Row[], error: error ? userFacingError(error) : '', loading: false });
    });
    return () => { active = false; };
  }, [scope, me, projectId, refresh]);
  useEffect(() => {
    if (projectId) return;
    const ids = [...new Set(result.rows.map(row => text(row.eng_project_id)).filter(id => id && !projects[id]))];
    if (!ids.length) return;
    let active = true;
    void supabase.from('eng_projects').select('id,name').in('id', ids).then(({ data }) => {
      if (active && data) setProjects(current => ({ ...current, ...Object.fromEntries((data as Row[]).map(row => [String(row.id), text(row.name)])) }));
    });
    return () => { active = false; };
  }, [result.rows, projectId, projects]);
  const visible = useMemo(() => result.rows.filter(row => {
    if (query.trim() && !text(row.title).toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (view === 'board') return true;
    return status === 'all' ? true : status === 'open' ? row.status !== 'completed' : row.status === status;
  }), [result.rows, query, status, view]);
  const person = (id: string) => people.find(item => item.id === id) as PersonLike | undefined;
  async function move(task: Row, next: string) {
    if (task.status === next) return;
    setMoveError('');
    const previous = result.rows;
    setResult(current => ({ ...current, rows: current.rows.map(row => row.id === task.id ? { ...row, status: next } : row) }));
    const { error } = await supabase.from('program_tasks').update(statusPatch(next)).eq('id', task.id).select('id').single();
    if (error) { setResult(current => ({ ...current, rows: previous })); setMoveError(`${text(task.title)} was not moved. ${userFacingError(error)}`); }
  }
  const drop = (event: DragEvent, next: string) => {
    event.preventDefault();
    const task = result.rows.find(row => String(row.id) === event.dataTransfer.getData('text/plain'));
    setDragging(null);
    if (task) void move(task, next);
  };
  const counts = Object.fromEntries(TASK_STATUSES.map(key => [key, result.rows.filter(row => row.status === key).length]));
  const emptyCopy = scope === 'following'
    ? { title: 'Nothing followed yet.', body: 'Following isn’t available for engineering tasks yet. Tasks you assign or create are in the other tabs.' }
    : scope === 'assigned' ? { title: 'No assigned tasks.', body: 'Tasks assigned to you will appear here.' }
      : scope === 'created' ? { title: 'You haven’t created any engineering tasks.', body: 'Tasks you create on a project will appear here.' }
        : { title: 'No engineering tasks yet.', body: 'Create a task on a project to plan design, build and test work.' };
  return <div className="mk-stack mk-tasks">
    <div className="mk-toolbar mk-toolbar-split">
      {mode === 'mine' ? <div className="mk-segment" role="tablist" aria-label="Whose tasks">
        {([['assigned', 'Assigned to me'], ['created', 'Created by me'], ['following', 'Following']] as const).map(([key, label]) =>
          <button key={key} type="button" role="tab" aria-selected={scope === key} onClick={() => setScope(key)}>{label}</button>)}
      </div> : <span className="mk-field-search"><Search size={14} aria-hidden /><input type="search" aria-label="Search engineering tasks" placeholder="Search tasks" value={query} onChange={event => setQuery(event.target.value)} /></span>}
      <div className="mk-toolbar">
        {mode === 'mine' && <span className="mk-field-search"><Search size={14} aria-hidden /><input type="search" aria-label="Search my tasks" placeholder="Search tasks" value={query} onChange={event => setQuery(event.target.value)} /></span>}
        {view === 'list' && <select aria-label="Task status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="open">Open tasks</option><option value="all">All statuses</option>
          {TASK_STATUSES.map(key => <option key={key} value={key}>{pretty(key)}</option>)}</select>}
        <div className="mk-segment mk-segment-icons" role="group" aria-label="Layout">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} aria-label="List view" title="List"><List size={15} aria-hidden /></button>
          <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')} aria-label="Board view" title="Board"><Columns3 size={15} aria-hidden /></button>
        </div>
        {canEdit && scope !== 'following' && <button type="button" className="mk-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New task</button>}
      </div>
    </div>
    {creating && <RecordEditor schema={VIEWS['my-work']} preset={projectId ? { eng_project_id: projectId } : undefined} people={people}
      onClose={() => setCreating(false)} onSaved={() => { setCreating(false); setRefresh(value => value + 1); }} />}
    {moveError && <p role="alert" className="mk-error">{moveError}</p>}
    {result.error && <p role="alert" className="mk-error">{result.error} <button type="button" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
    {result.loading ? <p role="status" className="mk-loading">Loading tasks…</p> : !result.error && (!result.rows.length
      ? <Empty icon={scope === 'assigned' ? UserCheck : ListChecks} {...emptyCopy} />
      : view === 'list' ? (visible.length ? <div className="mk-table-scroll"><table className="mk-table">
        <thead><tr><th>Task</th>{!projectId && <th>Project</th>}<th>Priority</th><th>Due</th><th>Assignees</th><th>Status</th></tr></thead>
        <tbody>{visible.map(task => <tr key={task.id}>
          <th scope="row"><Link href={makeHref('my-work', String(task.id))}>{text(task.title)}</Link></th>
          {!projectId && <td data-label="Project">{task.eng_project_id ? <Link href={makeHref('projects', text(task.eng_project_id))}>{projects[text(task.eng_project_id)] ?? 'Project'}</Link> : '—'}</td>}
          <td data-label="Priority"><Priority value={task.priority} /></td>
          <td data-label="Due"><DueDate task={task} /></td>
          <td data-label="Assignees"><AvatarStack ids={taskAssignees(task)} person={person} /></td>
          <td data-label="Status">{canEdit ? <StatusSelect task={task} onMove={move} /> : <Pill value={task.status} />}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={ListChecks} title="No tasks match." body="Change the status or search to see more tasks." />)
      : <div className="mk-board" aria-label="Task board">{TASK_STATUSES.map(column => <section key={column} className="mk-column" data-status={column}
          data-drop={dragging ? 'ready' : undefined} aria-label={`${pretty(column)}, ${counts[column]} tasks`}
          onDragOver={event => { if (canEdit) event.preventDefault(); }} onDrop={event => drop(event, column)}>
          <header><Pill value={column} /><span className="mk-count">{counts[column]}</span></header>
          <ul>{visible.filter(task => task.status === column).map(task => <li key={task.id} className="mk-task-card" draggable={canEdit}
            data-dragging={dragging === String(task.id) || undefined}
            onDragStart={event => { event.dataTransfer.setData('text/plain', String(task.id)); event.dataTransfer.effectAllowed = 'move'; setDragging(String(task.id)); }}
            onDragEnd={() => setDragging(null)}>
            <Link href={makeHref('my-work', String(task.id))}>{text(task.title)}</Link>
            {!projectId && task.eng_project_id && <span className="mk-card-project">{projects[text(task.eng_project_id)] ?? 'Project'}</span>}
            <div className="mk-card-meta"><Priority value={task.priority} /><DueDate task={task} /><AvatarStack ids={taskAssignees(task)} person={person} /></div>
            {canEdit && <StatusSelect task={task} onMove={move} compact />}
          </li>)}
            {!visible.some(task => task.status === column) && <li className="mk-column-empty">No tasks</li>}</ul>
        </section>)}</div>)}
  </div>;
}

function StatusSelect({ task, onMove, compact = false }: { task: Row; onMove: (task: Row, next: string) => void; compact?: boolean }) {
  if (compact) return <select className="mk-status-select mk-status-compact" aria-label={`Move ${text(task.title)} to another status`}
    value="" onChange={event => { if (event.target.value) onMove(task, event.target.value); }}>
    <option value="" disabled>Move to…</option>
    {TASK_STATUSES.filter(key => key !== task.status).map(key => <option key={key} value={key}>{pretty(key)}</option>)}
  </select>;
  return <select className="mk-status-select" data-tone={text(task.status)} aria-label={`Status of ${text(task.title)}`}
    value={text(task.status)} onChange={event => onMove(task, event.target.value)}>
    {TASK_STATUSES.map(key => <option key={key} value={key}>{pretty(key)}</option>)}
  </select>;
}

function DueDate({ task }: { task: Row }) {
  if (!task.due_date) return <span className="mk-muted">No date</span>;
  const late = isOverdue(task.due_date, task.status);
  return <span className={late ? 'mk-due mk-late' : 'mk-due'}><CalendarClock size={13} aria-hidden />{dateLabel(task.due_date)}{late && <span className="mk-sr"> (overdue)</span>}</span>;
}

export function AvatarStack({ ids, person, max = 3 }: { ids: string[]; person: (id: string) => PersonLike | undefined; max?: number }) {
  if (!ids.length) return <span className="mk-muted">Unassigned</span>;
  const names = ids.map(id => person(id)?.name ?? 'Former member');
  return <span className="mk-avatars" aria-label={names.join(', ')} role="img">
    {ids.slice(0, max).map(id => <Avatar key={id} person={person(id) ?? { id, name: 'Former member' }} size={22} />)}
    {ids.length > max && <span className="mk-avatar mk-avatar-more">+{ids.length - max}</span>}
  </span>;
}
