import { useEffect, useState, type ReactNode } from 'react';
import { navigate as navigateTo } from '../../lib/navigate';
import { ArrowLeft, ArrowRight, Boxes, CalendarDays, ClipboardCheck, ExternalLink, FileText, Flag, FlaskConical, FolderOpen, ListChecks, Pencil, Plus, Search, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { Collection, Link, RecordEditor, type Access, type Person } from './MakeRecords';
import { SCHEMAS, makeHref, pretty, reference, text, type Row } from './makeModel';
import { describeAudit, mergeActivity, relativeTime, taskEvents, type ActivityEvent } from './makeActivity';
import { ActivityFeed, ProjectCard, ProjectMark } from './MakeDashboard';
import { AvatarStack, TaskBoard, taskAssignees } from './MakeTasks';
import { Empty, Pill, PersonChip, Priority, StageTrack, dateLabel, isOverdue, type PersonLike } from './makeUi';

export const PROJECT_TABS = [['overview', 'Overview'], ['tasks', 'Tasks'], ['engineering', 'Engineering'], ['files', 'Files & Documents'],
  ['bom', 'BOM & Parts'], ['work-orders', 'Work Orders'], ['testing', 'Testing'], ['activity', 'Activity']] as const;
type Tab = typeof PROJECT_TABS[number][0];
const initialTab = (): Tab => {
  const value = new URLSearchParams(location.search).get('tab');
  return PROJECT_TABS.some(([key]) => key === value) ? value as Tab : 'overview';
};

type Data = { project: Row | null; tasks: Row[]; entries: Row[]; files: Row[]; documents: Row[]; error: string; loading: boolean };
export function ProjectWorkspace({ id, access, people, me }: { id: string; access: Access; people: (Person & PersonLike)[]; me: string }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [data, setData] = useState<Data>({ project: null, tasks: [], entries: [], files: [], documents: [], error: '', loading: true });
  const [editing, setEditing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.from('eng_projects').select('*').eq('id', id).maybeSingle(),
      supabase.from('program_tasks').select('id,title,status,priority,due_date,assignee_id,assigned_ids,completed_at,created_by').eq('eng_project_id', id).order('due_date', { ascending: true, nullsFirst: false }).limit(300),
      supabase.from('eng_project_entries').select('*').eq('project_id', id).order('created_at', { ascending: false }).limit(100),
      supabase.from('eng_project_files').select('id,name,kind,mime_type,uploaded_by,created_at').eq('project_id', id).order('created_at', { ascending: false }).limit(50),
      supabase.from('make_documents').select('id,name,kind,owner_id,created_at').eq('project_id', id).order('created_at', { ascending: false }).limit(50),
    ]).then(([project, tasks, entries, files, documents]) => {
      if (!active) return;
      const failure = project.error ?? tasks.error ?? entries.error ?? files.error ?? documents.error;
      setData({ project: (project.data ?? null) as Row | null, tasks: (tasks.data ?? []) as Row[], entries: (entries.data ?? []) as Row[],
        files: (files.data ?? []) as Row[], documents: (documents.data ?? []) as Row[], error: failure ? userFacingError(failure) : '', loading: false });
    });
    return () => { active = false; };
  }, [id, refresh]);
  const choose = (next: Tab) => {
    setTab(next);
    const url = new URL(location.href);
    if (next === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', next);
    history.replaceState(history.state, '', `${url.pathname}${url.search}`);
  };
  const person = (value: unknown) => people.find(item => item.id === text(value)) as PersonLike | undefined;
  const { project } = data;
  if (data.loading) return <p role="status" className="mk-loading">Loading project…</p>;
  if (!project) return <div className="mk-stack">{data.error ? <p role="alert" className="mk-error">{data.error}</p>
    : <Empty icon={FolderOpen} title="This project isn’t available." body="It may have been removed, or you may not have access to it." action={<Link href="/make/projects">Back to projects</Link>} />}</div>;
  const team = [...new Set([text(project.owner_id), ...data.tasks.flatMap(taskAssignees)].filter(Boolean))];
  const openTasks = data.tasks.filter(task => task.status !== 'completed');
  return <div className="mk-project">
    <Link href="/make/projects"><span className="mk-back"><ArrowLeft size={14} aria-hidden /> Projects</span></Link>
    <header className="mk-project-head">
      <ProjectMark row={project} size="lg" />
      <div className="mk-project-ident">
        <p className="mk-ref">{reference(project, SCHEMAS.projects)}{project.discipline ? ` · ${pretty(text(project.discipline))}` : ''}</p>
        <h1>{text(project.name)}</h1>
        {project.description ? <p className="mk-project-lede">{text(project.description)}</p> : <p className="mk-project-lede mk-muted">No description yet.</p>}
      </div>
      <div className="mk-head-actions"><Pill value={project.status} section="projects" />
        {access.project && <button type="button" className="mk-button" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden /> Edit project</button>}</div>
    </header>
    <dl className="mk-project-meta">
      <div><dt>Owner</dt><dd><PersonChip person={person(project.owner_id)} empty="No owner" /></dd></div>
      <div><dt>Team</dt><dd>{team.length ? <AvatarStack ids={team} person={value => person(value)} max={5} /> : <span className="mk-muted">No one assigned</span>}</dd></div>
      <div><dt>Created</dt><dd>{dateLabel(project.created_at) || '—'}</dd></div>
      <div><dt>Last updated</dt><dd>{project.updated_at ? relativeTime(text(project.updated_at)) : '—'}</dd></div>
    </dl>
    {editing && <RecordEditor schema={SCHEMAS.projects} row={project} people={people} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setRefresh(value => value + 1); }} />}
    {data.error && <p role="alert" className="mk-error">{data.error}</p>}
    <nav className="mk-tabbar" aria-label="Project sections"><div role="tablist">{PROJECT_TABS.map(([key, label]) =>
      <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => choose(key)}>{label}
        {key === 'tasks' && openTasks.length > 0 && <span className="mk-count">{openTasks.length}</span>}</button>)}</div></nav>
    <div role="tabpanel" className="mk-tabpanel">
      {tab === 'overview' && <Overview project={project} data={data} team={team} person={person} onTab={choose} />}
      {tab === 'tasks' && <TaskBoard me={me} people={people} access={access} mode="project" projectId={id} />}
      {tab === 'engineering' && <div className="mk-stack-lg">
        <SubSection title="Products and prototypes" note="Each product carries its design revisions, assemblies and bills of materials."><Collection section="products" parent={{ project_id: id }} access={access} people={people} me={me} /></SubSection>
        <SubSection title="CAD files"><Collection section="cad" parent={{ project_id: id }} access={access} people={people} me={me} /></SubSection>
        <SubSection title="Engineering drawings"><Collection section="drawings" parent={{ project_id: id }} access={access} people={people} me={me} /></SubSection>
      </div>}
      {tab === 'files' && <div className="mk-stack-lg">
        <Link href={`${makeHref('projects', id)}/history`}><span className="mk-callout"><FolderOpen size={18} aria-hidden />
          <span><strong>Project uploads, log and review requests</strong><span>Upload files, post updates and milestones, and request design reviews.</span></span><ArrowRight size={15} aria-hidden /></span></Link>
        <SubSection title="Controlled documents"><Collection section="files" parent={{ project_id: id }} access={access} people={people} me={me} /></SubSection>
      </div>}
      {tab === 'bom' && <ProjectBoms projectId={id} />}
      {tab === 'work-orders' && <Collection section="work-orders" parent={{ project_id: id }} access={access} people={people} me={me} />}
      {tab === 'testing' && <div className="mk-stack-lg">
        <SubSection title="Test plans"><Collection section="testing" parent={{ project_id: id }} access={access} people={people} me={me} /></SubSection>
        <SubSection title="Nonconformance reports"><Collection section="ncrs" parent={{ project_id: id }} access={access} people={people} me={me} /></SubSection>
      </div>}
      {tab === 'activity' && <ProjectActivity id={id} data={data} person={person} />}
    </div>
  </div>;
}

