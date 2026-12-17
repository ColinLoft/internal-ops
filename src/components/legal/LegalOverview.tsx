import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLegal } from './legalStore';
import {
  OPTIONS, attentionItems, dashboardStats, daysUntil, formatDate, humanize, isOpenMatter, parseReminders, recordHref, todayIso,
  type AttentionTone, type Row,
} from './legalModel';
import { A, ActivityFeedList, Badge, Button, DataTable, DueText, Empty, FilterSelect, Modal, PageHeader, Panel, SearchBox, Tabs, focusParam, str, type AuditEvent } from './LegalUI';
import { QUICK_ACTIONS } from './legalActions';

const TONE_LABEL: Record<AttentionTone, string> = { overdue: 'Overdue', soon: 'Due soon', missing: 'Missing', review: 'Needs review' };
const TONE_BADGE: Record<AttentionTone, string> = { overdue: 'overdue', soon: 'soon', missing: 'missing', review: 'review' };

export function DashboardPage() {
  const api = useLegal();
  const { data, me } = api;
  const stats = dashboardStats(data);
  const attention = useMemo(() => attentionItems(data), [data]);
  const deadlines = data.deadlines.filter((row) => row.status === 'open').slice().sort((a, b) => str(a.due_on).localeCompare(str(b.due_on))).slice(0, 8);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const changeStamp = data.contracts.length + data.documents.length + data.tasks.length + data.versions.length + data.compliance.length;
  useEffect(() => {
    let live = true;
    void supabase.from('legal_audit_events').select('*').neq('action', 'access').order('id', { ascending: false }).limit(12).then(({ data: rows }) => { if (live) setEvents((rows ?? []) as AuditEvent[]); });
    return () => { live = false; };
  }, [changeStamp, data]);

  const cards = [
    { label: 'Active contracts', value: stats.activeContracts, href: '/legal/contracts?status=active', note: `${data.contracts.length} on record` },
    { label: 'Pending signatures', value: stats.pendingSignatures, href: '/legal/contracts?status=pending_signature', note: 'Awaiting signature' },
    { label: 'Compliance requirements', value: stats.complianceRequirements, href: '/legal/compliance', note: `${stats.complianceVerified} verified compliant` },
    { label: 'Upcoming deadlines', value: stats.upcomingDeadlines, href: '/legal/deadlines', note: stats.overdueDeadlines ? `${stats.overdueDeadlines} overdue` : 'Next 60 days', alert: stats.overdueDeadlines > 0 },
    { label: 'Open legal matters', value: stats.openMatters, href: '/legal/matters', note: 'Incidents and matters' },
    { label: 'Active insurance policies', value: stats.activePolicies, href: '/legal/insurance', note: `${data.policies.length} on record` },
  ];
  const mine = attention.filter((item) => item.ownerId === me.id).length;

  return <>
    <PageHeader title="Legal" description="Manage organizational legal matters, agreements, compliance, and operational requirements." />
    <dl className="lg-stats">{cards.map((card) => <div key={card.label}>
      <dt><A href={card.href} className="lg-stat-link">{card.label}</A></dt>
      <dd>{card.value}</dd>
      <small data-alert={card.alert || undefined}>{card.note}</small>
    </div>)}</dl>

    <div className="lg-dashboard">
      <div className="lg-column">
        <Panel title="Needs attention" id="dash-attention" actions={<A href="/legal/attention">View all {attention.length}<ArrowRight aria-hidden /></A>}>
          {mine > 0 && <p className="lg-muted lg-tight">{mine} assigned to you.</p>}
          {attention.length ? <ul className="lg-attention">{attention.slice(0, 8).map((item) => <li key={item.key}>
            <Badge value={TONE_BADGE[item.tone]} label={TONE_LABEL[item.tone]} />
            <A href={item.href} className="lg-row-link"><strong>{item.title}</strong><span>{item.detail}</span></A>
            <span className="lg-muted lg-area">{item.area}</span>
          </li>)}</ul> : <Empty title="Nothing needs attention">Overdue requirements, missing documents and expiring agreements appear here.</Empty>}
        </Panel>
        <Panel title="Upcoming deadlines" id="dash-deadlines" actions={<A href="/legal/deadlines">All deadlines<ArrowRight aria-hidden /></A>}>
          {deadlines.length ? <ul className="lg-deadline-list">{deadlines.map((row) => <li key={row.id}>
            <DueText date={row.due_on} />
            <A href={`/legal/deadlines?focus=${row.id}`} className="lg-row-link"><strong>{str(row.title)}</strong><span>{humanize(str(row.kind))}</span></A>
          </li>)}</ul> : <Empty title="No open deadlines">Contract, insurance, compliance and filing dates you record become deadlines automatically.</Empty>}
        </Panel>
      </div>
      <div className="lg-column">
        <Panel title="Quick actions" id="dash-quick">
          <div className="lg-quick-grid">{QUICK_ACTIONS.map((action) => <button key={action.label} type="button" className="lg-quick-action" onClick={() => action.run(api)}><Plus aria-hidden />{action.label}</button>)}</div>
        </Panel>
        <LegalOverview />
        <Panel title="Recent activity" id="dash-activity" actions={<A href="/legal/audit">Audit log<ArrowRight aria-hidden /></A>}>
          <ActivityFeedList events={events} />
        </Panel>
      </div>
    </div>
  </>;
}

