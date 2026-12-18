import { useEffect, useState } from 'react';
import {
  Activity as ActivityIcon, ArrowRight, ChevronDown, ClipboardCheck, Cog, FileText, FlaskConical, FolderKanban, Gauge, ListChecks, Package, PenTool,
  Plus, ShieldAlert, UserCheck, Wrench, Factory, type LucideIcon,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { stockLevel } from '../inventory/inventoryModel';
import { Link, type Person } from './MakeRecords';
import { OPEN_PROJECT, makeHref, pretty, reference, SCHEMAS, text, type Row } from './makeModel';
import { describeAudit, mergeActivity, relativeTime, taskEvents, type ActivityEvent, type ActivityKind } from './makeActivity';
import { ActionLink, Avatar, Empty, Pill, PersonChip, Priority, StageTrack, dateLabel, formatCount, isOverdue, useCounts, type PersonLike } from './makeUi';

const today = () => new Date().toLocaleDateString('en-CA');
const head = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });
const OPEN_TASK = (query: ReturnType<typeof head>) => query.not('eng_project_id', 'is', null).neq('status', 'completed');

export const QUICK_ACTIONS: [string, string, LucideIcon][] = [
  ['projects', 'New project', FolderKanban], ['my-work', 'New engineering task', ListChecks], ['cad', 'Register CAD file', PenTool],
  ['parts', 'Create part', Package], ['work-orders', 'Create work order', ClipboardCheck], ['production', 'Plan production job', Factory],
  ['inspections', 'Record inspection', Gauge], ['test-results', 'Record test result', FlaskConical], ['ncrs', 'Open nonconformance report', ShieldAlert],
];

export function QuickActions() {
  return <details className="mk-pop mk-quick">
    <summary className="mk-button">Quick actions <ChevronDown size={14} aria-hidden /></summary>
    <div className="mk-pop-panel mk-menu" role="menu">{QUICK_ACTIONS.map(([target, label, Icon]) =>
      <a role="menuitem" key={target} href={`${makeHref(target)}?new=1`} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.currentTarget.closest('details')?.removeAttribute('open');
      }}><Icon size={15} aria-hidden />{label}</a>)}</div>
  </details>;
}