function SubSection({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="mk-subsection"><header><h2>{title}</h2>{note && <p className="mk-muted">{note}</p>}</header>{children}</section>;
}

function Overview({ project, data, team, person, onTab }: { project: Row; data: Data; team: string[]; person: (id: unknown) => PersonLike | undefined; onTab: (tab: Tab) => void }) {
  const progress = project.make_progress == null || project.make_progress === '' ? null : Math.max(0, Math.min(100, Number(project.make_progress)));
  const milestones = data.entries.filter(entry => entry.kind === 'milestone');
  const open = data.tasks.filter(task => task.status !== 'completed');
  const done = data.tasks.length - open.length;
  const files = [...data.documents.map(doc => ({ key: `d${doc.id}`, name: text(doc.name), kind: pretty(text(doc.kind)), at: text(doc.created_at), href: makeHref('files', String(doc.id)) })),
    ...data.files.map(file => ({ key: `f${file.id}`, name: text(file.name), kind: pretty(text(file.kind)), at: text(file.created_at), href: `${makeHref('projects', text(project.id))}/history` }))]
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  const facts: [string, ReactNode][] = [
    ['Discipline', project.discipline ? pretty(text(project.discipline)) : '—'], ['Priority', <Priority key="p" value={project.make_priority} />],
    ['Start date', dateLabel(project.start_date) || '—'], ['Target date', dateLabel(project.target_date) || '—'],
    ['Budget', project.make_budget == null ? '—' : Number(project.make_budget).toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })],
    ['Tasks', data.tasks.length ? `${done} of ${data.tasks.length} done` : 'None yet'],
  ];
  return <div className="mk-po-grid">
    <div className="mk-stack-lg">
      <section className="mk-card"><h2>Development stage</h2>
        <p className="mk-stage-now">{project.make_stage ? pretty(text(project.make_stage)) : 'Stage not set'}</p>
        <StageTrack stage={project.make_stage} />
        {progress !== null && <div className="mk-progress mk-progress-lg" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Reported progress">
          <span style={{ transform: `scaleX(${progress / 100})` }} /><em>{progress}% reported complete</em></div>}
      </section>
      <section className="mk-card"><h2>Summary</h2><dl className="mk-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      <section className="mk-card"><div className="mk-block-head"><h2>Outstanding tasks</h2>{open.length > 0 && <button type="button" className="mk-text-button" onClick={() => onTab('tasks')}>All tasks <ArrowRight size={13} aria-hidden /></button>}</div>
        {open.length ? <ul className="mk-work-list">{open.slice(0, 6).map(task => <li key={task.id}>
          <span className="mk-work-main"><Link href={makeHref('my-work', String(task.id))}>{text(task.title)}</Link></span>
          <Priority value={task.priority} /><span className={isOverdue(task.due_date, task.status) ? 'mk-due mk-late' : 'mk-due'}>{task.due_date ? dateLabel(task.due_date) : 'No date'}</span><Pill value={task.status} />
        </li>)}</ul> : <Empty icon={ListChecks} title={data.tasks.length ? 'Every task is done.' : 'No tasks yet.'} body={data.tasks.length ? 'Completed tasks are in the Tasks tab.' : 'Break this project into tasks from the Tasks tab.'} />}
      </section>
      <section className="mk-card"><h2>Milestones</h2>
        {milestones.length ? <ol className="mk-milestones">{milestones.slice(0, 8).map(entry => <li key={entry.id}><Flag size={14} aria-hidden />
          <div><p>{text(entry.body)}</p><span className="mk-muted"><time dateTime={text(entry.created_at)}>{dateLabel(entry.created_at)}</time> · {person(entry.author_id)?.name ?? 'Former member'}</span></div></li>)}</ol>
          : <Empty icon={Flag} title="No milestones logged." body="Post a milestone from the project log to record it here." action={<Link href={`${makeHref('projects', text(project.id))}/history`}>Open project log</Link>} />}
      </section>
    </div>
    <div className="mk-stack-lg">
      <section className="mk-card"><h2><Users size={15} aria-hidden /> Team</h2>
        {team.length ? <ul className="mk-team">{team.map(id => <li key={id}><PersonChip person={person(id) ?? { id, name: 'Former member' }} />
          <span className="mk-muted">{id === text(project.owner_id) ? 'Owner' : (count => `${count} open task${count === 1 ? '' : 's'}`)(data.tasks.filter(task => taskAssignees(task).includes(id) && task.status !== 'completed').length)}</span></li>)}</ul>
          : <Empty icon={Users} title="No team yet." body="The owner and anyone assigned a task appear here." />}
      </section>
      <section className="mk-card"><div className="mk-block-head"><h2><FileText size={15} aria-hidden /> Project files</h2>{files.length > 0 && <button type="button" className="mk-text-button" onClick={() => onTab('files')}>All files <ArrowRight size={13} aria-hidden /></button>}</div>
        {files.length ? <ul className="mk-file-list">{files.map(file => <li key={file.key}><FileText size={15} aria-hidden /><Link href={file.href}>{file.name}</Link><span className="mk-muted">{file.kind} · {dateLabel(file.at)}</span></li>)}</ul>
          : <Empty icon={FolderOpen} title="No files yet." body="CAD, drawings and documents linked to this project appear here." />}
      </section>
      <section className="mk-card"><div className="mk-block-head"><h2>Recent activity</h2><button type="button" className="mk-text-button" onClick={() => onTab('activity')}>All activity <ArrowRight size={13} aria-hidden /></button></div>
        <ProjectActivity id={text(project.id)} data={data} person={person} compact /></section>
      <section className="mk-card mk-shortcuts"><h2>Jump to</h2><ul>
        {([['engineering', 'Products and CAD', Boxes], ['bom', 'Bills of materials', Boxes], ['work-orders', 'Work orders', ClipboardCheck], ['testing', 'Tests and NCRs', FlaskConical]] as const).map(([key, label, Icon]) =>
          <li key={key}><button type="button" className="mk-text-button" onClick={() => onTab(key)}><Icon size={14} aria-hidden />{label}</button></li>)}
        <li><Link href={`${makeHref('projects', text(project.id))}/history`}><span className="mk-inline"><CalendarDays size={14} aria-hidden />Project log and reviews <ExternalLink size={12} aria-hidden /></span></Link></li>
      </ul></section>
    </div>
  </div>;
}

