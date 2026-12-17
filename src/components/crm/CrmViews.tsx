import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, ExternalLink, Mail, Pencil, Phone, Plus, Search, Trash2, X } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { useCrm } from './crmContext';
import { CrmDialog } from './CrmForms';
import {
  ACTIVITY_KINDS, LIFECYCLES, OPEN_CONTRACT, PIPELINES, PIPELINE_IDS, formatDate, formatMoney, formatUsd, humanize, initials,
  isOverdue, pipelineValue, progressStages, safeUrl, stageLabel, stageOutcome, todayIso, upcomingDates,
  type CrmActivity, type CrmOpportunity, type Pipeline,
} from './crmModel';

export function CrmLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return <a href={href} className={className} onClick={(event) => followWorkspaceLink(event, href)}>{children}</a>;
}
export function Panel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`crm-panel ${className}`}><header><h2>{title}</h2>{action}</header>{children}</section>;
}
function Pill({ children, tone }: { children: ReactNode; tone?: 'won' | 'lost' | 'open' | 'warn' | 'lead' }) {
  return <span className="crm-pill" data-tone={tone}>{children}</span>;
}
function StagePill({ opportunity }: { opportunity: CrmOpportunity }) {
  return <Pill tone={stageOutcome(opportunity.pipeline, opportunity.stage)}>{stageLabel(opportunity.pipeline, opportunity.stage)}</Pill>;
}
function Avatar({ name }: { name: string }) { return <span className="crm-avatar" aria-hidden="true">{initials(name)}</span>; }
function Empty({ children }: { children: ReactNode }) { return <p className="crm-empty">{children}</p>; }
function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <label className="crm-search"><Search /><input aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}
function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (value: T) => void; items: { id: T; label: string; count?: number }[]; label: string }) {
  return <div className="crm-tabs" role="tablist" aria-label={label}>{items.map((item) =>
    <button key={item.id} type="button" role="tab" aria-selected={value === item.id} onClick={() => onChange(item.id)}>
      {item.label}{item.count !== undefined && <span>{item.count}</span>}
    </button>)}</div>;
}
const matches = (query: string, ...values: (string | null | undefined)[]) => {
  const needle = query.trim().toLowerCase();
  return !needle || values.some((value) => value?.toLowerCase().includes(needle));
};

export function Overview() {
  const { data, open, canEdit, showContact } = useCrm();
  const openRows = data.opportunities.filter((row) => stageOutcome(row.pipeline, row.stage) === 'open');
  const value = pipelineValue(openRows);
  const year = String(new Date().getFullYear());
  const won = data.opportunities.filter((row) => stageOutcome(row.pipeline, row.stage) === 'won' && row.stage_changed_at.startsWith(year));
  const leads = data.contacts.filter((person) => person.lifecycle === 'lead');
  const upcoming = upcomingDates(data.opportunities, data.contracts).filter((item) => item.date >= todayIso() || isOverdue(item.date)).slice(0, 6);
  const openSupport = data.support?.filter((item) => !['closed', 'resolved'].includes(item.status)) ?? null;
  return <>
    <header className="crm-title">
      <div><h1>CRM</h1><p>Customers, sponsors, grant funders and partners in one place.</p></div>
      {canEdit && <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'opportunity' })}><Plus /> New opportunity</button>}
    </header>
    <div className="crm-overview">
      <div className="crm-main">
        <dl className="crm-kpis">
          <div><dt>Open opportunities</dt><dd>{openRows.length}</dd><small>Across all four pipelines</small></div>
          <div><dt>Open value</dt><dd>{value.known ? formatUsd(value.total) : '—'}</dd><small>{value.unknown ? `${value.unknown} without a USD amount` : 'Known USD amounts'}</small></div>
          <div><dt>Won in {year}</dt><dd>{won.length}</dd><small>Installed, received, awarded or active</small></div>
          <div><dt>Leads to qualify</dt><dd>{leads.length}</dd><small>Contacts marked as leads</small></div>
        </dl>
        <Panel title="Pipelines" className="crm-pipelines">
          <ul>{PIPELINE_IDS.map((pipeline) => {
            const rows = openRows.filter((row) => row.pipeline === pipeline);
            const total = pipelineValue(rows);
            const stages = progressStages(pipeline).filter(({ id }) => stageOutcome(pipeline, id) === 'open');
            return <li key={pipeline}>
              <div className="crm-pipeline-head">
                <CrmLink href={`/crm/opportunities?pipeline=${pipeline}`}><strong>{PIPELINES[pipeline].label}</strong></CrmLink>
                <span>{rows.length} open · {total.known ? formatUsd(total.total) : 'no amounts yet'}</span>
              </div>
              <div className="crm-stage-track" role="list" aria-label={`${PIPELINES[pipeline].plural} by stage`}>
                {stages.map(({ id, label }, index) => {
                  const count = rows.filter((row) => row.stage === id).length;
                  return <CrmLink key={id} href={`/crm/opportunities?pipeline=${pipeline}&stage=${id}`} className="crm-stage-cell">
                    <span role="listitem" data-step={index} data-empty={!count || undefined}><strong>{count}</strong>{label}</span>
                  </CrmLink>;
                })}
              </div>
            </li>;
          })}</ul>
        </Panel>
        <Panel title="Recent activity" action={<CrmLink href="/crm/activity" className="crm-inline">View all <ArrowRight /></CrmLink>}>
          <Timeline items={data.activity.slice(0, 5)} compact />
        </Panel>
      </div>
      <aside className="crm-rail">
        <Panel title="Coming up">
          {upcoming.length ? <ul className="crm-list">{upcoming.map((item) => <li key={item.id}>
            <CrmLink href={item.href}><span><strong>{item.title}</strong><small>{item.label}</small></span>
              <time data-overdue={isOverdue(item.date) || undefined}>{isOverdue(item.date) ? 'Overdue · ' : ''}{formatDate(item.date)}</time></CrmLink>
          </li>)}</ul> : <Empty>No dated next steps, deadlines or renewals.</Empty>}
        </Panel>
        <Panel title="New leads" action={<CrmLink href="/crm/contacts?status=lead" className="crm-inline">All leads <ArrowRight /></CrmLink>}>
          {leads.length ? <ul className="crm-list">{leads.slice(0, 5).map((person) => <li key={person.id}>
            <button type="button" onClick={() => showContact(person.id)}><Avatar name={person.name} />
              <span><strong>{person.name}</strong><small>{person.pipeline ? PIPELINES[person.pipeline].plural : 'Interest not set'}</small></span>
              <small>{formatDate(person.created_at)}</small></button>
          </li>)}</ul> : <Empty>No open leads.</Empty>}
        </Panel>
        {openSupport && <Panel title="Open support" action={<CrmLink href="/crm/support" className="crm-inline">Support <ArrowRight /></CrmLink>}>
          {openSupport.length ? <ul className="crm-list">{openSupport.slice(0, 4).map((item) => <li key={item.id}>
            <CrmLink href={`/crm/support?conversation=${item.id}`}><span><strong>{item.subject}</strong><small>{humanize(item.status)}</small></span><small>{formatDate(item.at)}</small></CrmLink>
          </li>)}</ul> : <Empty>No open conversations.</Empty>}
        </Panel>}
      </aside>
    </div>
  </>;
}