export function MakeDashboard({ me, people, canCreateProject }: { me: string; people: (Person & PersonLike)[]; canCreateProject: boolean }) {
  const summary = useCounts({
    projects: () => head('eng_projects').not('status', 'in', '(completed,archived,on_hold)'),
    onHold: () => head('eng_projects').eq('status', 'on_hold'),
    tasks: () => OPEN_TASK(head('program_tasks')),
    overdue: () => OPEN_TASK(head('program_tasks')).lt('due_date', today()),
    orders: () => head('make_work_orders').not('status', 'in', '(completed,cancelled)'),
    blocked: () => head('make_work_orders').eq('status', 'blocked'),
    quality: () => head('make_ncrs').neq('status', 'closed'),
    failed: () => head('make_inspections').eq('status', 'failed'),
  });
  const person = (id: string | null | undefined) => (id ? people.find(item => item.id === id) : undefined) as PersonLike | undefined;
  const c = summary.counts;
  const strip: { key: string; label: string; icon: LucideIcon; href: string; note: string; tone?: 'warn' | 'bad' }[] = [
    { key: 'projects', label: 'Active projects', icon: FolderKanban, href: '/make/projects', note: c.onHold == null ? 'On-hold count unavailable' : c.onHold ? `${c.onHold} on hold` : 'None on hold' },
    { key: 'tasks', label: 'Engineering tasks', icon: ListChecks, href: '/make/tasks', note: c.overdue == null ? 'Overdue count unavailable' : c.overdue ? `${c.overdue} overdue` : 'Nothing overdue', tone: c.overdue ? 'bad' : undefined },
    { key: 'orders', label: 'Active work orders', icon: ClipboardCheck, href: '/make/work-orders', note: c.blocked == null ? 'Blocked count unavailable' : c.blocked ? `${c.blocked} blocked` : 'None blocked', tone: c.blocked ? 'warn' : undefined },
    { key: 'quality', label: 'Open quality issues', icon: ShieldAlert, href: '/make/ncrs', note: c.failed == null ? 'Inspection count unavailable' : c.failed ? `${c.failed} failed inspection${c.failed === 1 ? '' : 's'}` : 'No failed inspections', tone: c.failed ? 'bad' : undefined },
  ];
  return <div className="mk-dash">
    <header className="mk-page-head">
      <div><h1>Engineering &amp; Manufacturing</h1><p>Design, develop, manufacture, and manage Flown’s technical operations.</p></div>
      <div className="mk-head-actions"><QuickActions />{canCreateProject && <ActionLink className="mk-primary" href="/make/projects?new=1"><Plus size={15} aria-hidden /> New Project</ActionLink>}</div>
    </header>
    {summary.error && <p role="alert" className="mk-error">{summary.error}</p>}
    <dl className="mk-summary" aria-busy={summary.loading}>{strip.map(({ key, label, icon: Icon, href, note, tone }) => <div key={key}>
      <dt><Icon size={15} aria-hidden /><Link href={href}>{label}</Link></dt>
      <dd><span className="mk-summary-value">{summary.loading ? '…' : formatCount(c[key])}</span><span className="mk-summary-note" data-tone={tone}>{summary.loading ? 'Loading' : note}</span></dd>
    </div>)}</dl>
    <div className="mk-dash-grid">
      <div className="mk-dash-main">
        <ActiveProjects person={person} canCreate={canCreateProject} />
        <MyWork me={me} />
        <RecentActivity person={person} />
      </div>
      <aside className="mk-dash-side" aria-label="Operations overview">
        <Overview title="Engineering" icon={PenTool} href="/make/cad" rows={[
          { key: 'reviews', label: 'Designs awaiting review', href: '/make/reviews', tone: 'warn', count: () => head('eng_reviews').neq('status', 'decided') },
          { key: 'tasks', label: 'Open engineering tasks', href: '/make/tasks', tone: 'info', count: () => OPEN_TASK(head('program_tasks')) },
          { key: 'prototypes', label: 'Active prototypes', href: '/make/prototypes', tone: 'info', count: () => head('make_products').in('stage', ['prototype', 'validation']).eq('status', 'active') },
          { key: 'approvals', label: 'Pending technical approvals', href: '/make/design-revisions', tone: 'warn', count: async () => {
            const [design, bom] = await Promise.all([head('make_design_revisions').eq('state', 'submitted'), head('make_bom_revisions').eq('state', 'submitted')]);
            return { count: design.count == null || bom.count == null ? null : design.count + bom.count, error: design.error ?? bom.error };
          } },
        ]} />
        <Overview title="Manufacturing" icon={Factory} href="/make/production" rows={[
          { key: 'jobs', label: 'Active production jobs', href: '/make/production', tone: 'info', count: () => head('make_jobs').in('status', ['ready', 'in_progress', 'paused', 'quality_inspection']) },
          { key: 'orders', label: 'Pending work orders', href: '/make/work-orders', tone: 'warn', count: () => head('make_work_orders').eq('status', 'open') },
          { key: 'stock', label: 'Inventory alerts', href: '/make/inventory', tone: 'bad', count: inventoryAlerts, note: 'Parts at or below their reorder threshold' },
          { key: 'purchases', label: 'Purchase requests awaiting approval', href: '/make/procurement', tone: 'warn', count: () => head('inventory_purchase_requests').eq('status', 'requested') },
        ]} />
        <Overview title="Quality & Testing" icon={Gauge} href="/make/quality" rows={[
          { key: 'pending', label: 'Inspections awaiting completion', href: '/make/inspections', tone: 'warn', count: () => head('make_inspections').eq('status', 'pending') },
          { key: 'failed', label: 'Failed inspections', href: '/make/inspections', tone: 'bad', count: () => head('make_inspections').eq('status', 'failed') },
          { key: 'ncrs', label: 'Open quality issues', href: '/make/ncrs', tone: 'bad', count: () => head('make_ncrs').neq('status', 'closed') },
          { key: 'tests', label: 'Tests awaiting results', href: '/make/testing', tone: 'warn', count: testsWithoutResults, note: 'Test plans with no recorded result' },
        ]} />
      </aside>
    </div>
  </div>;
}

/** Parts whose known stock is at or below their reorder threshold. Parts with no stock movements are unknown and are not counted. */
async function inventoryAlerts() {
  const parts = await supabase.from('inventory_parts').select('id,reorder_level').eq('active', true).limit(1000);
  if (parts.error) return { count: null, error: parts.error };
  const ids = ((parts.data ?? []) as Row[]).map(part => String(part.id));
  if (!ids.length) return { count: 0, error: null };
  const movements = await supabase.from('inventory_stock_movements').select('part_id,quantity_change').in('part_id', ids).limit(10000);
  if (movements.error) return { count: null, error: movements.error };
  const totals = new Map<string, number>();
  for (const move of (movements.data ?? []) as unknown as Row[]) totals.set(text(move.part_id), (totals.get(text(move.part_id)) ?? 0) + Number(move.quantity_change));
  const count = ((parts.data ?? []) as Row[]).filter(part => {
    const level = stockLevel(totals.has(String(part.id)) ? totals.get(String(part.id))! : null, part.reorder_level == null ? null : Number(part.reorder_level));
    return level === 'low' || level === 'out';
  }).length;
  return { count, error: null };
}

