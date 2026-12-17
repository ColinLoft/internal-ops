import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { Bell, ChevronDown, Plus, Search, Wrench } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { isMissingSchema } from '../../lib/appReadiness';
import { useFieldOperationLinks } from '../navigation/AppLocalNav';
import { ChoiceField, Collection, Link, auditSchema, download, rowQuery, type Access, type Person } from './MakeRecords';
import { PrintExport } from './PrintExport';
import { AREAS, GROUPS, PAGES, ROLES, VIEWS, csv, makeHref, pretty, rowTitle, text, type Row } from './makeModel';
import './make.css';

const Inventory = lazy(() => import('../inventory/InventoryPage').then(module => ({ default: module.InventoryPage })));
const Reviews = lazy(() => import('../engineering/ReviewPage').then(module => ({ default: module.ReviewPage })));
const ProjectHistory = lazy(() => import('../engineering/ProjectDetail').then(module => ({ default: module.ProjectDetail })));

const quick = [['projects','New project'],['parts','Create part'],['cad','Register CAD file'],['work-orders','Create work order'],
  ['inventory','Add inventory'],['my-work','Create engineering task'],['reviews','Start design review'],['test-results','Record test result']] as const;
const stats = [['projects','Active projects','projects'],['tasks','Open engineering tasks','my-work'],['stock','Parts in stock','inventory'],
  ['jobs','Active work orders','work-orders'],['reviews','Pending design reviews','reviews'],['quality','Open quality issues','quality']] as const;
const tabs: Record<string, [string,string][]> = {
  cad:[['cad','CAD files'],['drawings','Drawings'],['assemblies','Assemblies'],['design-revisions','Design revisions']],
  products:[['products','Products'],['assemblies','Assemblies'],['design-revisions','Revisions']],
  software:[['software','Projects'],['releases','Releases']],
  bom:[['bom','Bills of materials'],['bom-revisions','Revisions']],
  machines:[['machines','Machines'],['maintenance','Maintenance']],
  testing:[['testing','Test plans'],['test-results','Results']],
  quality:[['quality','Quality queue'],['inspections','Inspections'],['ncrs','Nonconformance']],
  procurement:[['procurement','Purchase requests'],['suppliers','Suppliers']],
  reviews:[['reviews','Project reviews'],['design-revisions','Design revisions'],['bom-revisions','BOM revisions']],
};
const extraTitles: Record<string,string> = {
  assemblies:'Assemblies', drawings:'Engineering Drawings', 'design-revisions':'Design Revisions',
  'bom-revisions':'BOM Revisions','bom-lines':'BOM Lines', maintenance:'Maintenance Records',
  suppliers:'Suppliers', releases:'Software Releases', 'test-results':'Test Results', versions:'File Versions', access:'Manage Make Access',
};
const descriptions: Record<string,string> = {
  projects:'Track engineering work from concept through delivery.', products:'Connect product requirements, components, design revisions, and builds.',
  cad:'Mechanical designs, assemblies, drawings, and controlled design revisions.',
  electrical:'Register schematics, board designs, and manufacturing packages.',
  software:'Track GitHub repositories, release commits, and hardware compatibility.',
  production:'Track builds against a fixed, approved bill of materials.',
  bom:'Define assembly contents and release immutable revisions for production.',
  inspection:'Record human inspection results; results do not release a design.',
  files:'Link existing files and track technical revisions without duplicating storage.',
  reviews:'Request a review from a project’s files and review submitted revisions here.',
  reports:'Filter and export engineering, production, testing, and quality records.',
};

function useAccess(profileId: string) {
  const [state,setState] = useState<{ access: Access; loading: boolean; error: string; preview: boolean }>({ access:{}, loading:true, error:'', preview:false });
  useEffect(() => {
    let active = true;
    void Promise.all(AREAS.map(area => supabase.rpc('make_access',{ p_area:area }))).then(results => {
      if (!active) return;
      const error = results.find(result => result.error)?.error;
      const preview = isMissingSchema(error ?? null);
      setState({ access:Object.fromEntries(AREAS.map((area,index) => [area,results[index].data === true])), loading:false, preview,
        error:error && !preview ? userFacingError(error,'Make permissions could not be loaded. Refresh to try again.') : '' });
    });
    return () => { active = false; };
  }, [profileId]);
  return state;
}

