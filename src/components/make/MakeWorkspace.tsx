import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { Activity as ActivityIcon, ArrowUpRight, Bell, ChevronDown, ChevronRight, FileText, Menu, Search, Users, Wrench } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { isMissingSchema } from '../../lib/appReadiness';
import { useFieldOperationLinks } from '../navigation/AppLocalNav';
import { Collection, Link, auditSchema, rowQuery, type Access, type Person } from './MakeRecords';
import { AREAS, NAV, ROLES, VIEWS, makeHref, pretty, rowTitle, text, type Row } from './makeModel';
import { describeAudit } from './makeActivity';
import { ActivityFeed, MakeDashboard, QuickActions } from './MakeDashboard';
import { ProjectWorkspace, ProjectsPage } from './MakeProject';
import { QualityIssues } from './MakeQuality';
import { TaskBoard } from './MakeTasks';
import { Empty, GROUP_ICONS, NAV_ICONS } from './makeUi';
import './make.css';

const Inventory = lazy(() => import('../inventory/InventoryPage').then(module => ({ default: module.InventoryPage })));
const Reviews = lazy(() => import('../engineering/ReviewPage').then(module => ({ default: module.ReviewPage })));
const ProjectHistory = lazy(() => import('../engineering/ProjectDetail').then(module => ({ default: module.ProjectDetail })));

