import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUp, Building2, CalendarClock, CalendarDays, CircleDot, Columns3, FileText, GitCommitHorizontal, Inbox, LifeBuoy,
  List, Mail, MessageSquare, MoreHorizontal, Phone, Plus, Search, Target, Trophy, UserPlus, Users, Video,
} from 'lucide-react';
import { useCrm } from './crmContext';
import { Avatar, CloseDialog, CrmLink, StagePill } from './CrmViews';
import {
  PIPELINES, PIPELINE_IDS, activityFeed, filterPipeline, formatDate, formatMoney, formatUsd, humanize, isOverdue, lastUpdated, pipelineValue,
  sortPipeline, stageLabel, stageOutcome, todayIso, upcomingDates, type CrmOpportunity, type Pipeline, type PipelineSort,
} from './crmModel';
import './crmOverview.css';

const TAB_LABELS: Record<Pipeline, string> = { customer: 'Customers', sponsor: 'Sponsors', grant: 'Grant Funders', partner: 'Partners' };
const SORTS: { id: PipelineSort; label: string; direction: 'asc' | 'desc' }[] = [
  { id: 'recent', label: 'Recently updated', direction: 'desc' }, { id: 'value', label: 'Value', direction: 'desc' }, { id: 'next', label: 'Next action', direction: 'asc' },
];
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = (value: string | null | undefined) => {
  if (!value) return '';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? '' : shortDate.format(date);
};
/** "4m", "3h", "2d", then a date: compact enough for a rail. */
function ago(value: string, now = Date.now()) {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return '';
  const minutes = Math.round((now - time) / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 24 * 7) return `${Math.round(minutes / 1440)}d`;
  return dayLabel(value);
}
const feedIcons: Record<string, typeof Users> = {
  note: FileText, call: Phone, email: Mail, meeting: Video, follow_up: CalendarClock, stage_change: GitCommitHorizontal,
  new_opportunity: Target, new_company: Building2, new_contact: UserPlus,
};