function ProjectActivity({ id, data, person, compact = false }: { id: string; data: Data; person: (id: unknown) => PersonLike | undefined; compact?: boolean }) {
  const [state, setState] = useState<{ events: ActivityEvent[]; error: string; loading: boolean }>({ events: [], error: '', loading: true });
  useEffect(() => {
    let active = true;
    void supabase.from('make_audit').select('id,occurred_at,actor_id,source,record_id,action,label,before_row,after_row').eq('record_id', id)
      .order('occurred_at', { ascending: false }).limit(compact ? 6 : 50).then(({ data: audit, error }) => {
        if (!active) return;
        const entries: ActivityEvent[] = data.entries.map(entry => ({ key: `e${entry.id}`, at: text(entry.created_at), actorId: text(entry.author_id) || null, kind: 'project',
          verb: entry.kind === 'milestone' ? 'logged a milestone' : entry.kind === 'decision' ? 'recorded a decision' : entry.kind === 'issue' ? 'raised an issue' : 'posted an update',
          subject: '', detail: `“${text(entry.body).slice(0, 110)}${text(entry.body).length > 110 ? '…' : ''}”`, href: null }));
        const uploads: ActivityEvent[] = data.files.map(file => ({ key: `f${file.id}`, at: text(file.created_at), actorId: text(file.uploaded_by) || null, kind: 'document',
          verb: 'uploaded', subject: text(file.name), detail: '', href: `${makeHref('projects', id)}/history` }));
        setState({ events: mergeActivity(((audit ?? []) as Row[]).map(describeAudit), entries, uploads, taskEvents(data.tasks)).slice(0, compact ? 6 : 60),
          error: error ? userFacingError(error) : '', loading: false });
      });
    return () => { active = false; };
  }, [id, data, compact]);
  if (state.loading) return <p role="status" className="mk-loading">Loading activity…</p>;
  return <>{state.error && <p role="alert" className="mk-error">{state.error}</p>}
    {state.events.length ? <ActivityFeed events={state.events} person={value => person(value)} compact={compact} />
      : <Empty icon={CalendarDays} title="No activity yet." body="Changes, uploads, updates and completed tasks for this project appear here." />}</>;
}