async function testsWithoutResults() {
  const [tests, results] = await Promise.all([
    supabase.from('make_tests').select('id').limit(1000), supabase.from('make_test_results').select('test_id').limit(5000),
  ]);
  if (tests.error || results.error) return { count: null, error: tests.error ?? results.error };
  const done = new Set(((results.data ?? []) as unknown as Row[]).map(row => text(row.test_id)));
  return { count: ((tests.data ?? []) as Row[]).filter(test => !done.has(String(test.id))).length, error: null };
}

type OverviewRow = { key: string; label: string; href: string; tone: 'info' | 'warn' | 'bad'; note?: string; count: () => PromiseLike<{ count: number | null; error: unknown }> };
function Overview({ title, icon: Icon, href, rows }: { title: string; icon: LucideIcon; href: string; rows: OverviewRow[] }) {
  const { counts, loading, error } = useCounts(Object.fromEntries(rows.map(row => [row.key, row.count])));
  const values = rows.map(row => counts[row.key]);
  const attention = rows.some(row => (row.tone === 'bad' || row.tone === 'warn') && (counts[row.key] ?? 0) > 0);
  const unknown = values.some(value => value == null);
  const state = loading ? 'loading' : attention ? 'attention' : unknown ? 'unknown' : 'clear';
  const stateLabel = { loading: 'Checking…', attention: 'Needs attention', unknown: 'Partly unavailable', clear: 'All clear' }[state];
  return <section className="mk-overview" aria-labelledby={`mk-ov-${title}`} data-state={state}>
    <header><h2 id={`mk-ov-${title}`}><Icon size={16} aria-hidden />{title}</h2><span className="mk-ov-state"><i aria-hidden />{stateLabel}</span></header>
    <ul>{rows.map(row => {
      const value = counts[row.key];
      return <li key={row.key} data-tone={value ? row.tone : 'zero'}>
        <Link href={row.href}><span className="mk-ov-label">{row.label}{row.note && <small>{row.note}</small>}</span>
          <span className="mk-ov-value">{loading ? '…' : formatCount(value)}</span></Link>
      </li>;
    })}</ul>
    {error && !loading && <p className="mk-error mk-small" role="alert">{error}</p>}
    <footer><Link href={href}>Open {title.toLowerCase()} <ArrowRight size={13} aria-hidden /></Link></footer>
  </section>;
}

function ActiveProjects({ person, canCreate }: { person: (id: string | null | undefined) => PersonLike | undefined; canCreate: boolean }) {
  const [state, setState] = useState<{ rows: Row[]; tasks: Record<string, number>; total: number; error: string; loading: boolean }>({ rows: [], tasks: {}, total: 0, error: '', loading: true });
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error, count } = await supabase.from('eng_projects').select('*', { count: 'exact' }).not('status', 'in', '(completed,archived,on_hold)')
        .order('updated_at', { ascending: false }).limit(6);
      if (!active) return;
      if (error) { setState({ rows: [], tasks: {}, total: 0, error: userFacingError(error), loading: false }); return; }
      const rows = ((data ?? []) as Row[]).filter(row => OPEN_PROJECT(row.status));
      let tasks: Record<string, number> = {};
      if (rows.length) {
        const open = await supabase.from('program_tasks').select('eng_project_id').in('eng_project_id', rows.map(row => String(row.id))).neq('status', 'completed').limit(5000);
        if (!open.error) for (const task of (open.data ?? []) as unknown as Row[]) tasks[text(task.eng_project_id)] = (tasks[text(task.eng_project_id)] ?? 0) + 1;
        else tasks = Object.fromEntries(rows.map(row => [String(row.id), -1]));
      }
      if (active) setState({ rows, tasks, total: count ?? rows.length, error: '', loading: false });
    })();
    return () => { active = false; };
  }, []);
  return <section className="mk-block" aria-labelledby="mk-projects-title">
    <div className="mk-block-head"><h2 id="mk-projects-title">Active projects</h2>
      {state.total > 0 && <Link href="/make/projects">All projects{state.total > state.rows.length ? ` (${state.total})` : ''} <ArrowRight size={13} aria-hidden /></Link>}</div>
    {state.error && <p role="alert" className="mk-error">{state.error}</p>}
    {state.loading ? <div className="mk-project-grid" aria-busy><div className="mk-skeleton" /><div className="mk-skeleton" /></div>
      : !state.error && (state.rows.length ? <ul className="mk-project-grid">{state.rows.map(row => <li key={row.id}>
        <ProjectCard row={row} owner={person(text(row.owner_id))} openTasks={state.tasks[String(row.id)]} /></li>)}</ul>
        : <Empty icon={FolderKanban} title="Your engineering workspace starts here." body="Create a project to organize designs, engineering tasks, prototypes, and production."
          action={canCreate ? <ActionLink className="mk-primary" href="/make/projects?new=1"><Plus size={15} aria-hidden /> New Project</ActionLink> : undefined} />)}
  </section>;
}

