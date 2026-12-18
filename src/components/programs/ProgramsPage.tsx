import { userFacingError } from '../../lib/userFacingError';
import { CustomSelect } from "../common/CustomSelect";
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Circle, Flag, ListChecks, Plus, Search, UserRound, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { TaskPage } from './TaskPage';
import { TasksViews, TASK_STATUS, type TaskRow } from './TasksViews';
import { AssignedField, assignedIds, localTaskToday, plainTaskNotes, TaskDateField } from './taskFields';
import { Dropdown } from '../common/Dropdown';
import './tasks.css';

type EngProject = { id: string; name: string; discipline: string };
const disciplines = [{ id: 'all', label: 'All disciplines' }, ...['software', 'mechanical', 'electrical', 'systems'].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }))];

const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-base outline-none focus:border-brand-400 md:text-xs';

const taskIdFromPath = (path: string) => { const [, , kind, id] = path.split('/'); return kind === 'task' && id ? id : null; };

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3" onClick={onClose}>
    <div role="dialog" aria-label={title} onClick={(event) => event.stopPropagation()} className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-center justify-between"><h2 className="text-sm font-bold text-slate-900">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="-m-2 p-2"><X className="h-4 w-4 text-slate-400" /></button></div>
      <div className="mt-4 space-y-3">{children}</div>
    </div>
  </div>
);