/** BOMs belong to products, so a project's BOMs are those of its products. */
function ProjectBoms({ projectId }: { projectId: string }) {
  const [state, setState] = useState<{ products: Row[]; boms: Row[]; error: string; loading: boolean }>({ products: [], boms: [], error: '', loading: true });
  useEffect(() => {
    let active = true;
    void (async () => {
      const products = await supabase.from('make_products').select('id,name,stage').eq('project_id', projectId).limit(200);
      const ids = ((products.data ?? []) as Row[]).map(row => String(row.id));
      const boms = ids.length ? await supabase.from('make_boms').select('id,name,product_id,created_at').in('product_id', ids).order('created_at', { ascending: false }).limit(200) : { data: [], error: null };
      if (active) setState({ products: (products.data ?? []) as Row[], boms: (boms.data ?? []) as Row[], error: products.error || boms.error ? userFacingError(products.error ?? boms.error) : '', loading: false });
    })();
    return () => { active = false; };
  }, [projectId]);
  if (state.loading) return <p role="status" className="mk-loading">Loading bills of materials…</p>;
  const productName = (id: unknown) => text(state.products.find(product => String(product.id) === text(id))?.name) || 'Product';
  return <div className="mk-stack">{state.error && <p role="alert" className="mk-error">{state.error}</p>}
    {state.boms.length ? <div className="mk-table-scroll"><table className="mk-table"><thead><tr><th>Bill of materials</th><th>Product</th><th>Created</th></tr></thead>
      <tbody>{state.boms.map(bom => <tr key={bom.id}><th scope="row"><Link href={makeHref('bom', String(bom.id))}>{text(bom.name)}</Link></th>
        <td data-label="Product"><Link href={makeHref('products', text(bom.product_id))}>{productName(bom.product_id)}</Link></td><td data-label="Created">{dateLabel(bom.created_at)}</td></tr>)}</tbody></table></div>
      : !state.error && <Empty icon={Boxes} title={state.products.length ? 'No bills of materials yet.' : 'Add a product first.'}
        body={state.products.length ? 'Create a BOM on one of this project’s products to list its parts and quantities.' : 'BOMs belong to products. Create a product in the Engineering tab, then add its BOM.'}
        action={<Link href={state.products.length ? '/make/bom?new=1' : '/make/products?new=1'}>{state.products.length ? 'New bill of materials' : 'New product'}</Link>} />}
    <p className="mk-muted">Part costs, stock and shortages are calculated on each approved BOM revision.</p>
  </div>;
}