const tabs: Record<string, [string,string][]> = {
  cad:[['cad','CAD files'],['drawings','Drawings'],['assemblies','Assemblies'],['design-revisions','Design revisions']],
  products:[['products','Products'],['prototypes','Prototypes'],['assemblies','Assemblies']],
  bom:[['bom','Bills of materials'],['bom-revisions','BOM revisions'],['parts','Parts']],
  machines:[['machines','Equipment'],['maintenance','Maintenance']],
  testing:[['testing','Test plans'],['test-results','Results']],
  procurement:[['procurement','Purchase requests'],['suppliers','Suppliers']],
  reviews:[['reviews','Design reviews'],['design-revisions','Design revisions'],['bom-revisions','BOM revisions']],
};
const extraTitles: Record<string,string> = {
  products:'Products', assemblies:'Assemblies', drawings:'Engineering Drawings', 'design-revisions':'Design Revisions', parts:'Parts',
  'bom-revisions':'BOM Revisions','bom-lines':'BOM Lines', 'test-results':'Test Results', versions:'File Versions', access:'Manage Access',
};
const descriptions: Record<string,string> = {
  'my-work':'Engineering tasks assigned to you, created by you and that you follow.',
  projects:'Every engineering initiative, from concept through deployment.',
  activity:'Every change to Make records, newest first.',
  cad:'Mechanical designs, assemblies, drawings and controlled design revisions.',
  tasks:'All engineering tasks across projects, as a list or a board.',
  prototypes:'Products in the prototype and validation stages.',
  reviews:'Review requests from project files, and revisions waiting for approval.',
  documentation:'Specifications, procedures and manuals with their revisions.',
  bom:'Bills of materials, their released revisions and the parts they use.',
  products:'Products connect requirements, components, design revisions and builds.',
  production:'Production jobs built against an approved bill of materials.',
  'work-orders':'Machining, printing, assembly and inspection work assigned to people.',
  inventory:'Stock on hand, reorder thresholds and where each part is kept.',
  procurement:'Purchase requests, approvals and supplier quotes.',
  machines:'Machines, printers and tools, with their service schedule.',
  inspections:'Incoming, in-process and final inspection records.',
  testing:'Test plans and their recorded results.',
  quality:'Failed inspections, open nonconformance and corrective actions.',
  ncrs:'Nonconformance reports with their corrective and preventive actions.',
  files:'Every controlled document, linked to the records it describes.',
  suppliers:'Suppliers, their contacts and linked CRM companies.',
  'field-work-orders':'Maintenance and repair work orders.',
  maintenance:'Planned and completed maintenance for each machine.',
  access:'Assign Make roles. Active staff can read Make by default.',
};
/** Pages that were part of Make before the redesign and now live elsewhere or were removed. */
const RETIRED = new Set(['electrical','standards','software','releases','changes','reports','assistant']);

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
  const [, , section = '', id, sub] = routePath.replace(/\/+$/,'').split('/');
  const navItem = NAV.flatMap(group => group.items).find(item => item.key === section && !item.external);
  const title = navItem?.label ?? extraTitles[section] ?? (section === 'access' ? 'Manage Access' : 'Page not found');
  const [notice,setNotice] = useState('');
  const [newForm,setNewForm] = useState(false);
  const [menuOpen,setMenuOpen] = useState(false);
  useEffect(() => {
    const sync = () => setNewForm(new URLSearchParams(location.search).get('new') === '1');
    sync();
    window.addEventListener('popstate',sync);
    setNotice(''); setMenuOpen(false);
    return () => window.removeEventListener('popstate',sync);
  }, [routePath]);
  const people = users.filter(user => user.accountStatus === 'active' && user.systemRole !== 'guest');
  const internalName = tabs[section] ? section : Object.keys(tabs).find(key => tabs[key].some(([view]) => view === section));
  const activeNav = navItem ? section : NAV.flatMap(group => group.items).some(item => item.key === internalName) ? internalName : section === 'products' ? 'prototypes' : section === 'my-work' ? 'my-work' : section;
  const group = NAV.find(entry => entry.items.some(item => item.key === activeNav));
  const collection = (name = section) => <Collection key={`${name}:${id}:${newForm}`} section={name} recordId={id} access={access} people={people} me={currentUser.id} startNew={newForm} />;
  const ownHeader = !section || !!id || section === 'inventory' || section === 'procurement';
  function content() {
    if (!section) return <MakeDashboard me={currentUser.id} people={people} canCreateProject={!!access.project} />;
    if (section === 'activity') return <Activity />;
    if (section === 'my-work' && !id) return <TaskBoard key="mine" me={currentUser.id} people={people} access={access} mode="mine" />;
    if (section === 'tasks') return <TaskBoard key="all" me={currentUser.id} people={people} access={access} mode="all" />;
    if (section === 'inventory' || section === 'procurement') return <div className="mk-embedded"><Inventory key={section} initialTab={section === 'procurement' ? 'purchases' : 'parts'}
      makeAccess={{ design: !!access.design, stock: !!access.stock, buy: !!access.buy, profileId:currentUser.id }} /></div>;
    if (section === 'reviews') return <div className="mk-embedded mk-embedded-light"><Reviews reviewId={id || null} makeRelease={!!access.release} /></div>;
    if (section === 'projects' && id && sub === 'history') return <div className="mk-embedded mk-embedded-light"><ProjectHistory key={id} projectId={id}
      makeAccess={{ project:!!access.project, files:!!access.files, design:!!access.design }} /></div>;
    if (section === 'projects' && id) return <ProjectWorkspace key={id} id={id} access={access} people={people} me={currentUser.id} />;
    if (section === 'projects') return <ProjectsPage key={String(newForm)} access={access} people={people} startNew={newForm} />;
    if (section === 'quality') return <QualityIssues people={people} />;
    if (section === 'access' && access.admin) return <Roles people={people} onNotice={setNotice} />;
    if (VIEWS[section]) return collection();
    if (RETIRED.has(section)) return <Empty icon={Wrench} title="This page is no longer part of Make." body="Its records are kept. Use Documents, Projects or Design & CAD to find them." action={<Link href="/make">Go to the dashboard</Link>} />;
    return <Empty icon={Wrench} title={title === 'Page not found' ? 'No Make page exists at this address.' : 'This page isn’t available with your permissions.'}
      body="Choose a page from the Make navigation." action={<Link href="/make">Go to the dashboard</Link>} />;
  }
  const nav = <MakeNav active={activeNav} fieldLinks={fieldLinks} admin={!!access.admin} preview={preview} />;
  return <div className="make-workspace">
    {showNav && <aside className="mk-sidebar">{nav}</aside>}
    <main className="mk-main">
      <header className="mk-top">
        {showNav && <button type="button" className="mk-menu-button" aria-expanded={menuOpen} aria-controls="mk-drawer" onClick={() => setMenuOpen(open => !open)}>
          <Menu size={17} aria-hidden /><span>Menu</span></button>}
        <nav className="mk-crumbs" aria-label="Breadcrumb"><Link href="/make">Make</Link>
          {section && group && group.label !== 'Overview' && <><ChevronRight size={13} aria-hidden /><span>{group.label}</span></>}
          {section && <><ChevronRight size={13} aria-hidden />{id ? <Link href={makeHref(section)}>{title}</Link> : <span aria-current="page">{title}</span>}</>}</nav>
        {access.read && <div className="mk-top-tools"><GlobalSearch /><Notifications me={currentUser.id} /></div>}
      </header>
      {showNav && menuOpen && <div id="mk-drawer" className="mk-drawer">{nav}</div>}
      <div className="mk-content">
        {!ownHeader && <header className="mk-page-head"><div><h1>{title}</h1>{descriptions[section] && <p>{descriptions[section]}</p>}</div>
          {access.read && !id && <div className="mk-head-actions"><QuickActions /></div>}</header>}
        {notice && <p role="status" className="mk-notice-bar">{notice}</p>}
        {loading ? <p role="status" className="mk-loading">Loading Make…</p> : preview ? <MakePreview links={fieldLinks} admin={currentUser.systemRole === 'admin'} />
          : error ? <p role="alert" className="mk-error">{error}</p>
          : !access.read ? <Empty icon={Wrench} title="Make is available to active Flown staff." body="Ask an administrator if you need access." /> : <>
            {internalName && !id && <nav className="mk-tabbar" aria-label={`${title} views`}><div>{tabs[internalName].map(([key,label]) =>
              <Link key={key} href={makeHref(key)}><span className="mk-tab" aria-current={key === section ? 'page' : undefined}>{label}</span></Link>)}</div></nav>}
            <Suspense fallback={<p role="status" className="mk-loading">Loading page…</p>}>{content()}</Suspense>
          </>}
      </div>
    </main>
  </div>;
}