function Quiet({ icon: Icon, title, children, action }: { icon: typeof Users; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="crmo-quiet"><Icon aria-hidden="true" /><div><strong>{title}</strong>{children && <p>{children}</p>}{action}</div></div>;
}

export function Overview() {
  const { data, open, canEdit } = useCrm();
  const openRows = data.opportunities.filter((row) => stageOutcome(row.pipeline, row.stage) === 'open');
  const value = pipelineValue(openRows);
  const year = String(new Date().getFullYear());
  const won = data.opportunities.filter((row) => stageOutcome(row.pipeline, row.stage) === 'won' && row.stage_changed_at?.startsWith(year));
  const wonValue = pipelineValue(won);
  const leads = data.contacts.filter((person) => person.lifecycle === 'lead');
  const metrics: { label: string; value: string; note: string; icon: typeof Users; href: string }[] = [
    { label: 'Open opportunities', value: String(openRows.length), note: 'Across all four pipelines', icon: Target, href: '/crm/opportunities' },
    { label: 'Total pipeline value', value: value.known ? formatUsd(value.total) : '—',
      note: !openRows.length ? 'No open opportunities' : value.unknown ? `${value.unknown} without a USD amount` : 'All open amounts known', icon: CircleDot, href: '/crm/opportunities' },
    { label: 'Won this year', value: String(won.length), note: won.length && wonValue.known ? `${formatUsd(wonValue.total)} known value` : 'Installed, received, awarded or active', icon: Trophy, href: '/crm/opportunities?status=won' },
    { label: 'Leads to qualify', value: String(leads.length), note: 'Contacts marked as leads', icon: UserPlus, href: '/crm/contacts?status=lead' },
  ];
  return <div className="crmo">
    <header className="crmo-header">
      <div><h1>CRM</h1><p>Manage relationships, opportunities, sponsors, and strategic partnerships.</p></div>
      {canEdit && <button type="button" className="crmo-primary" onClick={() => open({ kind: 'opportunity' })}><Plus aria-hidden="true" /> New opportunity</button>}
    </header>
    <section className="crmo-metrics" aria-label="CRM summary">
      {metrics.map(({ label, value: figure, note, icon: Icon, href }) => <CrmLink key={label} href={href} className="crmo-metric">
        <span className="crmo-metric-label"><Icon aria-hidden="true" />{label}</span><strong>{figure}</strong><small>{note}</small>
      </CrmLink>)}
    </section>
    <div className="crmo-layout">
      <PipelineSection />
      <Rail />
    </div>
  </div>;
}

function PipelineSection() {
  const { data, users, open, canEdit, userName, moveStage } = useCrm();
  const [pipeline, setPipeline] = useState<Pipeline>('customer');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState('');
  const [owner, setOwner] = useState('');
  const [sort, setSort] = useState<{ id: PipelineSort; direction: 'asc' | 'desc' }>({ id: 'recent', direction: 'desc' });
  const [closing, setClosing] = useState<CrmOpportunity>();
  const [dragging, setDragging] = useState<string>();
  const [over, setOver] = useState<string>();
  const names = useMemo(() => ({
    org: (id: string | null) => data.orgs.find((row) => row.id === id)?.name ?? '',
    contact: (id: string | null) => data.contacts.find((row) => row.id === id)?.name ?? '',
    owner: (id: string | null) => (id && users.find((user) => user.id === id)?.name) || '',
  }), [data.orgs, data.contacts, users]);
  const config = PIPELINES[pipeline];
  const inPipeline = data.opportunities.filter((row) => row.pipeline === pipeline);
  const openInPipeline = inPipeline.filter((row) => stageOutcome(pipeline, row.stage) === 'open');
  const pipelineTotal = pipelineValue(openInPipeline);
  const rows = sortPipeline(filterPipeline(data.opportunities, { pipeline, query, stage, owner }, names), sort.id, sort.direction, names);
  const filtered = !!(query.trim() || stage || owner);
  const owners = users.filter((user) => data.opportunities.some((row) => row.owner_id === user.id));
  const switchPipeline = (next: Pipeline) => { setPipeline(next); setStage(''); };
  const move = (row: CrmOpportunity, target: string) => {
    if (row.stage === target) return;
    if (config.lost === target) setClosing(row); else void moveStage(row, target);
  };
  const drop = (event: DragEvent, target: string) => {
    event.preventDefault();
    const row = data.opportunities.find((item) => item.id === event.dataTransfer.getData('text/plain'));
    setDragging(undefined); setOver(undefined);
    if (row && row.pipeline === pipeline) move(row, target);
  };
  const sortHeader = (id: PipelineSort, label: string, numeric?: boolean) => {
    const active = sort.id === id;
    return <th scope="col" className={numeric ? 'crmo-num' : undefined} aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => setSort(active ? { id, direction: sort.direction === 'asc' ? 'desc' : 'asc' } : { id, direction: ['recent', 'value'].includes(id) ? 'desc' : 'asc' })}>
        {label}{active && (sort.direction === 'asc' ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />)}
      </button>
    </th>;
  };
  const columns = config.stages.filter(({ id }) => !stage || id === stage);
  const empty = !inPipeline.length
    ? <Quiet icon={Target} title="No opportunities yet" action={canEdit && <button type="button" className="crmo-ghost" onClick={() => open({ kind: 'opportunity', defaults: { pipeline, stage: config.stages[0].id } })}><Plus aria-hidden="true" /> New {config.record.toLowerCase()} opportunity</button>}>
      Create an opportunity to start tracking a relationship.</Quiet>
    : <Quiet icon={Search} title="No opportunities match" action={<button type="button" className="crmo-ghost" onClick={() => { setQuery(''); setStage(''); setOwner(''); }}>Clear filters</button>}>
      Try a different search, stage or owner.</Quiet>;

  return <section className="crmo-pipeline" aria-labelledby="crmo-pipeline-title">
    <h2 id="crmo-pipeline-title" className="sr-only">Pipelines</h2>
    <div className="crmo-tabs" role="tablist" aria-label="Pipeline">
      {PIPELINE_IDS.map((id) => <button key={id} type="button" role="tab" id={`crmo-tab-${id}`} aria-selected={pipeline === id} aria-controls="crmo-pipeline-panel" onClick={() => switchPipeline(id)}>
        {TAB_LABELS[id]}<span>{data.opportunities.filter((row) => row.pipeline === id && stageOutcome(id, row.stage) === 'open').length}</span>
      </button>)}
    </div>
    <div id="crmo-pipeline-panel" role="tabpanel" aria-labelledby={`crmo-tab-${pipeline}`} className="crmo-panel">
      <div className="crmo-summary">
        <div>
          <h3>{config.label}</h3>
          <p>{openInPipeline.length} open · {pipelineTotal.known ? formatUsd(pipelineTotal.total) : 'no amounts yet'}{pipelineTotal.unknown && pipelineTotal.known ? ` · ${pipelineTotal.unknown} without an amount` : ''}</p>
        </div>
        <div className="crmo-switch" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}><Columns3 aria-hidden="true" /> Board</button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><List aria-hidden="true" /> List</button>
        </div>
      </div>
      <div className="crmo-toolbar">
        <label className="crmo-search"><Search aria-hidden="true" /><input type="search" aria-label="Search opportunities" placeholder="Search opportunities" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <select aria-label="Pipeline" value={pipeline} onChange={(event) => switchPipeline(event.target.value as Pipeline)}>
          {PIPELINE_IDS.map((id) => <option key={id} value={id}>{TAB_LABELS[id]}</option>)}
        </select>
        <select aria-label="Stage" value={stage} onChange={(event) => setStage(event.target.value)}>
          <option value="">All stages</option>{config.stages.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="Owner" value={owner} onChange={(event) => setOwner(event.target.value)}>
          <option value="">All owners</option>{owners.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}<option value="none">Unassigned</option>
        </select>
        <select aria-label="Sort" value={SORTS.some(({ id }) => id === sort.id) ? sort.id : ''} onChange={(event) => {
          const next = SORTS.find(({ id }) => id === event.target.value);
          if (next) setSort({ id: next.id, direction: next.direction });
        }}>
          {!SORTS.some(({ id }) => id === sort.id) && <option value="" disabled>Custom sort</option>}
          {SORTS.map(({ id, label }) => <option key={id} value={id}>Sort: {label}</option>)}
        </select>
        <span className="crmo-count" role="status">{filtered ? `${rows.length} ${rows.length === 1 ? 'record matches' : 'records match'}` : ''}</span>
      </div>
      {!rows.length && (view === 'list' || !inPipeline.length) ? <div className="crmo-empty">{empty}</div>
        : view === 'board' ? <div className="crmo-board" role="list" aria-label={`${config.plural} by stage`}>
          {columns.map(({ id, label }) => {
            const cards = rows.filter((row) => row.stage === id);
            const total = pipelineValue(cards);
            const outcome = stageOutcome(pipeline, id);
            return <div key={id} role="listitem" className="crmo-column" data-outcome={outcome} data-over={over === id || undefined} aria-label={`${label}, ${cards.length}`}
              onDragOver={canEdit ? (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (over !== id) setOver(id); } : undefined}
              onDragLeave={canEdit ? (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(undefined); } : undefined}
              onDrop={canEdit ? (event) => drop(event, id) : undefined}>
              <header>
                <h4>{label}<span>{cards.length}</span></h4>
                <small>{total.known ? formatUsd(total.total) : cards.length ? 'No amounts' : ''}</small>
              </header>
              {cards.length ? <ul>{cards.map((row) => <li key={row.id}>
                <OpportunityCard row={row} org={names.org(row.organization_id)} owner={row.owner_id ? userName(row.owner_id) : ''} dragging={dragging === row.id}
                  canEdit={canEdit} stages={config.stages} onMove={(target) => move(row, target)}
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', row.id); event.dataTransfer.effectAllowed = 'move'; setDragging(row.id); }}
                  onDragEnd={() => { setDragging(undefined); setOver(undefined); }} />
              </li>)}</ul> : <p className="crmo-column-empty">{filtered ? 'No matches' : 'No records'}</p>}
            </div>;
          })}
        </div>
          : <div className="crmo-table-wrap" role="region" aria-label={`${config.plural} table`} tabIndex={0}>
            <table className="crmo-table">
              <thead><tr>
                {sortHeader('name', 'Opportunity')}{sortHeader('organization', 'Organization')}{sortHeader('contact', 'Contact')}{sortHeader('stage', 'Stage')}
                {sortHeader('value', 'Est. value', true)}{sortHeader('owner', 'Owner')}{sortHeader('next', 'Next action')}{sortHeader('recent', 'Last updated')}
              </tr></thead>
              <tbody>{rows.map((row) => {
                const overdue = isOverdue(row.next_step_due) && stageOutcome(row.pipeline, row.stage) === 'open';
                return <tr key={row.id}>
                  <th scope="row"><CrmLink href={`/crm/opportunities/${row.id}`} className="crmo-row-link">{row.name}</CrmLink></th>
                  <td>{names.org(row.organization_id) || <span className="crmo-none">—</span>}</td>
                  <td>{names.contact(row.contact_id) || <span className="crmo-none">—</span>}</td>
                  <td><StagePill opportunity={row} /></td>
                  <td className="crmo-num">{formatMoney(row.amount, row.currency)}{row.in_kind && <small>+ in-kind</small>}</td>
                  <td>{row.owner_id ? <span className="crmo-owner"><Avatar name={userName(row.owner_id)} />{userName(row.owner_id)}</span> : <span className="crmo-none">Unassigned</span>}</td>
                  <td>{row.next_step ? <span className="crmo-next"><span>{row.next_step}</span>{row.next_step_due && <time data-overdue={overdue || undefined}>{formatDate(row.next_step_due)}</time>}</span> : <span className="crmo-none">—</span>}</td>
                  <td className="crmo-muted">{formatDate(lastUpdated(row))}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
    </div>
    {closing && <CloseDialog title={`Mark ${stageLabel(closing.pipeline, PIPELINES[closing.pipeline].lost).toLowerCase()}`} onClose={() => setClosing(undefined)}
      onSubmit={async (reason) => { await moveStage({ ...closing, lost_reason: reason }, PIPELINES[closing.pipeline].lost); setClosing(undefined); }} />}
  </section>;
}

function OpportunityCard({ row, org, owner, canEdit, stages, dragging, onMove, onDragStart, onDragEnd }: {
  row: CrmOpportunity; org: string; owner: string; canEdit: boolean; stages: { id: string; label: string }[]; dragging: boolean;
  onMove: (stage: string) => void; onDragStart: (event: DragEvent) => void; onDragEnd: () => void;
}) {
  const overdue = isOverdue(row.next_step_due) && stageOutcome(row.pipeline, row.stage) === 'open';
  const menu = useRef<HTMLDetailsElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // The board scrolls sideways, which would clip an absolutely placed menu, so the menu is fixed to the viewport and closes on scroll or an outside click.
  useEffect(() => {
    const details = menu.current;
    const list = details?.querySelector<HTMLElement>('[role=menu]');
    if (!menuOpen || !details || !list) return;
    const box = details.querySelector('summary')!.getBoundingClientRect();
    const width = list.offsetWidth;
    // A transformed ancestor becomes the containing block of a fixed element, so measure where (0, 0) lands and offset from it.
    list.style.left = '0px'; list.style.top = '0px';
    const origin = list.getBoundingClientRect();
    const left = Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8));
    const top = box.bottom + list.offsetHeight + 12 > window.innerHeight ? Math.max(8, box.top - list.offsetHeight - 4) : box.bottom + 4;
    list.style.left = `${left - origin.left}px`;
    list.style.top = `${top - origin.top}px`;
    const close = () => { details.open = false; };
    const outside = (event: PointerEvent) => { if (!details.contains(event.target as Node)) close(); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); document.removeEventListener('pointerdown', outside); };
  }, [menuOpen]);
  return <article className="crmo-card" draggable={canEdit} data-dragging={dragging || undefined} onDragStart={canEdit ? onDragStart : undefined} onDragEnd={canEdit ? onDragEnd : undefined}>
    <div className="crmo-card-top">
      <span className="crmo-card-org">{org || 'No organization'}</span>
      {canEdit && <details ref={menu} className="crmo-move" onToggle={(event) => setMenuOpen((event.currentTarget as HTMLDetailsElement).open)} onKeyDown={(event) => { if (event.key === 'Escape') (event.currentTarget as HTMLDetailsElement).open = false; }}>
        <summary aria-label={`Move ${row.name} to another stage`}><MoreHorizontal aria-hidden="true" /></summary>
        <div role="menu" aria-label="Move to stage">{stages.map((item) => <button key={item.id} type="button" role="menuitem" disabled={item.id === row.stage}
          onClick={(event) => { (event.currentTarget.closest('details') as HTMLDetailsElement).open = false; onMove(item.id); }}>
          {item.id === row.stage ? `${item.label} (current)` : `Move to ${item.label}`}</button>)}</div>
      </details>}
    </div>
    <CrmLink href={`/crm/opportunities/${row.id}`} className="crmo-card-title">{row.name}</CrmLink>
    <div className="crmo-card-meta">
      <strong>{row.amount != null ? formatMoney(row.amount, row.currency) : row.in_kind ? 'In-kind' : '—'}</strong>
      {row.next_step_due && <time data-overdue={overdue || undefined} title={row.next_step ?? 'Next step'}><CalendarDays aria-hidden="true" />{dayLabel(row.next_step_due)}</time>}
      {owner ? <span className="crmo-card-owner" title={owner}><Avatar name={owner} /><span className="sr-only">Owner: {owner}</span></span> : <span className="crmo-card-owner crmo-none" title="Unassigned">—</span>}
    </div>
  </article>;
}

function Rail() {
  const { data, showContact, showCompany } = useCrm();
  const today = todayIso();
  const dated = upcomingDates(data.opportunities, data.contracts).filter((item) => item.date >= today || isOverdue(item.date))
    .map((item) => ({ ...item, kind: item.id.startsWith('contract-') ? 'renewal' : item.id.endsWith('-next') ? 'next' : 'deadline' }));
  const followUps = data.activity.filter((item) => item.follow_up_at && !item.follow_up_done).map((item) => ({
    id: `follow-${item.id}`, label: 'Follow-up', date: item.follow_up_at!.slice(0, 10), title: item.subject, kind: 'follow_up',
    href: item.opportunity_id ? `/crm/opportunities/${item.opportunity_id}` : '/crm/activity',
  }));
  const upcoming = [...dated, ...followUps].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  const leads = data.contacts.filter((person) => person.lifecycle === 'lead').sort((a, b) => b.created_at.localeCompare(a.created_at));
  const feed = activityFeed(data, 7);
  const openSupport = data.support?.filter((item) => !['closed', 'resolved'].includes(item.status)) ?? null;
  const upcomingIcon = { renewal: FileText, next: Target, deadline: CalendarDays, follow_up: CalendarClock } as Record<string, typeof Users>;
  return <aside className="crmo-rail" aria-label="Follow-ups and activity">
    <section aria-labelledby="crmo-upcoming">
      <header><h2 id="crmo-upcoming">Upcoming</h2>{upcoming.length > 0 && <span>{upcoming.length}</span>}</header>
      {upcoming.length ? <ul className="crmo-feed">{upcoming.map((item) => {
        const Icon = upcomingIcon[item.kind] ?? CalendarDays;
        const overdue = isOverdue(item.date, today);
        return <li key={item.id}><CrmLink href={item.href} className="crmo-feed-item">
          <Icon aria-hidden="true" /><span><strong>{item.title}</strong><small>{item.label}</small></span>
          <time data-overdue={overdue || undefined}>{overdue ? 'Overdue' : item.date === today ? 'Today' : dayLabel(item.date)}</time>
        </CrmLink></li>;
      })}</ul> : <Quiet icon={CalendarDays} title="You're all caught up">Upcoming follow-ups and deadlines will appear here.</Quiet>}
    </section>
    <section aria-labelledby="crmo-leads">
      <header><h2 id="crmo-leads">New leads</h2>{leads.length > 0 && <CrmLink href="/crm/contacts?status=lead" className="crmo-more">All {leads.length} <ArrowRight aria-hidden="true" /></CrmLink>}</header>
      {leads.length ? <ul className="crmo-feed">{leads.slice(0, 4).map((person) => <li key={person.id}>
        <button type="button" className="crmo-feed-item" onClick={() => showContact(person.id)}>
          <Avatar name={person.name} /><span><strong>{person.name}</strong><small>{person.pipeline ? `Interested in ${PIPELINES[person.pipeline].plural.toLowerCase()}` : person.source || 'Interest not set'}</small></span>
          <time>{ago(person.created_at)}</time>
        </button>
      </li>)}</ul> : <Quiet icon={Inbox} title="No new leads">Contacts marked as leads will appear here.</Quiet>}
    </section>
    <section aria-labelledby="crmo-activity">
      <header><h2 id="crmo-activity">Recent activity</h2><CrmLink href="/crm/activity" className="crmo-more">View all <ArrowRight aria-hidden="true" /></CrmLink></header>
      {feed.length ? <ul className="crmo-feed">{feed.map((item) => {
        const Icon = feedIcons[item.kind] ?? MessageSquare;
        const content = <><Icon aria-hidden="true" /><span><strong>{item.title}</strong>{item.detail && <small>{item.kind in feedIcons && !item.kind.startsWith('new_') ? `${humanize(item.kind)} · ` : ''}{item.detail}</small>}</span><time>{ago(item.at)}</time></>;
        return <li key={item.id}>{item.href ? <CrmLink href={item.href} className="crmo-feed-item">{content}</CrmLink>
          : item.contactId ? <button type="button" className="crmo-feed-item" onClick={() => showContact(item.contactId!)}>{content}</button>
            : item.companyId ? <button type="button" className="crmo-feed-item" onClick={() => showCompany(item.companyId!)}>{content}</button>
              : <CrmLink href="/crm/activity" className="crmo-feed-item">{content}</CrmLink>}</li>;
      })}</ul> : <Quiet icon={MessageSquare} title="No activity yet">Calls, notes, stage changes and new records will appear here.</Quiet>}
    </section>
    {openSupport && <CrmLink href="/crm/support" className="crmo-support"><LifeBuoy aria-hidden="true" />
      <span>{openSupport.length ? `${openSupport.length} open support ${openSupport.length === 1 ? 'conversation' : 'conversations'}` : 'No open support conversations'}</span><ArrowRight aria-hidden="true" /></CrmLink>}
  </aside>;
}
