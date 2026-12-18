import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bell, ChevronDown, FileText, Plus, Scale, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { useConfirm } from '../common/useConfirm';
import { followWorkspaceLink, navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { LegalContext, legalMutations, useLegal as useLegalApi, useLegalData, type FormState, type LegalApi } from './legalStore';
import { KINDS, SECTION_LABEL, attentionItems, formatDateTime, isPendingSignature, legalRoute, navItemFor, searchLegal, signatureRows, type Kind, type Row } from './legalModel';
import { RecordForm, str } from './LegalUI';
import { AttentionPage, DashboardPage, DeadlinesPage } from './LegalOverview';
import { QUICK_ACTIONS } from './legalActions';
import { LegalNavGroups } from './LegalNav';
import './legalWorkspace.css';

const GovernancePage = lazy(() => import('./LegalGovernance').then((module) => ({ default: module.GovernancePage })));
const ContractsPage = lazy(() => import('./LegalContracts').then((module) => ({ default: module.ContractsPage })));
const CompliancePage = lazy(() => import('./LegalCompliance').then((module) => ({ default: module.CompliancePage })));
const InsurancePage = lazy(() => import('./LegalInsurance').then((module) => ({ default: module.InsurancePage })));
const MattersPage = lazy(() => import('./LegalMatters').then((module) => ({ default: module.MattersPage })));
const IpPage = lazy(() => import('./LegalIp').then((module) => ({ default: module.IpPage })));
const PeoplePage = lazy(() => import('./LegalPeople').then((module) => ({ default: module.PeoplePage })));
const SignaturesPage = lazy(() => import('./LegalSignatures').then((module) => ({ default: module.SignaturesPage })));
const DocumentsPage = lazy(() => import('./LegalDocuments').then((module) => ({ default: module.DocumentsPage })));
const AssistantPage = lazy(() => import('./LegalAssistant').then((module) => ({ default: module.AssistantPage })));
const AuditPage = lazy(() => import('./LegalAudit').then((module) => ({ default: module.AuditPage })));

/** The query string, kept in step with in-app navigation, so entries such as NDAs or the archive (same page, different query) update. */
function useSearch() {
  const [search, setSearch] = useState(() => window.location.search);
  useEffect(() => {
    const sync = () => setSearch(window.location.search);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  return search;
}

type Notice = { id: string; title: string; body: string | null; link_path: string | null; read_at: string | null; created_at: string };


export function LegalWorkspace({ routePath }: { routePath: string }) {
  const { currentUser } = useWorkspace();
  // The database refuses guests too (legal_member()); this only explains why the page is empty.
  if (currentUser.systemRole === 'guest') return <div className="legal-workspace lg-guest"><div className="lg-missing" role="alert">
    <h1>Legal is for Flown staff</h1><p>Guest accounts can’t open legal records. Ask an admin if you need a document.</p></div></div>;
  return <LegalWorkspaceInner routePath={routePath} />;
}

function LegalWorkspaceInner({ routePath }: { routePath: string }) {
  const { currentUser, users } = useWorkspace();
  const { confirm, dialog: confirmation } = useConfirm();
  const { data, lookups, loading, error, reload } = useLegalData();
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<FormState | null>(null);
  const route = legalRoute(routePath);
  const search = useSearch();
  const navItem = navItemFor(route, search);
  const canvas = useRef<HTMLElement>(null);
  const mobileNav = useRef<HTMLDetailsElement>(null);

  useEffect(() => { canvas.current?.scrollTo?.({ top: 0 }); if (mobileNav.current) mobileNav.current.open = false; }, [route.section, route.id, route.sub]);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 6000); return () => window.clearTimeout(timer); }, [notice]);

  const userName = useCallback((id: unknown) => (id && users.find((user) => user.id === id)?.name) || (id ? 'Former member' : 'Unassigned'), [users]);
  const api = useMemo<LegalApi>(() => {
    const mutations = legalMutations({ me: currentUser, data, reload, notify: setNotice });
    return {
      data, lookups, users, me: currentUser, loading, error, reload, userName, notify: setNotice, openForm: setForm, confirm,
      ...mutations,
      remove: async (kind: Kind, row: Row) => {
        const def = KINDS[kind];
        const name = str(row[def.titleKey]) || def.noun;
        if (!await confirm({ title: `Delete ${name}?`, message: 'The deletion is recorded in the audit log. Records under an active legal hold cannot be deleted.' })) return false;
        const { error: failure } = await supabase.from(def.table).delete().eq('id', row.id);
        if (failure) { setNotice(userFacingError(failure, `The ${def.noun} was not deleted.`)); return false; }
        await reload();
        setNotice(`${name} deleted.`);
        return true;
      },
    };
  }, [data, lookups, users, currentUser, loading, error, reload, userName, confirm]);

  const section = route.section;
  let body: ReactNode;
  if (!section) body = <div className="lg-missing"><h1>Legal page not found</h1><p>Choose a section from the Legal menu.</p></div>;
  else if (error) body = <div className="lg-missing" role="alert"><h1>Legal couldn’t load</h1><p>{error}</p><button type="button" className="lg-button lg-primary" onClick={() => void reload()}>Try again</button></div>;
  else if (loading) body = <p className="lg-loading" role="status">Loading legal records…</p>;
  else body = <Suspense fallback={<p className="lg-loading" role="status">Loading…</p>}>
    {section === 'dashboard' && <DashboardPage />}
    {section === 'attention' && <AttentionPage />}
    {section === 'deadlines' && <DeadlinesPage />}
    {section === 'governance' && <GovernancePage sub={route.sub} />}
    {section === 'contracts' && <ContractsPage key={navItem?.key} id={route.id} sub={route.sub} />}
    {section === 'signatures' && <SignaturesPage />}
    {section === 'compliance' && <CompliancePage sub={route.sub} />}
    {section === 'insurance' && <InsurancePage sub={route.sub} />}
    {section === 'matters' && <MattersPage id={route.id} sub={route.sub} />}
    {section === 'ip' && <IpPage sub={route.sub} />}
    {section === 'people' && <PeoplePage id={route.id} />}
    {section === 'documents' && <DocumentsPage key={navItem?.key} id={route.id} />}
    {section === 'assistant' && <AssistantPage />}
    {section === 'audit' && <AuditPage />}
  </Suspense>;

  const needsSetup = !loading && !error && !data.entities.length ? ['org-records'] : [];
  const counts = useMemo(() => loading || error ? {} : {
    attention: attentionItems(data).length,
    signatures: signatureRows(data).filter(isPendingSignature).length,
  }, [data, loading, error]);
  const navLinks = <LegalNavGroups route={route} search={search} needsSetup={needsSetup} counts={counts} />;

  return <LegalContext.Provider value={api}>
    <div className="legal-workspace">
      <nav className="lg-nav" aria-label="Legal sections">
        <div className="lg-nav-desktop"><a className="lg-brand" href="/legal" onClick={(event) => followWorkspaceLink(event, '/legal')}><Scale aria-hidden /> Legal</a>{navLinks}</div>
        <details className="lg-nav-mobile" ref={mobileNav}>
          <summary><Scale aria-hidden /> Legal <span>{navItem?.label ?? (section ? SECTION_LABEL[section] : 'Menu')}</span><ChevronDown aria-hidden /></summary>
          {navLinks}
        </details>
      </nav>
      <div className="lg-main">
        <TopBar />
        <main className="lg-canvas" ref={canvas}>
          <div className="lg-inner">{body}</div>
        </main>
      </div>
      {notice && <p className="lg-toast" role="status">{notice}<button type="button" aria-label="Dismiss" onClick={() => setNotice('')}>×</button></p>}
      {form && <RecordForm key={`${form.kind}-${form.record?.id ?? 'new'}`} kind={form.kind} record={form.record} fixed={form.fixed} preset={form.preset} title={form.title}
        onClose={() => setForm(null)} onSaved={form.onSaved} />}
      {confirmation}
    </div>
  </LegalContext.Provider>;
}

