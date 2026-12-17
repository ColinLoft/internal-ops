import { useState } from 'react';
import { Plus } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useLegal } from './legalStore';
import { OPTIONS, formatDate, humanize, money, type Row } from './legalModel';
import { RecordCollection } from './LegalCollection';
import { A, Badge, Button, DueText, FilterSelect, PageHeader, Panel, SearchBox, Tabs, optionLabel, str } from './LegalUI';

const TABS = [{ id: 'policies', label: 'Insurance policies' }, { id: 'risks', label: 'Risk register' }, { id: 'claims', label: 'Claims' }];

export function InsurancePage({ sub }: { sub?: string }) {
  const { data } = useLegal();
  const tab = TABS.some((item) => item.id === sub) ? sub! : 'policies';
  return <>
    <PageHeader title="Insurance & Risk" description="Policies and certificates, the risk register, and claims made under Flown’s coverage." />
    <Tabs label="Insurance and risk sections" value={tab} onChange={(id) => navigate(id === 'policies' ? '/legal/insurance' : `/legal/insurance/${id}`)}
      tabs={TABS.map((item) => ({ ...item, count: item.id === 'policies' ? data.policies.length : item.id === 'risks' ? data.risks.length : data.claims.length }))} />
    {tab === 'policies' && <Policies />}
    {tab === 'risks' && <Risks />}
    {tab === 'claims' && <Claims />}
  </>;
}