export const ProgramsPage: React.FC = () => {
  const [taskId, setTaskId] = useState(() => taskIdFromPath(window.location.pathname));
  useEffect(() => {
    const sync = () => setTaskId(taskIdFromPath(window.location.pathname));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  if (taskId) return <TaskPage key={taskId} taskId={taskId} />;
  return <TasksList />;
};

const TasksList: React.FC = () => {
  const { currentUser } = useWorkspace();
  const [projects, setProjects] = useState<EngProject[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(() => new URLSearchParams(window.location.search).get('status') || 'all');
  const [disciplineFilter, setDisciplineFilter] = useState(() => new URLSearchParams(window.location.search).get('discipline') || 'all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [mineOnly, setMineOnly] = useState(() => new URLSearchParams(window.location.search).get('mine') === '1');
  const [taskModal, setTaskModal] = useState<{ title?: string } | null>(null);

  const load = useCallback(async () => {
    const [projectResult, taskResult] = await Promise.all([
      supabase.from('eng_projects').select('id,name,discipline').order('name'),
      supabase.from('program_tasks').select('*, program_project:program_projects!program_tasks_project_id_fkey(name), grant:grants!program_tasks_grant_fk(name)').order('due_date', { ascending: true, nullsFirst: false }),
    ]);
    setLoadError([taskResult.error && `Tasks could not be loaded: ${taskResult.error.message}`, projectResult.error && `Projects could not be loaded: ${projectResult.error.message}`].filter(Boolean).join(' '));
    if (!taskResult.error) { setTasks(taskResult.data ?? []); setHasLoaded(true); }
    if (!projectResult.error) setProjects(projectResult.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const consume = () => {
      const params = new URLSearchParams(window.location.search);
      setDisciplineFilter(params.get('discipline') || 'all');
      setStatusFilter(params.get('status') || 'all');
      setMineOnly(params.get('mine') === '1');
      const requested = new URLSearchParams(window.location.search).get('newTask');
      if (requested !== null) { setTaskModal({ title: requested }); window.history.replaceState({}, '', window.location.pathname); }
    };
    consume();
    window.addEventListener('popstate', consume);
    return () => window.removeEventListener('popstate', consume);
  }, [load]);

  useEffect(() => {
    const channel = supabase.channel('shared-program-tasks')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'program_tasks' }, () => void load())
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.error('Task subscription failed:', error);
      });
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 10000);
    return () => { window.clearInterval(poll); void supabase.removeChannel(channel); };
  }, [load]);

  const topTasks = useMemo(() => tasks.filter((task) => !task.parent_task_id), [tasks]);
  const legacyProjects = [...new Map(topTasks.flatMap((task) => task.project_id && task.program_project
    ? [[task.project_id, task.program_project.name] as const] : [])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const projectOptions = [
    { id: 'all', label: 'All projects' },
    { id: 'none', label: 'No project' },
    ...projects.map(({ id, name, discipline }) => ({ id, label: `${name} (${discipline})` })),
    ...legacyProjects.map(([id, name]) => ({ id: `program:${id}`, label: name })),
  ];
  const today = localTaskToday();
  const needle = query.trim().toLowerCase();
  const filtered = Boolean(needle) || statusFilter !== 'all' || disciplineFilter !== 'all' || projectFilter !== 'all' || mineOnly;
  const clearFilters = () => { setQuery(''); setStatusFilter('all'); setDisciplineFilter('all'); setProjectFilter('all'); setMineOnly(false); };
  const matchesStatus = (task: TaskRow, status: string) => {
    const open = task.status !== 'completed';
    switch (status) {
      case 'all': return true;
      case 'open': return open;
      case 'high_priority': return open && task.priority === 'high';
      case 'overdue': return open && Boolean(task.due_date && task.due_date < today);
      default: return task.status === status;
    }
  };
  const scopedTasks = topTasks.filter((task) => {
    const project = projects.find(({ id }) => id === task.eng_project_id);
    return (disciplineFilter === 'all' || project?.discipline === disciplineFilter)
      && (projectFilter === 'all' || (projectFilter === 'none' ? !task.eng_project_id && !task.project_id
        : task.eng_project_id === projectFilter || Boolean(task.project_id && `program:${task.project_id}` === projectFilter)))
      && (!mineOnly || assignedIds(task).includes(currentUser.id))
      && (!needle || [task.title, task.description, plainTaskNotes(task.notes), project?.name, task.program_project?.name, task.grant?.name]
        .some((value) => value?.toLowerCase().includes(needle)));
  });
  const count = (status: string) => hasLoaded ? scopedTasks.filter((task) => matchesStatus(task, status)).length : '—';
  const shownTasks = scopedTasks.filter((task) => matchesStatus(task, statusFilter));
  const metrics = [
    { id: 'open', label: 'Open', icon: Circle },
    { id: 'completed', label: 'Completed', icon: CheckCircle2 },
    { id: 'overdue', label: 'Overdue', icon: AlertCircle },
    { id: 'high_priority', label: 'High priority', icon: Flag },
  ];
  const statusViews = [
    { id: 'all', label: 'All' },
    ...Object.entries(TASK_STATUS).map(([id, label]) => ({ id, label: id === 'not_started' ? 'To do' : label })),
    { id: 'overdue', label: 'Overdue' },
  ];
  const selectedLabel = [...statusViews, ...metrics].find(({ id }) => id === statusFilter)?.label ?? 'All';
  const emptyTasks = <div className="flown-tasks-empty">
    <ListChecks aria-hidden="true" />
    <h3>{!hasLoaded ? 'Tasks unavailable' : filtered ? 'No tasks match these filters' : 'Nothing on your plate'}</h3>
    <p>{!hasLoaded ? 'Retry to load your workspace tasks.' : filtered ? 'Try another search, or clear the filters to see all tasks.' : 'Create a task to track the next step for a project, grant, or operation.'}</p>
    {!hasLoaded
      ? <button type="button" className="flown-tasks-clear" onClick={() => void load()}>Retry</button>
      : filtered ? <button type="button" className="flown-tasks-clear" onClick={clearFilters}>Clear filters</button>
        : <button type="button" className="flown-tasks-create" onClick={() => setTaskModal({})}><Plus aria-hidden="true" />Create task</button>}
  </div>;

  return (
    <main data-onboarding-target="tasks-workspace" className="flown-tasks min-w-0 flex-1 overflow-y-auto">
      <header className="flown-tasks-heading">
        <div>
          <h1>Tasks</h1>
          <p>Track what’s due, who owns it, and what needs attention.</p>
        </div>
        <button type="button" aria-label="New task" onClick={() => setTaskModal({})} className="flown-tasks-create"><Plus aria-hidden="true" /><span>New task</span></button>
      </header>

      <div className="flown-tasks-content">
        {(loadError || error) && <div role="alert" className="flown-tasks-error">{[loadError, error].filter(Boolean).map((message) => userFacingError(message)).join(' ')}</div>}
        <section className="flown-task-summary" aria-label="Task summary">
          {metrics.map(({ id, label, icon: Icon }) => <button key={id} type="button" disabled={!hasLoaded} data-metric={id}
            aria-pressed={statusFilter === id} title={id === 'high_priority' ? 'High-priority tasks that are still open' : undefined}
            onClick={() => setStatusFilter(statusFilter === id ? 'all' : id)}>
            <span><Icon aria-hidden="true" />{label}</span><strong>{count(id)}</strong>
          </button>)}
        </section>

        <nav className="flown-task-statuses" aria-label="Filter tasks by status">
          {statusViews.map(({ id, label }) => <button key={id} type="button" aria-pressed={statusFilter === id} onClick={() => setStatusFilter(id)}>{label}<span>{count(id)}</span></button>)}
        </nav>

        <div className="flown-tasks-toolbar">
          <label className="flown-task-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tasks…" aria-label="Search tasks" /></label>
          <Dropdown value={disciplineFilter} onChange={setDisciplineFilter} ariaLabel="Filter by discipline" className={`flown-tasks-dropdown${disciplineFilter !== 'all' ? ' is-active' : ''}`} options={disciplines} />
          <Dropdown value={projectFilter} onChange={setProjectFilter} ariaLabel="Filter by project" className={`flown-tasks-dropdown${projectFilter !== 'all' ? ' is-active' : ''}`} options={projectOptions} />
          <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((value) => !value)} className={`flown-tasks-filter ${mineOnly ? 'is-active' : ''}`}><UserRound aria-hidden="true" />Assigned to me{mineOnly && <X aria-hidden="true" />}</button>
          {filtered && <button type="button" onClick={clearFilters} className="flown-tasks-clear">Clear filters</button>}
        </div>

        <TasksViews tasks={shownTasks} allTasks={tasks} projects={projects} loading={loading} label={selectedLabel === 'All' ? 'All tasks' : `${selectedLabel} tasks`} onChanged={load} onError={setError} onPatched={(ids, changes) => { setError(''); setTasks((current) => current.map((task) => ids.includes(task.id) ? { ...task, ...changes } : task)); }} empty={emptyTasks} />
      </div>

      {taskModal && <TaskModal projects={projects} initialTitle={taskModal.title} onClose={() => setTaskModal(null)} onSaved={(created) => { setTaskModal(null); setTasks((current) => [created, ...current.filter((task) => task.id !== created.id)]); }} />}
    </main>
  );
};

const TaskModal: React.FC<{ projects: EngProject[]; initialTitle?: string; onClose: () => void; onSaved: (task: TaskRow) => void }> = ({ projects, initialTitle = '', onClose, onSaved }) => {
  const { currentUser } = useWorkspace();
  const [form, setForm] = useState({ title: initialTitle, eng_project_id: '', assigned_ids: [] as string[], priority: 'medium', due_date: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const save = async () => {
    if (!form.title.trim()) { setError('Task title is required.'); return; }
    setSaving(true);
    const { data, error: insertError } = await supabase.from('program_tasks').insert({ title: form.title.trim(), eng_project_id: form.eng_project_id || null, assigned_ids: form.assigned_ids, priority: form.priority, due_date: form.due_date || null, status: 'not_started', progress: 0, created_by: currentUser.id }).select('*').single();
    setSaving(false);
    if (insertError || !data) setError(insertError?.message || 'Could not create the task.'); else onSaved(data as TaskRow);
  };
  return (
    <Modal title="New task" onClose={onClose}>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{userFacingError(error)}</p>}
      <input autoFocus aria-label="Task title" value={form.title} onChange={set('title')} placeholder="Task title" className={input} />
      <div className="grid gap-3 sm:grid-cols-2">
        <CustomSelect value={form.eng_project_id} onChange={set('eng_project_id')} className={input} aria-label="Project"><option value="">No project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</CustomSelect>
        <AssignedField value={form.assigned_ids} onChange={(ids) => setForm((current) => ({ ...current, assigned_ids: ids }))} />
        <CustomSelect value={form.priority} onChange={set('priority')} className={input} aria-label="Priority"><option value="low">Low priority</option><option value="medium">Medium priority</option><option value="high">High priority</option></CustomSelect>
        <TaskDateField value={form.due_date || null} onChange={(date) => setForm((current) => ({ ...current, due_date: date || '' }))} />
      </div>
      <button type="button" disabled={saving} onClick={() => void save()} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Creating…' : 'Create task'}</button>
    </Modal>
  );
};