export function ProjectMark({ row, size = 'md' }: { row: Row; size?: 'md' | 'lg' }) {
  const Icon = ({ mechanical: Cog, electrical: Wrench, software: FileText, systems: FolderKanban } as Record<string, LucideIcon>)[text(row.discipline)] ?? FolderKanban;
  return <span className={`mk-mark mk-mark-${size}`} data-discipline={text(row.discipline) || 'none'} aria-hidden><Icon size={size === 'lg' ? 22 : 17} strokeWidth={1.6} /></span>;
}

export function ProjectCard({ row, owner, openTasks }: { row: Row; owner?: PersonLike; openTasks?: number }) {
  const href = makeHref('projects', String(row.id));
  const progress = row.make_progress == null || row.make_progress === '' ? null : Math.max(0, Math.min(100, Number(row.make_progress)));
  return <article className="mk-project-card">
    <div className="mk-project-top"><ProjectMark row={row} />
      <div className="mk-project-title"><h3><Link href={href}>{text(row.name) || 'Untitled project'}</Link></h3>
        <span className="mk-ref">{reference(row, SCHEMAS.projects)}{row.discipline ? ` · ${pretty(text(row.discipline))}` : ''}</span></div>
      <Pill value={row.status} section="projects" /></div>
    <p className="mk-project-desc">{text(row.description) || <span className="mk-muted">No description yet.</span>}</p>
    <div className="mk-project-stage"><span>{row.make_stage ? pretty(text(row.make_stage)) : 'Stage not set'}</span><StageTrack stage={row.make_stage} compact /></div>
    {progress !== null && <div className="mk-progress-row"><div className="mk-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Reported progress">
      <span style={{ transform: `scaleX(${progress / 100})` }} /></div><span>{progress}% complete</span></div>}
    <footer><PersonChip person={owner} empty="No owner" />
      <span className="mk-project-facts"><span>{openTasks == null ? '0 open tasks' : openTasks < 0 ? 'Tasks unavailable' : `${openTasks} open task${openTasks === 1 ? '' : 's'}`}</span>
        {row.updated_at && <span>Updated {relativeTime(text(row.updated_at))}</span>}</span></footer>
  </article>;
}

function MyWork({ me }: { me: string }) {
  const [scope, setScope] = useState<'assigned' | 'created' | 'following'>('assigned');
  const [state, setState] = useState<{ rows: Row[]; projects: Record<string, string>; error: string; loading: boolean }>({ rows: [], projects: {}, error: '', loading: true });
  useEffect(() => {
    let active = true;
    if (scope === 'following') { setState({ rows: [], projects: {}, error: '', loading: false }); return; }
    setState(current => ({ ...current, loading: true }));
    void (async () => {
      let request = supabase.from('program_tasks').select('id,title,status,priority,due_date,eng_project_id,assigned_ids,assignee_id').not('eng_project_id', 'is', null).neq('status', 'completed');
      request = scope === 'assigned' ? request.contains('assigned_ids', [me]) : request.eq('created_by', me);
      const { data, error } = await request.order('due_date', { ascending: true, nullsFirst: false }).limit(6);
      const rows = (data ?? []) as Row[];
      const ids = [...new Set(rows.map(row => text(row.eng_project_id)))];
      const names = ids.length ? await supabase.from('eng_projects').select('id,name').in('id', ids) : { data: [] };
      if (active) setState({ rows, projects: Object.fromEntries(((names.data ?? []) as Row[]).map(row => [String(row.id), text(row.name)])),
        error: error ? userFacingError(error) : '', loading: false });
    })();
    return () => { active = false; };
  }, [scope, me]);
  const empty = scope === 'assigned' ? ['No assigned tasks.', 'Tasks assigned to you will appear here.']
    : scope === 'created' ? ['No open tasks created by you.', 'Engineering tasks you create will appear here until they are done.']
      : ['Nothing followed yet.', 'Following isn’t available for engineering tasks yet. Your assigned and created tasks are in the other tabs.'];
  return <section className="mk-block" aria-labelledby="mk-mywork-title">
    <div className="mk-block-head"><h2 id="mk-mywork-title">My work</h2>
      <div className="mk-segment" role="tablist" aria-label="Whose tasks">{([['assigned', 'Assigned to me'], ['created', 'Created by me'], ['following', 'Following']] as const).map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={scope === key} onClick={() => setScope(key)}>{label}</button>)}</div>
      <Link href="/make/my-work">Open my work <ArrowRight size={13} aria-hidden /></Link></div>
    {state.error && <p role="alert" className="mk-error">{state.error}</p>}
    {state.loading ? <p className="mk-loading" role="status">Loading tasks…</p> : !state.error && (state.rows.length
      ? <ul className="mk-work-list" role="tabpanel">{state.rows.map(task => <li key={task.id}>
        <span className="mk-work-main"><Link href={makeHref('my-work', String(task.id))}>{text(task.title)}</Link>
          <span className="mk-work-project">{state.projects[text(task.eng_project_id)] ?? 'Engineering project'}</span></span>
        <Priority value={task.priority} />
        <span className={isOverdue(task.due_date, task.status) ? 'mk-due mk-late' : 'mk-due'}>{task.due_date ? dateLabel(task.due_date) : 'No date'}</span>
        <Pill value={task.status} />
      </li>)}</ul>
      : <Empty icon={UserCheck} title={empty[0]} body={empty[1]} />)}
  </section>;
}