export function Contacts() {
  const { data, open, canEdit, showContact, userName } = useCrm();
  const [status, setStatus] = useState<string>(() => new URLSearchParams(location.search).get('status') ?? 'all');
  const [query, setQuery] = useState('');
  const orgName = (id: string | null) => data.orgs.find((org) => org.id === id)?.name ?? '';
  const rows = data.contacts.filter((person) => (status === 'all' || (person.lifecycle ?? 'active') === status)
    && matches(query, person.name, person.email, person.role_title, orgName(person.organization_id)));
  return <>
    <header className="crm-title">
      <div><h1>Contacts</h1><p>Leads and the people you already work with.</p></div>
      {canEdit && <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'contact' })}><Plus /> New contact</button>}
    </header>
    <Tabs label="Contact status" value={status} onChange={setStatus} items={[{ id: 'all', label: 'All', count: data.contacts.length },
      ...LIFECYCLES.map(({ id, label }) => ({ id, label: id === 'lead' ? 'Leads' : label, count: data.contacts.filter((person) => (person.lifecycle ?? 'active') === id).length }))]} />
    <div className="crm-toolbar"><SearchBox label="Search contacts" value={query} onChange={setQuery} /><span>{rows.length} {rows.length === 1 ? 'contact' : 'contacts'}</span></div>
    <div className="crm-table-wrap" role="region" aria-label="Contacts table" tabIndex={0}>
      <table className="crm-table"><thead><tr><th scope="col">Name</th><th scope="col">Company</th><th scope="col">Status</th><th scope="col">Interested in</th><th scope="col">Owner</th><th scope="col">Added</th></tr></thead>
        <tbody>{rows.map((person) => <tr key={person.id}>
          <th scope="row"><button type="button" className="crm-identity" onClick={() => showContact(person.id)}><Avatar name={person.name} /><span><strong>{person.name}</strong><small>{person.email || person.role_title || 'No email'}</small></span></button></th>
          <td>{orgName(person.organization_id) || '—'}</td>
          <td><Pill tone={person.lifecycle === 'lead' ? 'lead' : undefined}>{humanize(person.lifecycle ?? 'active')}</Pill></td>
          <td>{person.pipeline ? PIPELINES[person.pipeline].plural : '—'}</td>
          <td>{userName(person.owner_id)}</td>
          <td>{formatDate(person.created_at)}</td>
        </tr>)}</tbody></table>
    </div>
    {!rows.length && <Empty>{data.contacts.length ? 'No contacts match.' : 'No contacts yet. Add your first lead.'}</Empty>}
  </>;
}