export default function MakeWorkspace({ routePath }: { routePath: string }) {
  const { currentUser, users } = useWorkspace();
  const { access, loading, error, preview } = useAccess(currentUser.id);
  const fieldLinks = useFieldOperationLinks();
  const showNav = access.read || preview;
  const fieldGroup = (mobile: boolean) => !!fieldLinks.length && <details open={mobile ? undefined : true}>
    <summary>Field operations{!mobile && <ChevronDown size={14} aria-hidden />}</summary>
    {fieldLinks.map(({ href,label }) => mobile ? <Link key={href} href={href}>{label}</Link> : <div key={href}><Link href={href}>{label}</Link></div>)}
  </details>;
  const [, , section = '', id, sub] = routePath.replace(/\/+$/,'').split('/');
  const title = PAGES.find(([key]) => key === section)?.[1] ?? extraTitles[section] ?? 'Page not found';
  const [notice,setNotice] = useState('');
  const [newForm,setNewForm] = useState(false);
  useEffect(() => {
    const sync = () => setNewForm(new URLSearchParams(location.search).get('new') === '1');
    sync();
    window.addEventListener('popstate',sync);
    setNotice('');
    return () => window.removeEventListener('popstate',sync);
  }, [routePath]);
  const people = users.filter(user => user.accountStatus === 'active' && user.systemRole !== 'guest');
  const internalName = tabs[section] ? section : Object.keys(tabs).find(key => tabs[key].some(([view]) => view === section));
  const works = section && (title !== 'Page not found');
  const collection = (name = section) => <Collection key={`${name}:${id}:${newForm}`} section={name} recordId={id} access={access} people={people} me={currentUser.id} startNew={newForm} />;
  function content() {
    if (!section) return <Dashboard me={currentUser.id} />;
    if (section === 'activity') return <Activity />;
    if (section === 'inventory' || section === 'procurement') return <Inventory key={section} initialTab={section === 'procurement' ? 'purchases' : 'parts'}
      makeAccess={{ design: !!access.design, stock: !!access.stock, buy: !!access.buy, profileId:currentUser.id }} />;
    if (section === 'reviews') return <Reviews reviewId={id || null} makeRelease={!!access.release} />;
    if (section === 'projects' && id && sub === 'history') return <ProjectHistory key={id} projectId={id}
      makeAccess={{ project:!!access.project, files:!!access.files, design:!!access.design }} />;
    if (section === 'quality') return <div className="mk-dashboard"><section className="mk-panel"><h2>Inspection records</h2><Peek section="inspections" filters={{ status:'failed' }} /><Link href="/make/inspections">All inspections</Link></section>
      <section className="mk-panel"><h2>Nonconformance reports</h2><Peek section="ncrs" exclude={['status','closed']} /><Link href="/make/ncrs">All nonconformance reports</Link></section></div>;
    if (section === 'reports') return <Reports people={people} />;
    if (section === 'assistant') return <EngineeringSearch />;
    if (section === 'access' && access.admin) return <Roles people={people} onNotice={setNotice} />;
    if (VIEWS[section]) return collection();
    return <p>{works ? 'This page is not available with your current permissions.' : 'No Make page exists at this address.'}</p>;
  }
  return <div className="make-workspace">
    {showNav && <aside className="mk-sidebar"><nav aria-label="Make navigation">
      <div className="mk-brand"><Wrench size={17} aria-hidden /> <Link href="/make">Make</Link></div>
      {!preview && GROUPS.map(([group,items]) => <details key={group} open={group === 'Overview' || [...items].some(([key]) => key === section || key === internalName)}>
        <summary>{group}<ChevronDown size={14} aria-hidden /></summary>
        {items.map(([key,label]) => <div key={key} className={key === section || (!!key && key === internalName) ? 'mk-selected' : undefined}><Link href={makeHref(key)}>{label}</Link></div>)}
      </details>)}
      {fieldGroup(false)}
      {access.admin && <div className="mk-access-link"><Link href="/make/access">Manage access</Link></div>}
    </nav></aside>}
    <main className="mk-main">
      {showNav && <details key={section} className="mk-mobile-nav"><summary>Make navigation <ChevronDown size={15} aria-hidden /></summary>
        {!preview && GROUPS.map(([group,items]) => <details key={group} open={[...items].some(([key]) => key === section)}><summary>{group}</summary>{items.map(([key,label]) => <Link key={key} href={makeHref(key)}>{label}</Link>)}</details>)}
        {fieldGroup(true)}
        {access.admin && <Link href="/make/access">Manage access</Link>}</details>}
      {access.read && <><header className="mk-top"><GlobalSearch /><Notifications me={currentUser.id} />
          <details className="mk-pop"><summary className="mk-primary"><Plus size={16} aria-hidden /> Quick actions</summary>
            <div className="mk-pop-panel">{quick.map(([target,label]) => <Link key={target} href={`${makeHref(target)}?new=1`}>{label}</Link>)}</div>
          </details></header></>}
      <div className="mk-content">
        <div className="mk-heading"><div><h1>{section ? title : 'Make'}</h1>
          <p>{section ? descriptions[section] : 'Design, develop, build, and manage everything Flown creates.'}</p></div></div>
        {notice && <p role="status">{notice}</p>}
        {loading ? <p role="status">Loading Make permissions…</p> : preview ? <MakePreview links={fieldLinks} admin={currentUser.systemRole === 'admin'} />
          : error ? <p role="alert" className="mk-error">{error}</p>
          : !access.read ? <p>Make is available to active Flown staff.</p> : <>
            {internalName && !id && <nav className="mk-tabs" aria-label={`${title} views`}>{tabs[internalName].map(([key,label]) =>
              <span className={key === section ? 'mk-selected' : ''} key={key}><Link href={makeHref(key)}>{label}</Link></span>)}</nav>}
            <Suspense fallback={<p role="status">Loading page…</p>}>{content()}</Suspense>
          </>}
      </div>
    </main>
  </div>;
}