const PROJECT_FILTERS = [['open', 'Open'], ['active', 'Active'], ['planning', 'Planning'], ['in_review', 'In review'], ['on_hold', 'On hold'], ['completed', 'Completed'], ['archived', 'Archived'], ['all', 'All']] as const;
/** All engineering projects as cards, with the same counts and facts as the dashboard. */
export function ProjectsPage({ access, people, startNew }: { access: Access; people: (Person & PersonLike)[]; startNew: boolean }) {
  const [filter, setFilter] = useState<string>('open');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(startNew);
  const [state, setState] = useState<{ rows: Row[]; tasks: Record<string, number>; error: string; loading: boolean }>({ rows: [], tasks: {}, error: '', loading: true });
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      let request = supabase.from('eng_projects').select('*');
      if (filter === 'open') request = request.not('status', 'in', '(completed,archived)');
      else if (filter !== 'all') request = request.eq('status', filter);
      if (query.trim()) request = request.ilike('name', `%${query.trim()}%`);
      const { data, error } = await request.order('updated_at', { ascending: false }).limit(60);
      const rows = (data ?? []) as Row[];
      const tasks: Record<string, number> = {};
      if (rows.length) {
        const open = await supabase.from('program_tasks').select('eng_project_id').in('eng_project_id', rows.map(row => String(row.id))).neq('status', 'completed').limit(5000);
        for (const task of (open.data ?? []) as unknown as Row[]) tasks[text(task.eng_project_id)] = (tasks[text(task.eng_project_id)] ?? 0) + 1;
        if (open.error) rows.forEach(row => { tasks[String(row.id)] = -1; });
      }
      if (active) setState({ rows, tasks, error: error ? userFacingError(error) : '', loading: false });
    }, 140);
    return () => { active = false; clearTimeout(timer); };
  }, [filter, query]);
  const person = (id: unknown) => people.find(item => item.id === text(id)) as PersonLike | undefined;
  return <div className="mk-stack">
    <div className="mk-toolbar mk-toolbar-split">
      <div className="mk-toolbar"><div className="mk-segment" role="group" aria-label="Project status">{PROJECT_FILTERS.map(([key, label]) =>
        <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
        <span className="mk-field-search"><Search size={14} aria-hidden /><input type="search" aria-label="Search projects" placeholder="Search projects" value={query} onChange={event => setQuery(event.target.value)} /></span></div>
      {access.project && <button type="button" className="mk-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New project</button>}
    </div>
    {creating && <RecordEditor schema={SCHEMAS.projects} people={people} onClose={() => setCreating(false)} onSaved={row => { setCreating(false); navigateTo(makeHref('projects', String(row.id))); }} />}
    {state.error && <p role="alert" className="mk-error">{state.error}</p>}
    {state.loading ? <p className="mk-loading" role="status">Loading projects…</p> : !state.error && (state.rows.length
      ? <ul className="mk-project-grid mk-project-grid-wide">{state.rows.map(row => <li key={row.id}><ProjectCard row={row} owner={person(row.owner_id)} openTasks={state.tasks[String(row.id)]} /></li>)}</ul>
      : query || filter !== 'open' ? <Empty icon={FolderOpen} title="No projects match." body="Change the status or search to see more projects." />
        : <Empty icon={FolderOpen} title="Your engineering workspace starts here." body="Create a project to organize designs, engineering tasks, prototypes, and production."
          action={access.project ? <button type="button" className="mk-primary" onClick={() => setCreating(true)}>New project</button> : undefined} />)}
  </div>;
}