export function Companies() {
  const { data, open, canEdit, showCompany } = useCrm();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const categories = [...new Set(data.orgs.map((org) => org.category))].sort();
  const rows = data.orgs.filter((org) => (category === 'all' || org.category === category) && matches(query, org.name, org.industry, org.website));
  return <>
    <header className="crm-title">
      <div><h1>Companies</h1><p>Organizations behind your contacts, opportunities and contracts.</p></div>
      {canEdit && <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'company' })}><Plus /> New company</button>}
    </header>
    <Tabs label="Company type" value={category} onChange={setCategory} items={[{ id: 'all', label: 'All', count: data.orgs.length },
      ...categories.map((id) => ({ id, label: humanize(id), count: data.orgs.filter((org) => org.category === id).length }))]} />
    <div className="crm-toolbar"><SearchBox label="Search companies" value={query} onChange={setQuery} /><span>{rows.length} {rows.length === 1 ? 'company' : 'companies'}</span></div>
    <div className="crm-table-wrap" role="region" aria-label="Companies table" tabIndex={0}>
      <table className="crm-table"><thead><tr><th scope="col">Company</th><th scope="col">Type</th><th scope="col" className="crm-num">Contacts</th><th scope="col" className="crm-num">Open opportunities</th><th scope="col" className="crm-num">Open contracts</th></tr></thead>
        <tbody>{rows.map((org) => <tr key={org.id}>
          <th scope="row"><button type="button" className="crm-identity" onClick={() => showCompany(org.id)}><Avatar name={org.name} /><span><strong>{org.name}</strong><small>{org.industry || org.website || '—'}</small></span></button></th>
          <td>{humanize(org.category)}</td>
          <td className="crm-num">{data.contacts.filter((person) => person.organization_id === org.id).length}</td>
          <td className="crm-num">{data.opportunities.filter((row) => row.organization_id === org.id && stageOutcome(row.pipeline, row.stage) === 'open').length}</td>
          <td className="crm-num">{data.contracts.filter((row) => row.organization_id === org.id && OPEN_CONTRACT.includes(row.status)).length}</td>
        </tr>)}</tbody></table>
    </div>
    {!rows.length && <Empty>{data.orgs.length ? 'No companies match.' : 'No companies yet.'}</Empty>}
  </>;
}

export function Opportunities() {
  const { data, open, canEdit, userName } = useCrm();
  const params = new URLSearchParams(location.search);
  const [pipeline, setPipeline] = useState<'all' | Pipeline>(() => (PIPELINE_IDS as string[]).includes(params.get('pipeline') ?? '') ? params.get('pipeline') as Pipeline : 'all');
  const [stage, setStage] = useState(() => params.get('stage') ?? '');
  const [outcome, setOutcome] = useState(() => params.get('stage') ? 'all' : 'open');
  const [query, setQuery] = useState('');
  const orgName = (id: string | null) => data.orgs.find((org) => org.id === id)?.name ?? '';
  const rows = data.opportunities.filter((row) => (pipeline === 'all' || row.pipeline === pipeline) && (!stage || row.stage === stage)
    && (outcome === 'all' || stageOutcome(row.pipeline, row.stage) === outcome) && matches(query, row.name, orgName(row.organization_id), row.next_step));
  const value = pipelineValue(rows);
  return <>
    <header className="crm-title">
      <div><h1>Opportunities</h1><p>Every deal, gift, grant and partnership, from first contact to close.</p></div>
      {canEdit && <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'opportunity', defaults: pipeline === 'all' ? undefined : { pipeline, stage: PIPELINES[pipeline].stages[0].id } })}><Plus /> New opportunity</button>}
    </header>
    <Tabs label="Pipeline" value={pipeline} onChange={(next) => { setPipeline(next); setStage(''); }} items={[{ id: 'all' as const, label: 'All', count: data.opportunities.length },
      ...PIPELINE_IDS.map((id) => ({ id, label: PIPELINES[id].plural, count: data.opportunities.filter((row) => row.pipeline === id).length }))]} />
    <div className="crm-toolbar">
      <SearchBox label="Search opportunities" value={query} onChange={setQuery} />
      {pipeline !== 'all' && <select aria-label="Stage" value={stage} onChange={(event) => setStage(event.target.value)}><option value="">All stages</option>
        {PIPELINES[pipeline].stages.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>}
      <select aria-label="Status" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
        <option value="open">Open</option><option value="won">Won</option><option value="lost">Closed lost</option><option value="all">All statuses</option>
      </select>
      <span>{rows.length} shown · {value.known ? formatUsd(value.total) : 'no amounts'}{value.unknown ? `, ${value.unknown} unknown` : ''}</span>
    </div>
    <div className="crm-table-wrap" role="region" aria-label="Opportunities table" tabIndex={0}>
      <table className="crm-table"><thead><tr><th scope="col">Opportunity</th><th scope="col">Pipeline</th><th scope="col">Stage</th><th scope="col" className="crm-num">Value</th><th scope="col">Next step</th><th scope="col">Owner</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <th scope="row"><CrmLink href={`/crm/opportunities/${row.id}`} className="crm-identity"><Avatar name={orgName(row.organization_id) || row.name} /><span><strong>{row.name}</strong><small>{orgName(row.organization_id) || 'No company'}</small></span></CrmLink></th>
          <td>{PIPELINES[row.pipeline].plural}</td>
          <td><StagePill opportunity={row} /></td>
          <td className="crm-num">{formatMoney(row.amount, row.currency)}{row.in_kind && <small>+ in-kind</small>}</td>
          <td>{row.next_step ? <span className="crm-next"><span>{row.next_step}</span>{row.next_step_due && <time data-overdue={(isOverdue(row.next_step_due) && stageOutcome(row.pipeline, row.stage) === 'open') || undefined}>{formatDate(row.next_step_due)}</time>}</span> : '—'}</td>
          <td>{userName(row.owner_id)}</td>
        </tr>)}</tbody></table>
    </div>
    {!rows.length && <Empty>{data.opportunities.length ? 'No opportunities match these filters.' : 'No opportunities yet. Convert a lead or create one.'}</Empty>}
  </>;
}