function MakePreview({ links, admin }: { links: { href: string; label: string }[]; admin: boolean }) {
  return <section className="mk-panel mk-preview" aria-labelledby="mk-preview-title">
    <h2 id="mk-preview-title">Make is in preview</h2>
    <p>Projects, parts, work orders and the other Make records aren’t switched on for this workspace yet.
      {links.length ? ' Field operations already work, so you can carry on there:' : ' An administrator will let you know when it’s ready.'}</p>
    {!!links.length && <ul>{links.map(({ href,label }) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul>}
    {admin && <p className="mk-muted">Admin note: this needs the Make database update (<code>20261217140000_flown_make.sql</code>). See the admin handoff before applying it.</p>}
  </section>;
}

function Dashboard({ me }: { me: string }) {
  const [data,setData] = useState<Record<string,number> | null>(null);
  const [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    void supabase.rpc('make_dashboard').then(({ data,error }) => {
      if (!active) return;
      if (error) setError(userFacingError(error,'Dashboard counts are unavailable.'));
      else setData(data);
    });
    return () => { active = false; };
  }, []);
  const today = new Date().toLocaleDateString('en-CA');
  return <div className="mk-stack">
    {error && <p role="alert" className="mk-error">{error}</p>}
    {!data && !error && <p role="status">Loading dashboard counts…</p>}
    <dl className="mk-stats">{stats.map(([key,label,path]) => <div key={key}><dt><Link href={makeHref(path)}>{label}</Link></dt>
      <dd>{typeof data?.[key] === 'number' ? data[key].toLocaleString() : '—'}</dd></div>)}</dl>
    <div className="mk-dashboard">
      <div className="mk-stack">
        <section className="mk-panel"><div className="mk-heading"><h2>Needs attention</h2><Link href="/make/quality">Quality queue</Link></div>
          <h3>Overdue engineering tasks</h3><Peek section="my-work" before={['due_date',today]} exclude={['status','completed']} />
          <h3>Submitted design revisions</h3><Peek section="design-revisions" filters={{ state:'submitted' }} />
          <h3>Failed inspections</h3><Peek section="inspections" filters={{ status:'failed' }} />
          <h3>Inventory and purchasing</h3><p><Link href="/make/inventory">Review stock levels</Link> · <Link href="/make/procurement">Review purchasing</Link></p>
        </section>
        <section className="mk-panel"><div className="mk-heading"><h2>My work</h2><Link href="/make/my-work">All assignments</Link></div>
          <Peek section="my-work" assignee={me} exclude={['status','completed']} secondary="priority" /></section>
      </div>
      <div className="mk-stack">
        <section className="mk-panel"><div className="mk-heading"><h2>Active projects</h2><Link href="/make/projects">All projects</Link></div>
          <Peek section="projects" exclude={['status','completed,archived,on_hold']} secondary="make_stage" /></section>
        <section className="mk-panel"><div className="mk-heading"><h2>Production overview</h2><Link href="/make/production">All jobs</Link></div>
          <Peek section="production" exclude={['status','completed,cancelled']} secondary="status" /></section>
        <section className="mk-panel"><h2>Recent activity</h2><Activity compact /></section>
      </div>
    </div>
  </div>;
}

function Peek({ section, filters, exclude, before, assignee, secondary = 'due_date' }: { section: string; filters?: Record<string,string>; exclude?: [string,string]; before?: [string,string]; assignee?: string; secondary?: string }) {
  const schema = VIEWS[section];
  const [result,setResult] = useState<{ rows: Row[]; error: string }>();
  const filterKey = JSON.stringify(filters ?? {});
  const [excludeField,excludeValues] = exclude ?? [];
  const [dateField,dateValue] = before ?? [];
  useEffect(() => {
    let active = true;
    let query = rowQuery(schema);
    for (const [field,value] of Object.entries(JSON.parse(filterKey) as Record<string,string>)) query = query.eq(field,value);
    if (section === 'my-work') query = query.not('eng_project_id','is',null);
    if (assignee) query = query.contains('assigned_ids',[assignee]);
    if (excludeField && excludeValues) query = query.not(excludeField,'in',`(${excludeValues})`);
    if (dateField && dateValue) query = query.lt(dateField,dateValue);
    void query.order('created_at',{ ascending:false }).limit(4).then(({ data,error }) => {
      if (active) setResult({ rows:(data ?? []) as Row[], error:error ? userFacingError(error) : '' });
    });
    return () => { active = false; };
  }, [schema,section,filterKey,excludeField,excludeValues,dateField,dateValue,assignee]);
  if (!result) return <p role="status">Loading records…</p>;
  if (result.error) return <p role="alert" className="mk-error">{result.error}</p>;
  return result.rows.length ? <ul className="mk-list">{result.rows.map(row => <li key={row.id}><Link href={makeHref(section,String(row.id))}>{rowTitle(row,schema)}</Link>
    {row[secondary] && <small>{pretty(text(row[secondary]))}</small>}</li>)}</ul> : <p className="mk-empty">No matching records.</p>;
}

function Activity({ compact = false }: { compact?: boolean }) {
  const [page,setPage] = useState(0);
  const [query,setQuery] = useState('');
  const [result,setResult] = useState<{ rows: Row[]; count: number; error: string }>();
  const size = compact ? 4 : 30;
  const { users } = useWorkspace();
  useEffect(() => {
    let active = true;
    let request = rowQuery(auditSchema);
    if (query.trim()) request = request.ilike('label',`%${query.trim()}%`);
    void request.order('id',{ ascending:false }).range(page*size,(page+1)*size-1).then(({ data,count,error }) => {
      if (active) setResult({ rows:(data ?? []) as Row[], count:count ?? 0, error:error ? userFacingError(error) : '' });
    });
    return () => { active = false; };
  }, [page,size,query]);
  return <div className="mk-stack">{!compact && <input type="search" aria-label="Search audit events" value={query} onChange={event => { setPage(0); setQuery(event.target.value); }} placeholder="Find a record in activity" />}
    {!result ? <p role="status">Loading activity…</p> : result.error ? <p role="alert" className="mk-error">{result.error}</p>
      : result.rows.length ? <ul className="mk-list">{result.rows.map(row => <li key={row.id}><span>{text(row.label)}
        <small> · {pretty(text(row.action))} · {users.find(user => user.id === row.actor_id)?.name ?? 'Unknown actor'}</small></span>
        <time dateTime={text(row.occurred_at)}>{new Date(text(row.occurred_at)).toLocaleString()}</time></li>)}</ul>
        : <p className="mk-empty">No recorded activity.</p>}
    {!compact && result && !result.error && <div className="mk-actions"><button disabled={page === 0} onClick={() => setPage(current => current - 1)}>Previous</button>
      <button disabled={(page+1)*size >= result.count} onClick={() => setPage(current => current + 1)}>Next</button></div>}
  </div>;
}

function GlobalSearch() {
  const [query,setQuery] = useState('');
  const [results,setResults] = useState<{ href:string; label:string; kind:string }[]>([]);
  const [error,setError] = useState('');
  const [open,setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      if (query.trim().length < 2) { setResults([]); setError(''); return; }
      const matches = await Promise.all(['projects','products','parts','production','work-orders','files','testing'].map(async section => {
        const schema = VIEWS[section];
        const { data,error } = await rowQuery(schema).ilike(schema.identity ?? 'name',`%${query.trim()}%`).limit(4);
        return { error, rows: ((data ?? []) as Row[]).map(row => ({ href:makeHref(section,String(row.id)), label:rowTitle(row,schema), kind:schema.label })) };
      }));
      if (active) {
        setResults(matches.flatMap(match => match.rows));
        setError(matches.some(match => match.error) ? 'Some records could not be searched.' : '');
      }
    },220);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);
  return <div className="mk-search" onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    <label><Search size={16} aria-hidden /><input type="search" aria-label="Search Make" placeholder="Search Make" value={query}
      onChange={event => { setQuery(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} /></label>
    {open && query.trim().length > 1 && <div className="mk-pop-panel" onClick={() => { setOpen(false); setQuery(''); }}>
      {results.map(item => <Link key={item.href} href={item.href}>{item.label} <small>{item.kind}</small></Link>)}
      {error && <p role="alert">{error}</p>}{!results.length && !error && <p>No matching records.</p>}</div>}
  </div>;
}

function Notifications({ me }: { me: string }) {
  const [result,setResult] = useState<{ rows: Row[]; error: string }>();
  async function load() {
    const { data,error } = await supabase.from('user_notifications').select('id,title,link_path,read_at')
      .eq('user_id',me).like('link_path','/make%').order('created_at',{ ascending:false }).limit(20);
    setResult({ rows:(data ?? []) as Row[], error:error ? userFacingError(error) : '' });
  }
  return <details className="mk-pop" onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary aria-label="Make notifications"><Bell size={17} aria-hidden /></summary><div className="mk-pop-panel">
      <h2>Make notifications</h2>{!result ? <p role="status">Loading notifications…</p> : result.error
        ? <p role="alert">{result.error}</p> : result.rows.length ? result.rows.map(row =>
          <div className="mk-notice" key={row.id}><Link href={text(row.link_path)}>{text(row.title)}</Link>
            {!row.read_at && <button onClick={async () => {
              const { error } = await supabase.from('user_notifications').update({ read_at:new Date().toISOString() }).eq('id',row.id);
              if (error) setResult(current => ({ rows:current?.rows ?? [], error:userFacingError(error) })); else await load();
            }}>Mark read</button>}</div>) : <p>No Make notifications.</p>}
    </div>
  </details>;
}

function Reports({ people }: { people: Person[] }) {
  const [source,setSource] = useState('projects');
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [result,setResult] = useState<{ rows: Row[]; count: number; error: string }>();
  const [busy,setBusy] = useState(false);
  const [filters,setFilters] = useState<Record<string,string>>({});
  const schema = VIEWS[source];
  const reportFilters = schema.fields.filter(field => ['project_id','product_id','eng_project_id','owner_id','assignee_id','status','outcome','lifecycle'].includes(field.key));
  function filter(key: string, value: string) {
    setFilters(current => ({ ...current,[key]:value }));
    setResult(undefined);
  }
  async function run(event: FormEvent) {
    event.preventDefault();
    if (from && to && from > to) { setResult({ rows:[], count:0, error:'Start date must be on or before end date.' }); return; }
    setBusy(true);
    let request = rowQuery(schema);
    if (source === 'my-work') request = request.not('eng_project_id','is',null);
    for (const { key } of reportFilters) if (filters[key]) {
      request = key === 'assignee_id' ? request.contains('assigned_ids',[filters[key]]) : request.eq(key,filters[key]);
    }
    if (from) request = request.gte('created_at',`${from}T00:00:00Z`);
    if (to) request = request.lte('created_at',`${to}T23:59:59.999999Z`);
    const { data,count,error } = await request.order('created_at',{ ascending:false }).order('id').limit(1000);
    setResult({ rows:(data ?? []) as Row[], count:count ?? 0, error:error ? userFacingError(error) : '' });
    setBusy(false);
  }
  const rows = result?.rows ?? [];
  const fields = [...new Set(['id',schema.identity ?? 'name',...(schema.list ?? []),
    ...schema.fields.filter(field => field.options || field.type === 'date').map(field => field.key),'created_at'])];
  const exportRows = rows.map(row => fields.map(key => text(row[key])));
  return <section className="mk-panel mk-stack"><h2>Record exports</h2><form className="mk-toolbar" onSubmit={run}>
    <label>Report source<select disabled={busy} value={source} onChange={event => { setSource(event.target.value); setFilters({}); setResult(undefined); }}>
      {['projects','products','my-work','design-revisions','parts','production','work-orders','testing','test-results','inspections','ncrs'].map(key => <option key={key} value={key}>{key === 'my-work' ? 'Engineering tasks' : pretty(key.replace(/-/g,'_'))}</option>)}</select></label>
    <label>Created from (UTC)<input type="date" disabled={busy} value={from} onChange={event => { setFrom(event.target.value); setResult(undefined); }} /></label>
    <label>Created through (UTC)<input type="date" disabled={busy} value={to} onChange={event => { setTo(event.target.value); setResult(undefined); }} /></label>
    {reportFilters.map(({ key, label, relation, options, type }) => relation
      ? <ChoiceField key={`${source}:${key}`} relation={relation} label={label} disabled={busy} value={filters[key] ?? ''} onChange={value => filter(key,value)} />
      : <label key={key}>{label}<select disabled={busy} value={filters[key] ?? ''} onChange={event => filter(key,event.target.value)}>
        <option value="">All</option>
        {type === 'people' ? people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)
          : options?.map(option => <option key={option} value={option}>{pretty(option)}</option>)}
      </select></label>)}
    <button className="mk-primary" disabled={busy}>{busy ? 'Loading…' : 'Run report'}</button>
  </form>
  {result && (result.error ? <p role="alert" className="mk-error">{result.error}</p> : <><p>{result.count.toLocaleString()} matching records. {result.count > rows.length && 'Only the latest 1,000 are included in this export.'}</p>
    {rows.length > 0 && <><div className="mk-actions"><button onClick={() => download(`make-${source}.csv`, new Blob([csv([fields,...exportRows])],{ type:'text/csv' }))}>Export CSV</button>
      <PrintExport title={`Make: ${schema.label} report`} headings={fields.map(pretty)} rows={exportRows} /></div>
    <PeekReport rows={rows} source={source} /></>}</>)}
  </section>;
}