function TopBar() {
  return <div className="lg-topbar">
    <GlobalSearch />
    <div className="lg-topbar-actions"><Notifications /><QuickActions /></div>
  </div>;
}

function GlobalSearch() {
  const { data } = useLegalApi();
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [contentHits, setContentHits] = useState<{ id: string; title: string }[]>([]);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => {
    const base = searchLegal(data, term);
    const seen = new Set(base.map((hit) => hit.href));
    const fromContent = contentHits.filter((hit) => !seen.has(`/legal/documents/${hit.id}`))
      .map((hit) => ({ key: `content-${hit.id}`, label: hit.title, detail: 'Document · matches file text', href: `/legal/documents/${hit.id}` }));
    return [...base, ...fromContent].slice(0, 30);
  }, [data, term, contentHits]);

  useEffect(() => {
    const query = term.trim();
    if (query.length < 3) { setContentHits([]); return; }
    const timer = window.setTimeout(async () => {
      const pattern = `%${query.replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
      const { data: rows } = await supabase.from('legal_documents').select('id,title').ilike('content_text', pattern).limit(10);
      setContentHits((rows ?? []) as { id: string; title: string }[]);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [term]);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const go = (href: string) => { navigate(href); setOpen(false); setTerm(''); };

  return <div className="lg-global-search" ref={box}>
    <label><Search aria-hidden /><span className="lg-sr">Search Legal</span>
      <input type="search" value={term} placeholder="Search contracts, filings, documents…" role="combobox" aria-expanded={open && hits.length > 0} aria-controls="lg-search-results"
        onChange={(event) => { setTerm(event.target.value); setOpen(true); setActive(0); }} onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(index + 1, hits.length - 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
          if (event.key === 'Enter' && hits[active]) { event.preventDefault(); go(hits[active].href); }
          if (event.key === 'Escape') setOpen(false);
        }} />
    </label>
    {open && term.trim().length >= 2 && <ul id="lg-search-results" role="listbox" className="lg-popover lg-search-results">
      {hits.length ? hits.map((hit, index) => <li key={hit.key} role="option" aria-selected={index === active}>
        <button type="button" onMouseEnter={() => setActive(index)} onClick={() => go(hit.href)}><strong>{hit.label}</strong><small>{hit.detail}</small></button></li>)
        : <li className="lg-muted lg-pad">No legal records match “{term.trim()}”.</li>}
    </ul>}
  </div>;
}

function Notifications() {
  const { me } = useLegalApi();
  const [items, setItems] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('user_notifications').select('id,title,body,link_path,read_at,created_at')
      .eq('user_id', me.id).like('link_path', '/legal%').order('created_at', { ascending: false }).limit(30);
    setItems((data ?? []) as Notice[]);
  }, [me.id]);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, ['user_notifications']);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const unread = items.filter((item) => !item.read_at).length;
  const markRead = async (ids: string[]) => {
    if (!ids.length) return;
    await supabase.from('user_notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
    void load();
  };
  return <div className="lg-menu" ref={box}>
    <button type="button" className="lg-icon-button lg-bell" aria-label={unread ? `Legal notifications, ${unread} unread` : 'Legal notifications'} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <Bell />{unread > 0 && <span>{unread > 9 ? '9+' : unread}</span>}
    </button>
    {open && <div className="lg-popover lg-notifications" role="dialog" aria-label="Legal notifications">
      <header><strong>Notifications</strong>{unread > 0 && <button type="button" className="lg-link" onClick={() => void markRead(items.filter((item) => !item.read_at).map((item) => item.id))}>Mark all read</button>}</header>
      {items.length ? <ul>{items.map((item) => <li key={item.id} data-unread={!item.read_at || undefined}>
        <button type="button" onClick={() => { void markRead(item.read_at ? [] : [item.id]); setOpen(false); if (item.link_path) navigate(item.link_path); }}>
          <strong>{item.title}</strong>{item.body && <span>{item.body}</span>}<time>{formatDateTime(item.created_at)}</time>
        </button></li>)}</ul>
        : <p className="lg-muted lg-pad">No legal notifications. Deadline reminders, review requests and task assignments appear here.</p>}
    </div>}
  </div>;
}

function QuickActions() {
  const api = useLegalApi();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return <div className="lg-menu" ref={box} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
    <button type="button" className="lg-button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><Plus aria-hidden />New<ChevronDown aria-hidden /></button>
    {open && <ul className="lg-popover lg-quick" role="menu">
      {QUICK_ACTIONS.map((action) => <li key={action.label} role="none"><button type="button" role="menuitem" onClick={() => { setOpen(false); action.run(api); }}>
        {action.label === 'Create document' ? <FileText aria-hidden /> : <Plus aria-hidden />}{action.label}</button></li>)}
    </ul>}
  </div>;
}

export default LegalWorkspace;