const COLLAPSED_KEY = 'mk-nav-collapsed';
function MakeNav({ active, fieldLinks, admin, preview }: { active: string; fieldLinks: { href: string; label: string }[]; admin: boolean; preview: boolean }) {
  const [collapsed,setCollapsed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]; } catch { return []; } });
  const toggle = (label: string) => setCollapsed(current => {
    const next = current.includes(label) ? current.filter(item => item !== label) : [...current, label];
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    return next;
  });
  const allowed = new Set(fieldLinks.map(link => link.href));
  return <nav className="mk-nav" aria-label="Make navigation">
    <Link href="/make"><span className="mk-brand"><span className="mk-brand-mark" aria-hidden><Wrench size={14} /></span>Make</span></Link>
    {!preview && NAV.map(group => {
      const items = group.items.filter(item => !item.external || allowed.has(item.external));
      if (!items.length) return null;
      const open = !collapsed.includes(group.label) || items.some(item => item.key === active);
      const GroupIcon = GROUP_ICONS[group.label];
      return <div className="mk-nav-group" key={group.label}>
        <button type="button" className="mk-nav-heading" aria-expanded={open} onClick={() => toggle(group.label)}>
          {GroupIcon && <GroupIcon size={13} aria-hidden />}<span>{group.label}</span><ChevronDown size={13} aria-hidden className="mk-chevron" /></button>
        {open && <ul>{items.map(item => {
          const Icon = NAV_ICONS[item.key] ?? FileText;
          const href = item.external ?? makeHref(item.key);
          return <li key={item.key}><Link href={href}><span className="mk-nav-item" aria-current={item.key === active ? 'page' : undefined}>
            <Icon size={15} aria-hidden /><span>{item.label}</span>{item.external && <ArrowUpRight size={12} aria-hidden className="mk-external" />}</span></Link></li>;
        })}</ul>}
      </div>;
    })}
    {admin && <div className="mk-nav-group mk-nav-foot"><p className="mk-nav-heading mk-nav-static"><Users size={13} aria-hidden /><span>Access</span></p>
      <ul><li><Link href="/make/access"><span className="mk-nav-item" aria-current={active === 'access' ? 'page' : undefined}><Users size={15} aria-hidden /><span>Manage Access</span></span></Link></li></ul></div>}
  </nav>;
}