export function Timeline({ items, compact }: { items: CrmActivity[]; compact?: boolean }) {
  const { data, toggleFollowUp, canEdit } = useCrm();
  if (!items.length) return <Empty>No activity logged yet.</Empty>;
  return <ol className={`crm-timeline${compact ? ' crm-timeline-compact' : ''}`}>{items.map((item) => {
    const opportunity = data.opportunities.find((row) => row.id === item.opportunity_id);
    const person = data.contacts.find((row) => row.id === item.contact_id);
    const org = data.orgs.find((row) => row.id === item.organization_id);
    return <li key={item.id} data-kind={item.kind}>
      <span className="crm-dot" aria-hidden="true" />
      <div>
        <p><strong>{item.subject}</strong></p>
        <small>{ACTIVITY_KINDS.find(({ id }) => id === item.kind)?.label ?? humanize(item.kind)} · {formatDate(item.occurred_at)}
          {opportunity ? <> · <CrmLink href={`/crm/opportunities/${opportunity.id}`}>{opportunity.name}</CrmLink></> : org ? ` · ${org.name}` : ''}{person ? ` · ${person.name}` : ''}</small>
        {!compact && item.body && <p className="crm-body">{item.body}</p>}
        {item.follow_up_at && <label className="crm-follow">
          <input type="checkbox" checked={item.follow_up_done} disabled={!canEdit} onChange={() => void toggleFollowUp(item)} />
          <span data-overdue={(!item.follow_up_done && isOverdue(item.follow_up_at)) || undefined}>Follow up {formatDate(item.follow_up_at)}</span>
        </label>}
      </div>
    </li>;
  })}</ol>;
}

export function Activity() {
  const { data } = useCrm();
  const [kind, setKind] = useState('all');
  const followUps = data.activity.filter((item) => item.follow_up_at && !item.follow_up_done);
  const rows = kind === 'follow_ups' ? followUps.sort((a, b) => (a.follow_up_at ?? '').localeCompare(b.follow_up_at ?? '')) : data.activity.filter((item) => kind === 'all' || item.kind === kind);
  return <>
    <header className="crm-title"><div><h1>Activity</h1><p>Calls, emails, meetings, notes and stage changes across the CRM.</p></div></header>
    <Tabs label="Activity type" value={kind} onChange={setKind} items={[{ id: 'all', label: 'All' }, { id: 'follow_ups', label: 'Open follow-ups', count: followUps.length },
      ...ACTIVITY_KINDS.filter(({ id }) => id !== 'follow_up').map(({ id, label }) => ({ id, label: `${label}s` })), { id: 'stage_change', label: 'Stage changes' }]} />
    <Panel title={kind === 'follow_ups' ? 'Follow-ups to do' : 'Timeline'}><Timeline items={rows.slice(0, 200)} /></Panel>
  </>;
}