const KIND_ICON: Record<ActivityKind, LucideIcon> = {
  project: FolderKanban, task: ListChecks, design: PenTool, order: ClipboardCheck, inspection: Gauge, document: FileText,
  test: FlaskConical, quality: ShieldAlert, stock: Package, other: ActivityIcon,
};
export function ActivityFeed({ events, person, compact = false }: { events: ActivityEvent[]; person: (id: string | null | undefined) => PersonLike | undefined; compact?: boolean }) {
  return <ol className={compact ? 'mk-feed mk-feed-compact' : 'mk-feed'}>{events.map(event => {
    const actor = person(event.actorId);
    const Icon = KIND_ICON[event.kind];
    return <li key={event.key} data-tone={event.tone}>
      <span className="mk-feed-who">{actor ? <Avatar person={actor} size={26} /> : <span className="mk-feed-icon"><Icon size={14} aria-hidden /></span>}</span>
      <p><strong>{actor?.name ?? (event.actorId ? 'Former member' : 'System')}</strong> {event.verb}{' '}
        {event.subject && (event.href ? <Link href={event.href}>{event.subject}</Link> : <span className="mk-feed-subject">{event.subject}</span>)}
        {event.detail && <span className="mk-feed-detail"> {event.detail}</span>}</p>
      <time dateTime={event.at} title={new Date(event.at).toLocaleString()}>{relativeTime(event.at)}</time>
    </li>;
  })}</ol>;
}

function RecentActivity({ person }: { person: (id: string | null | undefined) => PersonLike | undefined }) {
  const [state, setState] = useState<{ events: ActivityEvent[]; error: string; loading: boolean }>({ events: [], error: '', loading: true });
  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.from('make_audit').select('id,occurred_at,actor_id,source,record_id,action,label,before_row,after_row').order('occurred_at', { ascending: false }).limit(10),
      supabase.from('program_tasks').select('id,title,completed_at,assigned_ids,assignee_id').not('eng_project_id', 'is', null).not('completed_at', 'is', null)
        .order('completed_at', { ascending: false }).limit(5),
    ]).then(([audit, tasks]) => {
      if (!active) return;
      setState({ events: mergeActivity(((audit.data ?? []) as Row[]).map(describeAudit), taskEvents((tasks.data ?? []) as Row[])).slice(0, 10),
        error: audit.error ? userFacingError(audit.error, 'Activity could not be loaded.') : '', loading: false });
    });
    return () => { active = false; };
  }, []);
  const { events } = state;
  return <section className="mk-block" aria-labelledby="mk-activity-title">
    <div className="mk-block-head"><h2 id="mk-activity-title">Recent activity</h2><Link href="/make/activity">All activity <ArrowRight size={13} aria-hidden /></Link></div>
    {state.error && <p role="alert" className="mk-error">{state.error}</p>}
    {state.loading ? <p className="mk-loading" role="status">Loading activity…</p> : events.length ? <ActivityFeed events={events} person={person} />
      : !state.error && <Empty icon={ActivityIcon} title="No activity yet." body="Project, design, production and quality changes will be listed here as they happen." />}
  </section>;
}