function MakePreview({ links, admin }: { links: { href: string; label: string }[]; admin: boolean }) {
  return <section className="mk-card mk-preview-card" aria-labelledby="mk-preview-title">
    <h2 id="mk-preview-title">Make is in preview</h2>
    <p>Projects, parts, work orders and the other Make records aren’t switched on for this workspace yet.
      {links.length ? ' Field operations already work, so you can carry on there:' : ' An administrator will let you know when it’s ready.'}</p>
    {!!links.length && <ul>{links.map(({ href,label }) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul>}
    {admin && <p className="mk-muted">Admin note: this needs the Make database update (<code>20261217140000_flown_make.sql</code>). See the admin handoff before applying it.</p>}
  </section>;
}

function Activity() {
  const [page,setPage] = useState(0);
  const [query,setQuery] = useState('');
  const [result,setResult] = useState<{ rows: Row[]; count: number; error: string }>();
  const size = 30;
  const { users } = useWorkspace();
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      let request = rowQuery(auditSchema);
      if (query.trim()) request = request.ilike('label',`%${query.trim()}%`);
      void request.order('occurred_at',{ ascending:false }).order('id',{ ascending:false }).range(page*size,(page+1)*size-1).then(({ data,count,error }) => {
        if (active) setResult({ rows:(data ?? []) as Row[], count:count ?? 0, error:error ? userFacingError(error) : '' });
      });
    }, 160);
    return () => { active = false; clearTimeout(timer); };
  }, [page,query]);
  const person = (id: string | null | undefined) => users.find(user => user.id === id);
  return <div className="mk-stack">
    <div className="mk-toolbar"><span className="mk-field-search"><Search size={14} aria-hidden /><input type="search" aria-label="Search activity" value={query}
      onChange={event => { setPage(0); setQuery(event.target.value); }} placeholder="Find a record in activity" /></span></div>
    {!result ? <p role="status" className="mk-loading">Loading activity…</p> : result.error ? <p role="alert" className="mk-error">{result.error}</p>
      : result.rows.length ? <section className="mk-block"><ActivityFeed events={result.rows.map(describeAudit)} person={person} /></section>
        : <Empty icon={ActivityIcon} title={query ? 'No activity matches.' : 'No activity yet.'} body={query ? 'Try another record name.' : 'Project, design, production and quality changes will be listed here as they happen.'} />}
    {result && !result.error && result.count > size && <div className="mk-pager"><span>{page*size+1}–{Math.min((page+1)*size,result.count)} of {result.count}</span>
      <button type="button" disabled={page === 0} onClick={() => setPage(current => current - 1)}>Newer</button>
      <button type="button" disabled={(page+1)*size >= result.count} onClick={() => setPage(current => current + 1)}>Older</button></div>}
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
      const matches = await Promise.all(['projects','products','parts','production','work-orders','files','testing','inspections','ncrs','machines','suppliers'].map(async section => {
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
    <label className="mk-field-search"><Search size={14} aria-hidden /><input type="search" aria-label="Search Make" placeholder="Search Make" value={query}
      onChange={event => { setQuery(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} /></label>
    {open && query.trim().length > 1 && <div className="mk-pop-panel mk-menu" onClick={() => { setOpen(false); setQuery(''); }}>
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
    <summary aria-label="Make notifications" className="mk-icon-button"><Bell size={16} aria-hidden /></summary><div className="mk-pop-panel mk-menu mk-notices">
      <h2>Make notifications</h2>{!result ? <p role="status">Loading notifications…</p> : result.error
        ? <p role="alert">{result.error}</p> : result.rows.length ? result.rows.map(row =>
          <div className="mk-notice" key={row.id}><Link href={text(row.link_path)}>{text(row.title)}</Link>
            {!row.read_at && <button onClick={async () => {
              const { error } = await supabase.from('user_notifications').update({ read_at:new Date().toISOString() }).eq('id',row.id);
              if (error) setResult(current => ({ rows:current?.rows ?? [], error:userFacingError(error) })); else await load();
            }} className="mk-text-button">Mark read</button>}</div>) : <p>No Make notifications.</p>}
    </div>
  </details>;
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
  return <section className="mk-card mk-stack"><p>Active staff can read Make by default. Assigned roles allow writes in their area. Workspace administrators retain administrative access.</p>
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