function Drawer({ title, subtitle, onClose, actions, children }: { title: string; subtitle: ReactNode; onClose: () => void; actions?: ReactNode; children: ReactNode }) {
  return <CrmDialog title={title} onClose={onClose} wide>
    <div className="crm-drawer-sub">{subtitle}</div>
    {actions && <div className="crm-drawer-actions">{actions}</div>}
    <div className="crm-drawer-body">{children}</div>
  </CrmDialog>;
}
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="crm-facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>;
}
function OpportunityList({ rows }: { rows: CrmOpportunity[] }) {
  return rows.length ? <ul className="crm-list">{rows.map((row) => <li key={row.id}><CrmLink href={`/crm/opportunities/${row.id}`}>
    <span><strong>{row.name}</strong><small>{PIPELINES[row.pipeline].plural} · {formatMoney(row.amount, row.currency)}</small></span><StagePill opportunity={row} /></CrmLink></li>)}</ul>
    : <Empty>No opportunities yet.</Empty>;
}

export function ContactDrawer({ id }: { id: string }) {
  const { data, open, canEdit, canManage, showContact, showCompany, removeRecord, currentUserId } = useCrm();
  const person = data.contacts.find((row) => row.id === id);
  if (!person) return <CrmDialog title="Contact not found" onClose={() => showContact(null)}><Empty>This contact was removed or you can’t see it.</Empty></CrmDialog>;
  const org = data.orgs.find((row) => row.id === person.organization_id);
  const opportunityIds = new Set(data.stakeholders.filter((row) => row.contact_id === id).map((row) => row.opportunity_id));
  const rows = data.opportunities.filter((row) => row.contact_id === id || opportunityIds.has(row.id));
  const support = data.support?.filter((item) => item.contact_id === id) ?? null;
  const email = person.email && /^[^\s@]+@[^\s@]+$/.test(person.email) ? person.email : null;
  return <Drawer title={person.name} onClose={() => showContact(null)}
    subtitle={<><Pill tone={person.lifecycle === 'lead' ? 'lead' : undefined}>{humanize(person.lifecycle ?? 'active')}</Pill>{person.role_title && <span>{person.role_title}</span>}
      {org && <button type="button" className="crm-inline" onClick={() => showCompany(org.id)}>{org.name}</button>}</>}
    actions={canEdit && <>
      <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'opportunity', convertFrom: person })}><ArrowRight /> Convert to opportunity</button>
      <button type="button" className="crm-button" onClick={() => open({ kind: 'activity', subject: person.name, link: { contact_id: person.id, organization_id: person.organization_id } })}><Plus /> Log activity</button>
      <button type="button" className="crm-button" onClick={() => open({ kind: 'contact', record: person })}><Pencil /> Edit</button>
      {(canManage || person.owner_id === currentUserId) && <button type="button" className="crm-button crm-danger" onClick={() => void removeRecord('contact', person)}><Trash2 /> Delete</button>}
    </>}>
    <Facts rows={[
      ['Email', email ? <a href={`mailto:${email}`} className="crm-inline"><Mail /> {email}</a> : person.email],
      ['Phone', person.phone ? <a href={`tel:${person.phone.replace(/[^\d+]/g, '')}`} className="crm-inline"><Phone /> {person.phone}</a> : null],
      ['Interested in', person.pipeline ? PIPELINES[person.pipeline].label : null], ['Source', person.source], ['Location', person.location], ['Added', formatDate(person.created_at)],
    ]} />
    {person.notes && <p className="crm-body">{person.notes}</p>}
    <h3>Opportunities</h3><OpportunityList rows={rows} />
    {support && <><h3>Support</h3>{support.length ? <ul className="crm-list">{support.map((item) => <li key={item.id}><CrmLink href={`/crm/support?conversation=${item.id}`}><span><strong>{item.subject}</strong><small>{humanize(item.status)}</small></span><small>{formatDate(item.at)}</small></CrmLink></li>)}</ul> : <Empty>No support conversations.</Empty>}</>}
    <h3>Activity</h3><Timeline items={data.activity.filter((item) => item.contact_id === id)} />
  </Drawer>;
}