function Policies() {
  const { data, userName } = useLegal();
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const rows = data.policies.filter((row) => (!category || row.category === category) && (!status || row.status === status));
  return <>
    <Panel title="Coverage on record" id="coverage">
      <ul className="lg-coverage">{OPTIONS.insuranceCategory.filter((option) => option.value !== 'other').map((option) => {
        const active = data.policies.filter((row) => row.category === option.value && row.status === 'active');
        return <li key={option.value} data-state={active.length ? 'yes' : 'no'}>
          <button type="button" onClick={() => setCategory(category === option.value ? '' : option.value)} aria-pressed={category === option.value}>
            <strong>{option.label}</strong>
            <span>{active.length ? `${active.map((row) => str(row.provider)).join(', ')}${active[0].expiration_date ? ` · to ${formatDate(active[0].expiration_date)}` : ''}` : 'No active policy recorded'}</span>
          </button>
        </li>;
      })}</ul>
      <p className="lg-muted lg-tight">This shows what has been recorded here, not whether coverage is adequate. Confirm limits and exclusions with your broker.</p>
    </Panel>
    <RecordCollection kind="policy" rows={rows} label="Insurance policies" addLabel="Add policy"
      toolbar={<><FilterSelect label="Category" value={category} onChange={setCategory} options={OPTIONS.insuranceCategory} all="All categories" />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.insuranceStatus} all="All statuses" /></>}
      emptyTitle={data.policies.length ? 'No policies match' : 'No insurance policies recorded'}
      emptyBody={data.policies.length ? 'Clear a filter to see more.' : 'Add each policy with its declarations page and certificates of insurance.'}
      subtitle={(row) => `${optionLabel(OPTIONS.insuranceCategory, row.category)}${row.policy_number ? ` · ${str(row.policy_number)}` : ''}`}
      detail={(row) => <PolicyClaims policy={row} />}
      columns={[
        { key: 'provider', label: 'Provider', render: (row) => <div className="lg-cell-main"><strong>{str(row.provider)}</strong><span className="lg-muted">{str(row.policy_number) || 'No policy number'}</span></div> },
        { key: 'category', label: 'Category', render: (row) => optionLabel(OPTIONS.insuranceCategory, row.category) },
        { key: 'limits', label: 'Coverage limits', render: (row) => <span className="lg-clamp">{str(row.coverage_limits) || '—'}</span> },
        { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        { key: 'expires', label: 'Expires', render: (row) => row.expiration_date ? <DueText date={row.expiration_date} done={row.status !== 'active'} /> : <span className="lg-muted">—</span> },
        { key: 'renewal', label: 'Renewal', render: (row) => humanize(str(row.renewal_status)) },
        { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
      ]} />
  </>;
}

function PolicyClaims({ policy }: { policy: Row }) {
  const { data, openForm } = useLegal();
  const claims = data.claims.filter((row) => row.policy_id === policy.id);
  return <section className="lg-subsection"><header><h3>Claims under this policy</h3><Button icon={<Plus />} onClick={() => openForm({ kind: 'claim', preset: { policy_id: policy.id } })}>Add claim</Button></header>
    {claims.length ? <ul className="lg-rows">{claims.map((row) => <li key={row.id}><A href={`/legal/insurance/claims?focus=${row.id}`}>{str(row.title)}</A><Badge value={str(row.status)} /></li>)}</ul> : <p className="lg-muted">No claims.</p>}
  </section>;
}

const LEVEL_BY_SCORE = (score: number) => score >= 15 ? 'critical' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low';

function Risks() {
  const { data, userName } = useLegal();
  const [cell, setCell] = useState<{ l: number; s: number } | null>(null);
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const open = data.risks.filter((row) => row.status !== 'closed');
  const rows = data.risks.filter((row) => (!cell || (Number(row.likelihood) === cell.l && Number(row.severity) === cell.s)) && (!category || row.category === category)
    && (!status || row.status === status) && (!query.trim() || `${str(row.title)} ${str(row.description)}`.toLowerCase().includes(query.trim().toLowerCase())));
  return <>
    <Panel title="Risk matrix" id="risk-matrix" actions={cell ? <Button kind="quiet" onClick={() => setCell(null)}>Clear selection</Button> : undefined}>
      <div className="lg-matrix-wrap">
        <span className="lg-axis-y">Likelihood</span>
        <div className="lg-matrix" role="grid" aria-label="Open risks by likelihood and severity">
          {[5, 4, 3, 2, 1].map((l) => <div role="row" key={l} className="lg-matrix-row">
            <span className="lg-matrix-label" role="rowheader">{OPTIONS.likelihood[l - 1].label.split(' · ')[1]}</span>
            {[1, 2, 3, 4, 5].map((s) => { const count = open.filter((row) => Number(row.likelihood) === l && Number(row.severity) === s).length; return <button key={s} type="button" role="gridcell"
              data-level={LEVEL_BY_SCORE(l * s)} data-empty={!count || undefined} aria-pressed={cell?.l === l && cell?.s === s}
              aria-label={`Likelihood ${l}, severity ${s}: ${count} open risk${count === 1 ? '' : 's'}`} onClick={() => setCell(cell?.l === l && cell?.s === s ? null : { l, s })}>{count || ''}</button>; })}
          </div>)}
          <div className="lg-matrix-row lg-matrix-foot" role="row"><span role="rowheader" />{OPTIONS.severity.map((option) => <span key={option.value} role="columnheader">{option.label.split(' · ')[1]}</span>)}</div>
        </div>
        <span className="lg-axis-x">Severity</span>
      </div>
    </Panel>
    <RecordCollection kind="risk" rows={rows} label="Risk register" addLabel="Add risk"
      toolbar={<><SearchBox value={query} onChange={setQuery} placeholder="Search risks" />
        <FilterSelect label="Category" value={category} onChange={setCategory} options={OPTIONS.riskCategory} all="All categories" />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.riskStatus} all="All statuses" /></>}
      emptyTitle={data.risks.length ? 'No risks match' : 'The risk register is empty'}
      emptyBody={data.risks.length ? 'Clear the selection or a filter.' : 'Record the risks Flown carries, how likely and severe each is, and the plan to reduce it.'}
      subtitle={(row) => `${humanize(str(row.category))} · score ${str(row.score)}`}
      columns={[
        { key: 'title', label: 'Risk', render: (row) => <div className="lg-cell-main"><strong>{str(row.title)}</strong><span className="lg-muted lg-clamp">{str(row.mitigation) || 'No mitigation plan'}</span></div> },
        { key: 'category', label: 'Category', render: (row) => humanize(str(row.category)) },
        { key: 'level', label: 'Level', render: (row) => <span className="lg-cell-main"><Badge value={str(row.risk_level)} /><span className="lg-muted">L{str(row.likelihood)} × S{str(row.severity)} = {str(row.score)}</span></span> },
        { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        { key: 'review', label: 'Next review', render: (row) => row.review_date ? <DueText date={row.review_date} done={row.status === 'closed'} /> : <span className="lg-muted">—</span> },
        { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
      ]} />
  </>;
}

function Claims() {
  const { data } = useLegal();
  const [status, setStatus] = useState('');
  const rows = data.claims.filter((row) => !status || row.status === status);
  const policy = (id: unknown) => data.policies.find((row) => row.id === id);
  const matter = (id: unknown) => data.matters.find((row) => row.id === id);
  return <RecordCollection kind="claim" rows={rows} label="Claims" addLabel="Add claim"
    toolbar={<FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.claimStatus} all="All statuses" />}
    emptyTitle={data.claims.length ? 'No claims match' : 'No claims recorded'}
    emptyBody={data.claims.length ? 'Clear the filter.' : 'Record insurance claims and link them to the incident and policy they relate to.'}
    subtitle={(row) => str(row.claim_number) || 'No claim number yet'}
    columns={[
      { key: 'title', label: 'Claim', render: (row) => <div className="lg-cell-main"><strong>{str(row.title)}</strong><span className="lg-muted">{str(row.claim_number) || 'No claim number'}</span></div> },
      { key: 'policy', label: 'Policy', render: (row) => policy(row.policy_id) ? <A href={`/legal/insurance?focus=${row.policy_id}`}>{str(policy(row.policy_id)!.provider)}</A> : <span className="lg-muted">—</span> },
      { key: 'matter', label: 'Incident or matter', render: (row) => matter(row.matter_id) ? <A href={`/legal/matters/${row.matter_id}`}>{str(matter(row.matter_id)!.reference_number)}</A> : <span className="lg-muted">—</span> },
      { key: 'loss', label: 'Date of loss', render: (row) => formatDate(row.date_of_loss) || '—' },
      { key: 'claimed', label: 'Claimed', className: 'lg-num', render: (row) => money(row.amount_claimed) || '—' },
      { key: 'paid', label: 'Paid', className: 'lg-num', render: (row) => money(row.amount_paid) || '—' },
      { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
    ]} />;
}