function PeekReport({ rows,source }: { rows: Row[]; source: string }) {
  return <ul className="mk-list">{rows.slice(0,12).map(row => <li key={row.id}><Link href={makeHref(source,String(row.id))}>{rowTitle(row,VIEWS[source])}</Link>
    <small>{pretty(text(row.status)) || '—'}</small></li>)}</ul>;
}

function EngineeringSearch() {
  return <section className="mk-panel mk-stack"><h2>Engineering record search</h2>
    <p>Search authorized Make records by name. These are stored records, not AI-generated advice. AI assistance is not configured in Make.</p>
    <GlobalSearch />
    <p>Use a <Link href="/make/bom-revisions">BOM revision</Link> to calculate material quantities and estimated costs.</p>
  </section>;
}

function Roles({ people,onNotice }: { people: Person[]; onNotice: (message:string) => void }) {
  const [entries,setEntries] = useState<{ profile_id:string; role:string }[]>([]);
  const [message,setMessage] = useState('');
  const [refresh,setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void supabase.from('make_roles').select('profile_id,role').order('profile_id').then(({ data,error }) => {
      if (!active) return;
      if (error) setMessage(userFacingError(error)); else setEntries(data ?? []);
    });
    return () => { active = false; };
  }, [refresh]);
  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { error } = await supabase.from('make_roles').insert({ profile_id:form.get('profile_id'),role:form.get('role') });
    if (error) setMessage(userFacingError(error));
    else { setMessage(''); onNotice('Role assigned.'); setRefresh(current => current + 1); }
  }
  return <section className="mk-panel mk-stack"><p>Active staff can read Make by default. Assigned roles allow writes in their area. Workspace administrators retain administrative access.</p>
    <form className="mk-toolbar" onSubmit={assign}><label>Staff member<select name="profile_id" required defaultValue=""><option value="">Select a staff member</option>
      {people.map(person => <option value={person.id} key={person.id}>{person.name}</option>)}</select></label>
      <label>Role<select name="role" required>{ROLES.map(role => <option value={role} key={role}>{pretty(role)}</option>)}</select></label>
      <button className="mk-primary">Assign role</button></form>
    {message && <p className="mk-error" role="alert">{message}</p>}
    <ul className="mk-list">{entries.map(row => <li key={`${row.profile_id}:${row.role}`}><span>{people.find(person => person.id === row.profile_id)?.name ?? 'Inactive staff'} · {pretty(row.role)}</span>
      <button onClick={async () => {
        const { error } = await supabase.from('make_roles').delete().match(row);
        if (error) setMessage(userFacingError(error));
        else { setMessage(''); onNotice('Role removed.'); setRefresh(current => current + 1); }
      }}>Remove role</button></li>)}</ul>
  </section>;
}