export function CompanyDrawer({ id }: { id: string }) {
  const { data, open, canEdit, canManage, showCompany, showContact, removeRecord } = useCrm();
  const org = data.orgs.find((row) => row.id === id);
  if (!org) return <CrmDialog title="Company not found" onClose={() => showCompany(null)}><Empty>This company was removed or you can’t see it.</Empty></CrmDialog>;
  const people = data.contacts.filter((row) => row.organization_id === id);
  const peopleIds = new Set(people.map((row) => row.id));
  const contracts = data.contracts.filter((row) => row.organization_id === id);
  const grants = data.grants?.filter((row) => row.funder_org_id === id) ?? null;
  const support = data.support?.filter((item) => item.contact_id && peopleIds.has(item.contact_id)) ?? null;
  const website = safeUrl(org.website);
  return <Drawer title={org.name} onClose={() => showCompany(null)} subtitle={<><Pill>{humanize(org.category)}</Pill>{org.industry && <span>{org.industry}</span>}</>}
    actions={canEdit && <>
      <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'opportunity', defaults: { organization_id: org.id } })}><Plus /> New opportunity</button>
      <button type="button" className="crm-button" onClick={() => open({ kind: 'contact', defaults: { organization_id: org.id, lifecycle: 'active' } })}><Plus /> Add contact</button>
      <button type="button" className="crm-button" onClick={() => open({ kind: 'activity', subject: org.name, link: { organization_id: org.id } })}><Plus /> Log activity</button>
      <button type="button" className="crm-button" onClick={() => open({ kind: 'company', record: org })}><Pencil /> Edit</button>
      {canManage && <button type="button" className="crm-button crm-danger" onClick={() => void removeRecord('company', org)}><Trash2 /> Delete</button>}
    </>}>
    <Facts rows={[['Website', website ? <a href={website} target="_blank" rel="noreferrer" className="crm-inline">{org.website} <ExternalLink /></a> : org.website],
      ['Phone', org.phone], ['Address', org.address], ['Added', formatDate(org.created_at)]]} />
    {org.notes && <p className="crm-body">{org.notes}</p>}
    <h3>Contacts</h3>{people.length ? <ul className="crm-list">{people.map((person) => <li key={person.id}><button type="button" onClick={() => showContact(person.id)}><Avatar name={person.name} /><span><strong>{person.name}</strong><small>{person.role_title || person.email || '—'}</small></span></button></li>)}</ul> : <Empty>No contacts at this company.</Empty>}
    <h3>Opportunities</h3><OpportunityList rows={data.opportunities.filter((row) => row.organization_id === id)} />
    <h3>Contracts</h3><ContractRows rows={contracts} />
    {grants && <><h3>Grants</h3>{grants.length ? <ul className="crm-list">{grants.map((grant) => <li key={grant.id}><CrmLink href={`/company/grants/${grant.id}`}><span><strong>{grant.name}</strong><small>{grant.stage ? humanize(grant.stage) : '—'}</small></span><ArrowRight /></CrmLink></li>)}</ul> : <Empty>No grant records from this funder.</Empty>}</>}
    {support && <><h3>Support</h3>{support.length ? <ul className="crm-list">{support.map((item) => <li key={item.id}><CrmLink href={`/crm/support?conversation=${item.id}`}><span><strong>{item.subject}</strong><small>{humanize(item.status)}</small></span><small>{formatDate(item.at)}</small></CrmLink></li>)}</ul> : <Empty>No support conversations.</Empty>}</>}
    <h3>Activity</h3><Timeline items={data.activity.filter((item) => item.organization_id === id)} />
  </Drawer>;
}

function ContractRows({ rows, onUnlink }: { rows: { id: string; name: string; status: string; value: number | null; currency: string; renewal_date: string | null; end_date: string | null }[]; onUnlink?: (id: string) => void }) {
  if (!rows.length) return <Empty>No contracts yet.</Empty>;
  return <ul className="crm-list">{rows.map((row) => <li key={row.id}>
    <CrmLink href={`/legal/contracts/${row.id}`}><span><strong>{row.name}</strong><small>{humanize(row.status)} · {formatMoney(row.value, row.currency)}{row.renewal_date ? ` · renews ${formatDate(row.renewal_date)}` : row.end_date ? ` · ends ${formatDate(row.end_date)}` : ''}</small></span><ArrowRight /></CrmLink>
    {onUnlink && <button type="button" className="crm-icon-button" aria-label={`Unlink ${row.name}`} onClick={() => onUnlink(row.id)}><X /></button>}
  </li>)}</ul>;
}