function LegalOverview() {
  const { data } = useLegal();
  const entity = data.entities.find((row) => row.is_primary) ?? data.entities[0];
  const docKinds: [string, string][] = [['articles', 'Articles of incorporation'], ['bylaws', 'Bylaws'], ['fiscal_sponsorship', 'Fiscal sponsorship'], ['tax_exemption', 'Tax exemption & IRS']];
  const counts = OPTIONS.complianceStatus.map((option) => ({ ...option, count: data.compliance.filter((row) => row.status === option.value).length })).filter((item) => item.count);
  const total = data.compliance.length;
  const covered = OPTIONS.insuranceCategory.filter((option) => data.policies.some((row) => row.category === option.value && row.status === 'active'));
  const openIncidents = data.matters.filter((row) => row.kind === 'incident' && isOpenMatter(row)).length;
  const openMatters = data.matters.filter((row) => row.kind === 'matter' && isOpenMatter(row)).length;
  const activeHolds = data.holds.filter((row) => row.status === 'active').length;
  return <Panel title="Legal overview" id="dash-overview">
    <dl className="lg-overview">
      <div><dt>Organization</dt><dd>{entity ? <><A href="/legal/governance">{str(entity.name)}</A><span>{humanize(str(entity.structure))} · {humanize(str(entity.status))}</span></> : <span className="lg-muted">No organization record yet</span>}</dd></div>
      <div><dt>Governance documents</dt><dd><ul className="lg-checklist">{docKinds.map(([kind, label]) => {
        const has = data.governance.some((row) => row.kind === kind && !['superseded', 'not_applicable'].includes(str(row.status)));
        const na = data.governance.some((row) => row.kind === kind && row.status === 'not_applicable');
        return <li key={kind} data-state={has ? 'yes' : na ? 'na' : 'no'}>{has ? <Check aria-hidden /> : <X aria-hidden />}{label}<span className="lg-muted">{has ? 'Recorded' : na ? 'Not applicable' : 'Not recorded'}</span></li>;
      })}</ul></dd></div>
      <div><dt>Compliance status</dt><dd>{total ? <>
        <div className="lg-bar" role="img" aria-label={counts.map((item) => `${item.label}: ${item.count}`).join(', ')}>
          {counts.map((item) => <span key={item.value} data-status={item.value} style={{ flexGrow: item.count }} />)}
        </div>
        <ul className="lg-legend">{counts.map((item) => <li key={item.value} data-status={item.value}>{item.label} <strong>{item.count}</strong></li>)}</ul>
      </> : <span className="lg-muted">No requirements recorded</span>}</dd></div>
      <div><dt>Insurance coverage records</dt><dd>{covered.length ? <span>{covered.map((option) => option.label).join(', ')}</span> : <span className="lg-muted">No active policies recorded</span>}</dd></div>
      <div><dt>Outstanding matters</dt><dd><span>{openIncidents} open incident{openIncidents === 1 ? '' : 's'} · {openMatters} open matter{openMatters === 1 ? '' : 's'}{activeHolds ? ` · ${activeHolds} active legal hold${activeHolds === 1 ? '' : 's'}` : ''}</span></dd></div>
    </dl>
  </Panel>;
}

export function AttentionPage() {
  const { data, me, userName } = useLegal();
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
    {byTone.length ? byTone.map((group) => <Panel key={group.key} title={`${TONE_LABEL[group.key]} · ${group.items.length}`} id={`att-${group.key}`}>
      <ul className="lg-attention">{group.items.map((item) => <li key={item.key}>
        <Badge value={TONE_BADGE[item.tone]} label={TONE_LABEL[item.tone]} />
        <A href={item.href} className="lg-row-link"><strong>{item.title}</strong><span>{item.detail}</span></A>
        <span className="lg-muted lg-area">{item.area}{item.ownerId ? ` · ${userName(item.ownerId)}` : ''}</span>
      </li>)}</ul>
    </Panel>) : <Panel><Empty title={items.length ? 'Nothing matches these filters' : 'Nothing needs attention'}>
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
