import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight, BookText, Building2, CalendarClock, Check, ChevronDown, CircleCheck, ClipboardCheck, File, FileImage, FilePlus2, FileSpreadsheet, FileText, FileType2,
  FolderOpen, Handshake, Landmark, PenLine, Pencil, Plus, RotateCcw, ShieldCheck, Siren, Upload, X, type LucideIcon,
} from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useLegal } from './legalStore';
import {
  OPTIONS, attentionItems, complianceHealth, dashboardStats, daysUntil, fileKind, formatDate, humanize, isOpenMatter, isPendingSignature, parseReminders, recordHref,
  signatureRows, todayIso, type AttentionItem, type AttentionTone, type Health, type LegalData, type Row,
} from './legalModel';
import { A, Badge, Button, DataTable, DueText, Empty, FilterSelect, Modal, PageHeader, Panel, SearchBox, Tabs, focusParam, optionLabel, str } from './LegalUI';

const TONE_LABEL: Record<AttentionTone, string> = { overdue: 'Overdue', soon: 'Due soon', missing: 'Missing', review: 'Needs review' };
const TONE_DOT: Record<AttentionTone, string> = { overdue: 'bad', soon: 'warn', missing: 'warn', review: 'info' };

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayParts = (value: unknown) => {
  const date = new Date(`${str(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : { month: date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), day: date.getUTCDate(), label: shortDay.format(date) };
};
const dueTone = (date: unknown, today = todayIso()) => { if (!date) return undefined; const days = daysUntil(str(date), today); return days < 0 ? 'bad' : days <= 14 ? 'warn' : undefined; };
const HEALTH_LABEL: Record<Health, string> = { good: 'Good', attention: 'Needs attention', critical: 'Action needed', none: 'Not recorded' };
const FILE_ICON: Record<ReturnType<typeof fileKind>, LucideIcon> = { pdf: FileText, word: FileType2, sheet: FileSpreadsheet, image: FileImage, text: FileText, file: File };

/** The latest stored version of a document, or the Files item it links to, for its file type and name. */
export function documentFile(doc: Row, data: LegalData, driveItems: { id: string; name: string; mime_type: string | null }[]) {
  const versions = data.versions.filter((row) => row.document_id === doc.id).sort((a, b) => Number(b.version_number) - Number(a.version_number));
  const drive = doc.drive_item_id ? driveItems.find((item) => item.id === doc.drive_item_id) : undefined;
  const kind = fileKind(versions[0]?.mime_type ?? drive?.mime_type, versions[0]?.file_name ?? drive?.name);
  return { latest: versions[0] as Row | undefined, versions, drive, kind, Icon: FILE_ICON[kind] };
}

export function DashboardPage() {
  const api = useLegal();
  const { data, lookups, userName } = api;
  const today = todayIso();
  const stats = dashboardStats(data);
  const attention = useMemo(() => attentionItems(data), [data]);
  const compliance = complianceHealth(data);
  const signatures = signatureRows(data);
  const pendingSignatures = signatures.filter(isPendingSignature).length;
  const awaitingContracts = data.contracts.filter((row) => row.status === 'pending_signature').length;
  const renewals = data.contracts.filter((row) => row.status === 'renewal_due').length;
  const open = data.deadlines.filter((row) => row.status === 'open').slice().sort((a, b) => str(a.due_on).localeCompare(str(b.due_on)));
  const in30 = open.filter((row) => { const days = daysUntil(str(row.due_on), today); return days >= 0 && days <= 30; });
  const next = open.find((row) => daysUntil(str(row.due_on), today) >= 0);
  const recent = data.documents.filter((row) => row.status !== 'archived').slice().sort((a, b) => str(b.updated_at ?? b.created_at).localeCompare(str(a.updated_at ?? a.created_at))).slice(0, 6);

  const metrics: { label: string; value: ReactNode; note: string; tone?: 'good' | 'warn' | 'bad'; href: string; icon: LucideIcon }[] = [
    { label: 'Active contracts', value: stats.activeContracts, icon: Handshake, href: '/legal/contracts?status=active',
      note: renewals ? `${renewals} up for renewal` : data.contracts.length ? `${data.contracts.length} on record` : 'No contracts recorded', tone: renewals ? 'warn' : stats.activeContracts ? 'good' : undefined },
    { label: 'Pending signatures', value: pendingSignatures, icon: PenLine, href: '/legal/signatures',
      note: awaitingContracts ? `${awaitingContracts} ${awaitingContracts === 1 ? 'agreement' : 'agreements'} awaiting signature` : signatures.length ? 'Nothing waiting' : 'No signatures tracked', tone: pendingSignatures ? 'warn' : undefined },
    { label: 'Upcoming deadlines', value: in30.length, icon: CalendarClock, href: '/legal/deadlines',
      note: stats.overdueDeadlines ? `${stats.overdueDeadlines} overdue` : next ? `Next due ${dayParts(next.due_on)?.label}` : 'Nothing open', tone: stats.overdueDeadlines ? 'bad' : in30.some((row) => daysUntil(str(row.due_on), today) <= 14) ? 'warn' : undefined },
    { label: 'Compliance status', icon: ClipboardCheck, href: '/legal/compliance',
      value: compliance.health === 'none' ? '—' : <>{compliance.verified}<small>/{compliance.applicable} verified</small></>,
      note: compliance.health === 'none' ? 'No requirements recorded' : compliance.label, tone: compliance.health === 'critical' ? 'bad' : compliance.health === 'attention' ? 'warn' : compliance.health === 'good' ? 'good' : undefined },
  ];

  return <div className="lgo">
    <header className="lgo-head">
      <div><h1>Legal &amp; Governance</h1><p>Manage contracts, organizational records, compliance, and legal obligations.</p></div>
      <NewDocumentMenu />
    </header>

    <section className="lgo-metrics" aria-label="Legal summary">{metrics.map(({ label, value, note, tone, href, icon: Icon }) => <A key={label} href={href} className="lgo-metric">
      <span className="lgo-metric-label"><Icon aria-hidden />{label}</span>
      <strong>{value}</strong>
      <span className="lgo-metric-note" data-tone={tone}><i aria-hidden />{note}</span>
    </A>)}</section>

    <div className="lgo-grid">
      <div className="lgo-main">
        <section className="lgo-section" aria-labelledby="lgo-attention">
          <header><h2 id="lgo-attention">Needs attention{attention.length > 0 && <span>{attention.length}</span>}</h2><A href="/legal/attention" className="lgo-more">View all<ArrowRight aria-hidden /></A></header>
          {attention.length ? <AttentionList items={attention.slice(0, 7)} /> : <div className="lgo-surface"><Quiet icon={CircleCheck} title="Nothing needs attention">Overdue requirements, missing documents and expiring agreements appear here.</Quiet></div>}
        </section>

        <section className="lgo-section" aria-labelledby="lgo-docs">
          <header><h2 id="lgo-docs">Recent documents</h2><A href="/legal/documents" className="lgo-more">View all<ArrowRight aria-hidden /></A></header>
          {recent.length ? <ul className="lgo-surface lgo-docs">{recent.map((doc) => {
            const { Icon, kind } = documentFile(doc, data, lookups.driveItems);
            return <li key={doc.id}><A href={`/legal/documents?preview=${doc.id}`} className="lgo-doc">
              <span className="lgo-file" data-kind={kind}><Icon aria-hidden /></span>
              <span className="lgo-doc-main"><strong>{str(doc.title)}</strong><small>{optionLabel(OPTIONS.documentCategory, doc.category)}</small></span>
              <span className="lgo-doc-date">{formatDate(doc.updated_at ?? doc.created_at)}</span>
              <span className="lgo-person">{userName(doc.owner_id)}</span>
              <span className="lgo-doc-status"><Badge value={str(doc.status)} /></span>
            </A></li>;
          })}</ul> : <div className="lgo-surface"><Quiet icon={FileText} title="No documents yet" action={<A href="/legal/documents?new=upload" className="lg-button">Upload a document</A>}>
            Formation documents, agreements, certificates and policies live in the library.</Quiet></div>}
        </section>
      </div>

      <aside className="lgo-side" aria-label="Deadlines, actions and organization">
        <section aria-labelledby="lgo-deadlines">
          <header><h2 id="lgo-deadlines">Upcoming deadlines</h2><A href="/legal/deadlines" className="lgo-more">All<ArrowRight aria-hidden /></A></header>
          {open.length ? <ul className="lgo-deadlines">{open.slice(0, 5).map((row) => {
            const parts = dayParts(row.due_on); const tone = dueTone(row.due_on, today); const days = daysUntil(str(row.due_on), today);
            return <li key={row.id}><A href={`/legal/deadlines?focus=${row.id}`} className="lgo-deadline">
              <span className="lgo-date" data-tone={tone}><small>{parts?.month}</small>{parts?.day}</span>
              <span className="lgo-doc-main"><strong>{str(row.title)}</strong><small>{humanize(str(row.kind))}{row.owner_id ? ` · ${userName(row.owner_id)}` : ''}</small></span>
              <span className="lgo-when" data-tone={tone}>{days < 0 ? 'Overdue' : days === 0 ? 'Today' : days <= 14 ? `In ${days} ${days === 1 ? 'day' : 'days'}` : 'Upcoming'}</span>
            </A></li>;
          })}</ul> : <Quiet icon={CalendarClock} title="No open deadlines">Dates on contracts, policies, filings and requirements become deadlines here.</Quiet>}
        </section>

        <section aria-labelledby="lgo-quick">
          <header><h2 id="lgo-quick">Quick actions</h2></header>
          <div className="lgo-quick">
            <button type="button" onClick={() => navigate('/legal/documents?new=upload')}><FilePlus2 aria-hidden />Create document</button>
            <button type="button" onClick={() => api.openForm({ kind: 'contract', onSaved: (row) => navigate(`/legal/contracts/${row.id}`) })}><Handshake aria-hidden />Add contract</button>
            <button type="button" onClick={() => navigate('/legal/signatures?new=signature')} disabled={!data.contracts.length} title={data.contracts.length ? undefined : 'Add a contract first'}><PenLine aria-hidden />Record signature</button>
            <button type="button" onClick={() => api.openForm({ kind: 'compliance', onSaved: (row) => navigate(`/legal/compliance?focus=${row.id}`) })}><ClipboardCheck aria-hidden />Add compliance requirement</button>
          </div>
        </section>

        <OrganizationStatus />
      </aside>
    </div>
  </div>;
}

function Quiet({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="lgo-quiet"><Icon aria-hidden /><div><strong>{title}</strong>{children && <p>{children}</p>}{action}</div></div>;
}

/** Needs-attention rows, shared by the overview and the full Needs Attention page. Priority shows only where the record stores one. */
export function AttentionList({ items }: { items: AttentionItem[] }) {
  const { userName } = useLegal();
  const today = todayIso();
  return <div className="lgo-surface lgo-table" role="table" aria-label="Matters needing attention">
    <div className="lgo-tr lgo-th" role="row"><span role="columnheader">Matter</span><span role="columnheader">Due</span><span role="columnheader">Responsible</span><span role="columnheader">Priority</span></div>
    {items.map((item) => <A key={item.key} href={item.href} className="lgo-tr lgo-attention-row">
      <span role="cell" className="lgo-matter"><i className="lgo-dot" data-tone={TONE_DOT[item.tone]} aria-hidden />
        <span className="lgo-doc-main"><strong>{item.title}</strong><small><span className="lgo-tone" data-tone={TONE_DOT[item.tone]}>{TONE_LABEL[item.tone]}</span> · {item.area} · {item.detail}</small></span></span>
      <span role="cell" className="lgo-when" data-tone={dueTone(item.due, today)}>{item.due ? dayParts(item.due)?.label : <span className="lgo-none">—</span>}</span>
      <span role="cell" className="lgo-person">{item.ownerId ? userName(item.ownerId) : <span className="lgo-none">Unassigned</span>}</span>
      <span role="cell">{item.priority ? <span className="lgo-priority" data-priority={item.priority}>{humanize(item.priority)}</span> : <span className="lgo-none">—</span>}</span>
    </A>)}
  </div>;
}

function OrganizationStatus() {
  const { data } = useLegal();
  const today = todayIso();
  const entity = data.entities.find((row) => row.is_primary) ?? data.entities[0];
  const core: [string, string][] = [['articles', 'Articles'], ['bylaws', 'Bylaws'], ['fiscal_sponsorship', 'Fiscal sponsorship'], ['tax_exemption', 'Tax exemption']];
  const handled = core.filter(([kind]) => data.governance.some((row) => row.kind === kind && !['superseded'].includes(str(row.status))));
  const missing = core.filter((item) => !handled.includes(item)).map(([, label]) => label);
  const active = data.policies.filter((row) => row.status === 'active');
  const renewing = active.filter((row) => row.expiration_date && daysUntil(str(row.expiration_date), today) <= 30);
  const compliance = complianceHealth(data);
  const openMatters = data.matters.filter(isOpenMatter);
  const rows: { label: string; value: string; health: Health; href: string; icon: LucideIcon }[] = [
    { label: 'Organization records', icon: Building2, href: '/legal/governance', value: entity ? `${str(entity.name)} · ${humanize(str(entity.status))}` : 'No organization record yet', health: entity ? 'good' : 'none' },
    { label: 'Governance documents', icon: Landmark, href: '/legal/governance/bylaws',
      value: handled.length ? `${handled.length} of ${core.length} recorded${missing.length ? ` · ${missing.join(', ')} missing` : ''}` : 'None recorded', health: handled.length === core.length ? 'good' : handled.length ? 'attention' : 'none' },
    { label: 'Insurance coverage', icon: ShieldCheck, href: '/legal/insurance',
      value: active.length ? `${active.length} active ${active.length === 1 ? 'policy' : 'policies'}${renewing.length ? ` · ${renewing.length} renewing soon` : ''}` : 'No active policies recorded', health: active.length ? renewing.length ? 'attention' : 'good' : 'none' },
    { label: 'Compliance records', icon: ClipboardCheck, href: '/legal/compliance',
      value: compliance.health === 'none' ? 'No requirements recorded' : `${compliance.verified} of ${compliance.applicable} verified · ${compliance.label.toLowerCase()}`, health: compliance.health },
    { label: 'Incidents & matters', icon: Siren, href: '/legal/matters', value: openMatters.length ? `${openMatters.length} open` : data.matters.length ? 'None open' : 'None recorded', health: openMatters.length ? 'attention' : data.matters.length ? 'good' : 'none' },
  ];
  return <section aria-labelledby="lgo-org">
    <header><h2 id="lgo-org">Organization</h2></header>
    <ul className="lgo-status">{rows.map(({ label, value, health, href, icon: Icon }) => <li key={label}><A href={href} className="lgo-status-row">
      <Icon aria-hidden /><span className="lgo-doc-main"><strong>{label}</strong><small>{value}</small></span>
      <span className="lgo-health" data-health={health}><i aria-hidden />{HEALTH_LABEL[health]}</span>
    </A></li>)}</ul>
  </section>;
}

const NEW_DOCUMENT: { label: string; hint: string; icon: LucideIcon; run: (api: ReturnType<typeof useLegal>) => void }[] = [
  { label: 'Upload a document', hint: 'PDF, Word, images or text', icon: Upload, run: () => navigate('/legal/documents?new=upload') },
  { label: 'Upload a policy', hint: 'Code of conduct, handbook, safety', icon: BookText, run: () => navigate('/legal/documents?view=policies&new=upload') },
  { label: 'Link from Files', hint: 'Keep the file where it is', icon: FolderOpen, run: () => navigate('/legal/documents?new=link') },
  { label: 'Draft from a template', hint: 'Creates a contract draft PDF', icon: FileText, run: () => navigate('/legal/contracts/templates') },
  { label: 'Add a contract', hint: 'Track an agreement and its parties', icon: Handshake, run: (api) => api.openForm({ kind: 'contract', onSaved: (row) => navigate(`/legal/contracts/${row.id}`) }) },
];

function NewDocumentMenu() {
  const api = useLegal();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return <div className="lg-menu lgo-new" ref={box} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
    <button type="button" className="lg-button lg-primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><Plus aria-hidden />New document<ChevronDown aria-hidden /></button>
    {open && <ul className="lg-popover lgo-new-menu" role="menu">{NEW_DOCUMENT.map(({ label, hint, icon: Icon, run }) => <li key={label} role="none">
      <button type="button" role="menuitem" onClick={() => { setOpen(false); run(api); }}><Icon aria-hidden /><span><strong>{label}</strong><small>{hint}</small></span></button>
    </li>)}</ul>}
  </div>;
}

export function AttentionPage() {
  const { data, me } = useLegal();
  const items = useMemo(() => attentionItems(data), [data]);
  const [tone, setTone] = useState('');
  const [area, setArea] = useState('');
  const [mine, setMine] = useState(false);
  const areas = [...new Set(items.map((item) => item.area))].sort().map((value) => ({ value, label: value }));
  const rows = items.filter((item) => (!tone || item.tone === tone) && (!area || item.area === area) && (!mine || item.ownerId === me.id));
  const byTone = (Object.keys(TONE_LABEL) as AttentionTone[]).map((key) => ({ key, items: rows.filter((item) => item.tone === key) })).filter((group) => group.items.length);
  return <>
    <PageHeader title="Needs Attention" description="Outstanding tasks, overdue requirements, missing documents, expiring agreements and upcoming renewals, worked out from your legal records." />
    <div className="lg-toolbar">
      <FilterSelect label="Type" value={tone} onChange={setTone} options={(Object.keys(TONE_LABEL) as AttentionTone[]).map((key) => ({ value: key, label: TONE_LABEL[key] }))} all="All types" />
      <FilterSelect label="Area" value={area} onChange={setArea} options={areas} all="All areas" />
      <label className="lg-check-inline"><input type="checkbox" checked={mine} onChange={(event) => setMine(event.target.checked)} />Assigned to me</label>
      <span className="lg-muted lg-count">{rows.length} item{rows.length === 1 ? '' : 's'}</span>
    </div>
    {byTone.length ? byTone.map((group) => <section key={group.key} className="lgo-section" aria-labelledby={`att-${group.key}`}>
      <header><h2 id={`att-${group.key}`}>{TONE_LABEL[group.key]}<span>{group.items.length}</span></h2></header>
      <AttentionList items={group.items} />
    </section>) : <Panel><Empty title={items.length ? 'Nothing matches these filters' : 'Nothing needs attention'}>
      {items.length ? 'Clear a filter to see more.' : 'When records are added, anything overdue, missing or waiting for review is listed here.'}</Empty></Panel>}
  </>;
}

const DEADLINE_VIEWS = [{ id: 'upcoming', label: 'Open' }, { id: 'overdue', label: 'Overdue' }, { id: 'closed', label: 'Done and dismissed' }, { id: 'all', label: 'All' }];

export function DeadlinesPage() {
  const { data, openForm, patch, userName } = useLegal();
  const [view, setView] = useState('upcoming');
  const [kind, setKind] = useState('');
  const [owner, setOwner] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Row | null>(null);
  const focus = focusParam();
  const today = todayIso();
  const owners = [...new Set(data.deadlines.map((row) => str(row.owner_id)).filter(Boolean))].map((id) => ({ value: id, label: userName(id) }));
  const rows = data.deadlines.filter((row) => {
    if (view === 'upcoming' && row.status !== 'open') return false;
    if (view === 'overdue' && !(row.status === 'open' && daysUntil(str(row.due_on), today) < 0)) return false;
    if (view === 'closed' && row.status === 'open') return false;
    return (!kind || row.kind === kind) && (!owner || row.owner_id === owner) && (!query.trim() || str(row.title).toLowerCase().includes(query.trim().toLowerCase()));
  }).sort((a, b) => str(a.due_on).localeCompare(str(b.due_on)));
  useEffect(() => { if (focus) document.querySelector(`[data-selected]`)?.scrollIntoView({ block: 'center' }); }, [focus]);
  const counts = { upcoming: data.deadlines.filter((row) => row.status === 'open').length, overdue: data.deadlines.filter((row) => row.status === 'open' && daysUntil(str(row.due_on), today) < 0).length };

  return <>
    <PageHeader title="Deadlines" description="Contract expirations and renewals, insurance renewals, filings, certifications, reviews and IP dates. Reminders go to the responsible person and the deadlines appear in the Flown Calendar."
      actions={<Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'deadline', title: 'Add a deadline' })}>Add deadline</Button>} />
    <Tabs label="Deadline views" value={view} onChange={setView} tabs={DEADLINE_VIEWS.map((tab) => ({ ...tab, count: tab.id === 'upcoming' ? counts.upcoming : tab.id === 'overdue' ? counts.overdue : undefined }))} />
    <div className="lg-toolbar">
      <SearchBox value={query} onChange={setQuery} placeholder="Search deadlines" />
      <FilterSelect label="Type" value={kind} onChange={setKind} options={OPTIONS.deadlineKind} all="All types" />
      <FilterSelect label="Responsible person" value={owner} onChange={setOwner} options={owners} all="Everyone" />
    </div>
    <Panel>
      <DataTable label="Deadlines" rows={rows} selectedId={focus} columns={[
        { key: 'due', label: 'Due', render: (row) => <DueText date={row.due_on} done={row.status !== 'open'} /> },
        { key: 'title', label: 'Deadline', render: (row) => { const href = recordHref(str(row.source_type), str(row.source_id), data); return <div className="lg-cell-main"><strong>{str(row.title)}</strong>{href ? <A href={href}>Open source record</A> : <span className="lg-muted">Added manually</span>}</div>; } },
        { key: 'kind', label: 'Type', render: (row) => humanize(str(row.kind)) },
        { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
        { key: 'reminders', label: 'Reminders', render: (row) => (row.reminder_days as number[] | null)?.length ? `${(row.reminder_days as number[]).join(', ')} days before` : <span className="lg-muted">None</span> },
        { key: 'status', label: 'Status', render: (row) => <Badge value={row.status === 'open' && daysUntil(str(row.due_on), today) < 0 ? 'overdue' : str(row.status)} label={row.status === 'open' && daysUntil(str(row.due_on), today) < 0 ? 'Overdue' : undefined} /> },
        { key: 'actions', label: 'Actions', className: 'lg-actions-cell', render: (row) => <span className="lg-actions">
          {row.status === 'open' ? <>
            <button type="button" className="lg-icon-button" aria-label={`Mark ${str(row.title)} done`} title="Mark done" onClick={() => void patch('legal_deadlines', row.id, { status: 'done' }, 'Deadline marked done.')}><Check /></button>
            <button type="button" className="lg-icon-button" aria-label={`Dismiss ${str(row.title)}`} title="Dismiss" onClick={() => void patch('legal_deadlines', row.id, { status: 'dismissed' }, 'Deadline dismissed.')}><X /></button>
          </> : <button type="button" className="lg-icon-button" aria-label={`Reopen ${str(row.title)}`} title="Reopen" onClick={() => void patch('legal_deadlines', row.id, { status: 'open' }, 'Deadline reopened.')}><RotateCcw /></button>}
          <button type="button" className="lg-icon-button" aria-label={`Edit ${str(row.title)}`} title="Edit" onClick={() => row.auto ? setEditing(row) : openForm({ kind: 'deadline', record: row })}><Pencil /></button>
        </span> },
      ]} empty={<Empty title={data.deadlines.length ? 'No deadlines in this view' : 'No deadlines yet'}>
        {data.deadlines.length ? 'Try another view or filter.' : 'Add dates to contracts, policies, compliance requirements, filings and IP records, or add a deadline here.'}</Empty>} />
    </Panel>
    {editing && <ReminderDialog row={editing} onClose={() => setEditing(null)} />}
  </>;
}

/** Deadlines created from another record take their title and date from it; only reminders, owner and notes are edited here. */
function ReminderDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const { patch, users } = useLegal();
  const [days, setDays] = useState(((row.reminder_days as number[] | null) ?? []).join(', '));
  const [owner, setOwner] = useState(str(row.owner_id));
  const [notes, setNotes] = useState(str(row.notes));
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = days.trim() ? parseReminders(days) : [];
    if (typeof parsed === 'string') { setError(parsed); return; }
    const message = await patch('legal_deadlines', row.id, { reminder_days: parsed, owner_id: owner || null, notes: notes.trim() }, 'Reminders saved.');
    if (message) setError(message); else onClose();
  };
  return <Modal title="Deadline reminders" onClose={onClose} onSubmit={submit}
    footer={<><Button kind="quiet" onClick={onClose}>Cancel</Button><Button kind="primary" type="submit">Save</Button></>}>
    <p className="lg-muted">{str(row.title)} · due {formatDate(row.due_on)}. Change the date on the source record.</p>
    <div className="lg-form-grid">
      <label className="lg-field lg-wide"><span>Remind this many days before</span><input value={days} onChange={(event) => { setDays(event.target.value); setError(''); }} placeholder="30, 7, 1" aria-describedby="reminder-help" />
        <small id="reminder-help">Comma-separated, up to 8 values from 0 to 365. Reminders go to the responsible person.</small></label>
      <label className="lg-field"><span>Responsible person</span><select value={owner} onChange={(event) => setOwner(event.target.value)}>
        <option value="">Unassigned</option>{users.filter((user) => user.accountStatus !== 'removed').map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
      <label className="lg-field lg-wide"><span>Notes</span><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}