type RecordTab = 'overview' | 'details' | 'stakeholders' | 'activity' | 'contracts' | 'support';
export function OpportunityPage({ id }: { id: string }) {
  const { data, open, canEdit, canManage, currentUserId, moveStage, removeStakeholder, unlinkContract, removeRecord, showContact, showCompany, userName } = useCrm();
  const [tab, setTab] = useState<RecordTab>('overview');
  const [closing, setClosing] = useState(false);
  const row = data.opportunities.find((item) => item.id === id);
  const stakeholders = useMemo(() => data.stakeholders.filter((item) => item.opportunity_id === id), [data.stakeholders, id]);
  const stepper = useRef<HTMLOListElement>(null);
  const stage = row?.stage;
  useEffect(() => {
    const list = stepper.current;
    const step = list?.querySelector<HTMLElement>('[aria-current="step"]')?.closest('li');
    if (list && step && list.scrollWidth > list.clientWidth) list.scrollLeft = step.offsetLeft - (list.clientWidth - step.offsetWidth) / 2;
  }, [stage]);
  if (!row) return <div className="crm-missing"><h1>Opportunity not found</h1><p>It may have been deleted, or you don’t have access.</p><CrmLink href="/crm/opportunities" className="crm-button"><ArrowLeft /> Back to opportunities</CrmLink></div>;
  const config = PIPELINES[row.pipeline];
  const org = data.orgs.find((item) => item.id === row.organization_id);
  const contact = data.contacts.find((item) => item.id === row.contact_id);
  const grant = data.grants?.find((item) => item.id === row.grant_id);
  const outcome = stageOutcome(row.pipeline, row.stage);
  const steps = progressStages(row.pipeline);
  const current = steps.findIndex(({ id: stage }) => stage === row.stage);
  const contracts = data.contracts.filter((item) => item.opportunity_id === id);
  const people = new Set([row.contact_id, ...stakeholders.map((item) => item.contact_id)].filter(Boolean));
  const support = data.support?.filter((item) => item.contact_id && people.has(item.contact_id)) ?? null;
  const activity = data.activity.filter((item) => item.opportunity_id === id);
  const tabs: { id: RecordTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' }, { id: 'details', label: `${config.record} details` },
    { id: 'stakeholders', label: 'Stakeholders', count: stakeholders.length + (contact && !stakeholders.some((item) => item.contact_id === contact.id) ? 1 : 0) },
    { id: 'activity', label: 'Activity', count: activity.length }, { id: 'contracts', label: 'Contracts', count: contracts.length },
    ...(support ? [{ id: 'support' as const, label: 'Support', count: support.length }] : []),
  ];
  const detailValue = (key: string, type?: string) => {
    const value = row.details?.[key];
    if (!value) return null;
    if (type === 'date') return formatDate(value);
    if (type === 'url') { const href = safeUrl(value); return href ? <a href={href} target="_blank" rel="noreferrer" className="crm-inline">Open link <ExternalLink /></a> : value; }
    return value;
  };
  return <article className="crm-record">
    <CrmLink href={`/crm/opportunities?pipeline=${row.pipeline}`} className="crm-inline crm-back"><ArrowLeft /> {config.plural}</CrmLink>
    <header className="crm-title">
      <div><h1>{row.name}</h1>
        <p>{config.label}{org && <> · <button type="button" className="crm-inline" onClick={() => showCompany(org.id)}>{org.name}</button></>} · <StagePill opportunity={row} /></p></div>
      {canEdit && <div className="crm-title-actions">
        <button type="button" className="crm-button" onClick={() => open({ kind: 'activity', subject: row.name, link: { opportunity_id: row.id, organization_id: row.organization_id, contact_id: row.contact_id } })}><Plus /> Log activity</button>
        <button type="button" className="crm-button crm-primary" onClick={() => open({ kind: 'opportunity', record: row })}><Pencil /> Edit</button>
      </div>}
    </header>
    <div className="crm-stepper-row">
      <ol ref={stepper} className="crm-stepper" aria-label={`${config.record} stage`}>{steps.map((step, index) => {
        const state = outcome === 'lost' ? 'todo' : index < current ? 'done' : index === current ? 'current' : 'todo';
        return <li key={step.id} data-state={state}>
          <button type="button" disabled={!canEdit || step.id === row.stage} aria-current={step.id === row.stage ? 'step' : undefined} onClick={() => void moveStage(row, step.id)}>
            <span className="crm-step-mark" aria-hidden="true">{state === 'done' ? <Check /> : index + 1}</span><span>{step.label}</span>
          </button>
        </li>;
      })}</ol>
      {canEdit && (outcome === 'lost'
        ? <button type="button" className="crm-button" onClick={() => void moveStage(row, steps[0].id)}>Reopen</button>
        : <button type="button" className="crm-button" onClick={() => setClosing(true)}>Mark {stageLabel(row.pipeline, config.lost).toLowerCase()}</button>)}
    </div>
    {outcome === 'lost' && <p className="crm-closed">{stageLabel(row.pipeline, row.stage)}{row.lost_reason ? `: ${row.lost_reason}` : ''}</p>}
    <div className="crm-record-body">
      <div className="crm-side-tabs" role="tablist" aria-label="Opportunity sections" aria-orientation="vertical">{tabs.map((item) =>
        <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>{item.label}{item.count ? <span>{item.count}</span> : null}</button>)}</div>
      <section className="crm-panel crm-record-panel" role="tabpanel" aria-label={tabs.find((item) => item.id === tab)?.label}>
        {tab === 'overview' && <>
          <Facts rows={[
            [row.pipeline === 'grant' ? 'Amount requested' : 'Value', formatMoney(row.amount, row.currency)],
            ...(row.pipeline === 'sponsor' ? [['In-kind items', row.in_kind] as [string, ReactNode]] : []),
            [row.pipeline === 'grant' ? 'Decision expected' : 'Expected close', formatDate(row.expected_close)],
            ['Next step', row.next_step ? <span className="crm-next"><span>{row.next_step}</span>{row.next_step_due && <time data-overdue={(isOverdue(row.next_step_due) && outcome === 'open') || undefined}>{formatDate(row.next_step_due)}</time>}</span> : null],
            ['Owner', userName(row.owner_id)],
            ['Primary contact', contact ? <button type="button" className="crm-inline" onClick={() => showContact(contact.id)}>{contact.name}</button> : null],
            ...(row.pipeline === 'grant' ? [['Grant record', grant ? <CrmLink href={`/company/grants/${grant.id}`} className="crm-inline">{grant.name} <ArrowRight /></CrmLink> : row.grant_id ? 'Linked (no Finance access)' : null] as [string, ReactNode]] : []),
            ['Source', row.source], ['In this stage since', formatDate(row.stage_changed_at)], ['Created', formatDate(row.created_at)],
          ]} />
          {row.notes && <><h3>Notes</h3><p className="crm-body">{row.notes}</p></>}
          <h3>Latest activity</h3><Timeline items={activity.slice(0, 3)} compact />
        </>}
        {tab === 'details' && <><Facts rows={config.details.map((field) => [field.label, detailValue(field.key, field.type)])} />
          {canEdit && <button type="button" className="crm-button" onClick={() => open({ kind: 'opportunity', record: row })}><Pencil /> Edit details</button>}</>}
        {tab === 'stakeholders' && <>
          <ul className="crm-list">
            {contact && !stakeholders.some((item) => item.contact_id === contact.id) && <li><button type="button" onClick={() => showContact(contact.id)}><Avatar name={contact.name} /><span><strong>{contact.name}</strong><small>Primary contact{contact.role_title ? ` · ${contact.role_title}` : ''}</small></span></button></li>}
            {stakeholders.map((item) => {
              const person = data.contacts.find((entry) => entry.id === item.contact_id);
              return <li key={item.contact_id}><button type="button" onClick={() => person && showContact(person.id)}><Avatar name={person?.name ?? '?'} /><span><strong>{person?.name ?? 'Unknown contact'}</strong><small>{item.role}{person?.email ? ` · ${person.email}` : ''}</small></span></button>
                {canEdit && <button type="button" className="crm-icon-button" aria-label={`Remove ${person?.name ?? 'stakeholder'}`} onClick={() => void removeStakeholder(item)}><X /></button>}</li>;
            })}
          </ul>
          {!contact && !stakeholders.length && <Empty>No stakeholders yet.</Empty>}
          {canEdit && <button type="button" className="crm-button" onClick={() => open({ kind: 'stakeholder', opportunity: row })}><Plus /> Add stakeholder</button>}
        </>}
        {tab === 'activity' && <>{canEdit && <button type="button" className="crm-button" onClick={() => open({ kind: 'activity', subject: row.name, link: { opportunity_id: row.id, organization_id: row.organization_id, contact_id: row.contact_id } })}><Plus /> Log activity</button>}<Timeline items={activity} /></>}
        {tab === 'contracts' && <>
          <ContractRows rows={contracts} onUnlink={canEdit ? (contractId) => { const item = contracts.find((entry) => entry.id === contractId); if (item) void unlinkContract(item); } : undefined} />
          <div className="crm-row-actions">
            {canEdit && <button type="button" className="crm-button" onClick={() => open({ kind: 'contract', opportunity: row })}><Plus /> Link a contract</button>}
            <CrmLink href="/legal/contracts" className="crm-button">Open contracts in Legal <ArrowRight /></CrmLink>
          </div>
        </>}
        {tab === 'support' && support && (support.length ? <ul className="crm-list">{support.map((item) => <li key={item.id}><CrmLink href={`/crm/support?conversation=${item.id}`}><span><strong>{item.subject}</strong><small>{humanize(item.status)}</small></span><small>{formatDate(item.at)}</small></CrmLink></li>)}</ul> : <Empty>No support conversations from these contacts.</Empty>)}
        {tab === 'overview' && canEdit && (canManage || row.owner_id === currentUserId) && <button type="button" className="crm-button crm-danger crm-delete" onClick={() => void removeRecord('opportunity', row)}><Trash2 /> Delete opportunity</button>}
      </section>
    </div>
    {closing && <CloseDialog title={`Mark ${stageLabel(row.pipeline, config.lost).toLowerCase()}`} onClose={() => setClosing(false)} onSubmit={async (reason) => { await moveStage({ ...row, lost_reason: reason }, config.lost); setClosing(false); }} />}
  </article>;
}

function CloseDialog({ title, onClose, onSubmit }: { title: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  return <CrmDialog title={title} onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); void onSubmit(reason.trim()); }}>
      <label className="crm-field crm-span"><span>Why it closed (optional)</span><textarea rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <footer><button type="button" className="crm-button" onClick={onClose}>Cancel</button><button type="submit" className="crm-button crm-primary">Close opportunity</button></footer>
    </form>
  </CrmDialog>;
}
