import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useLegal } from './legalStore';
import { OPTIONS, formatDate, formatDateTime, humanize, type Row } from './legalModel';
import { RecordCollection } from './LegalCollection';
import { A, Badge, Button, DueText, FilterSelect, Modal, PageHeader, SearchBox, Tabs, optionLabel, str } from './LegalUI';

const TABS = [{ id: 'all', label: 'All IP' }, { id: 'disclosures', label: 'Invention disclosures' }, { id: 'brand', label: 'Brand' }, { id: 'technology', label: 'Technology & designs' }, { id: 'assignments', label: 'Assignments' }];
const GROUP: Record<string, string[]> = {
  brand: ['trademark', 'brand_asset', 'copyright'],
  technology: ['patent_application', 'software', 'engineering_design', 'cad_file', 'technical_documentation', 'confidential_information', 'license'],
};
const STEP_LABEL: Record<string, string> = { draft: 'Draft', submitted: 'Submitted', under_review: 'Under review', decided: 'Decided' };

export function IpPage({ sub }: { sub?: string }) {
  const { data } = useLegal();
  const tab = TABS.some((item) => item.id === sub) ? sub! : 'all';
  const missing = data.contributors.filter((row) => row.assignment_status === 'missing' || row.assignment_status === 'requested').length;
  return <>
    <PageHeader title="Intellectual Property" description="Trademarks, designs, software and inventions, who created them, and the paperwork that shows Flown owns them." />
    <Tabs label="IP views" value={tab} onChange={(next) => navigate(next === 'all' ? '/legal/ip' : `/legal/ip/${next}`)} tabs={TABS.map((item) => ({ ...item,
      count: item.id === 'all' ? data.ip.length : item.id === 'disclosures' ? data.ip.filter((row) => row.category === 'invention_disclosure').length
        : item.id === 'assignments' ? missing : data.ip.filter((row) => GROUP[item.id]?.includes(str(row.category))).length }))} />
    {tab === 'assignments' ? <Assignments /> : <IpList tab={tab} />}
  </>;
}

function IpList({ tab }: { tab: string }) {
  const { data, userName } = useLegal();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [step, setStep] = useState('');
  const term = query.trim().toLowerCase();
  const disclosures = tab === 'disclosures';
  const rows = data.ip.filter((row) => (disclosures ? row.category === 'invention_disclosure' : !GROUP[tab] || GROUP[tab].includes(str(row.category)))
    && (!category || row.category === category) && (!status || row.status === status) && (!step || row.disclosure_status === step)
    && (!term || ['title', 'description', 'creators', 'registration_number'].some((key) => str(row[key]).toLowerCase().includes(term))));
  const categories = disclosures ? [] : OPTIONS.ipCategory.filter((option) => !GROUP[tab] || GROUP[tab].includes(option.value));
  return <>
    {disclosures && <p className="lg-section-note">Write an invention down before anyone shows, publishes or demos it. A disclosure moves from draft to submitted, then under review, then a recorded decision: file a patent, keep it as a trade secret, publish, defer or abandon.</p>}
    <RecordCollection kind="ip" rows={rows} label={disclosures ? 'Invention disclosures' : 'IP records'} addLabel={disclosures ? 'New disclosure' : 'Add IP record'}
      preset={disclosures ? { category: 'invention_disclosure', confidential: 'true' } : undefined}
      toolbar={<><SearchBox value={query} onChange={setQuery} placeholder="Search IP" />
        {disclosures ? <FilterSelect label="Stage" value={step} onChange={setStep} options={Object.entries(STEP_LABEL).map(([value, label]) => ({ value, label }))} all="All stages" />
          : <FilterSelect label="Category" value={category} onChange={setCategory} options={categories} all="All categories" />}
        <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.ipStatus} all="All statuses" /></>}
      emptyTitle={data.ip.length ? 'Nothing matches' : disclosures ? 'No invention disclosures yet' : 'No IP recorded'}
      emptyBody={data.ip.length ? 'Clear a filter.' : disclosures ? 'Start one for any new design or method before it is shown in public.' : 'Record trademarks, designs, software and other IP with who made them.'}
      subtitle={(row) => `${optionLabel(OPTIONS.ipCategory, row.category)}${row.disclosure_status ? ` · ${STEP_LABEL[str(row.disclosure_status)]}` : ''}`}
      detail={(row) => <>{row.category === 'invention_disclosure' && <Disclosure row={row} />}<Contributors ip={row} /></>}
      columns={[
        { key: 'title', label: 'Title', render: (row) => <div className="lg-cell-main"><strong>{str(row.title)}</strong><span className="lg-muted">{str(row.creators) || 'No creators recorded'}</span></div> },
        { key: 'category', label: 'Category', render: (row) => optionLabel(OPTIONS.ipCategory, row.category) },
        disclosures
          ? { key: 'stage', label: 'Stage', render: (row) => <Badge value={str(row.disclosure_status)} label={STEP_LABEL[str(row.disclosure_status)]} /> }
          : { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        disclosures
          ? { key: 'public', label: 'Public disclosure', render: (row) => row.public_disclosure_planned ? <DueText date={row.public_disclosure_planned} done={row.disclosure_status === 'decided'} /> : <span className="lg-muted">None planned</span> }
          : { key: 'reg', label: 'Registration', render: (row) => str(row.registration_number) || <span className="lg-muted">—</span> },
        { key: 'assign', label: 'Assignments', render: (row) => { const people = data.contributors.filter((c) => c.ip_id === row.id); const open = people.filter((c) => c.assignment_status === 'missing' || c.assignment_status === 'requested').length;
          return people.length ? (open ? <Badge value="missing" label={`${open} of ${people.length} missing`} /> : <Badge value="compliant" label={`${people.length} on file`} />) : <span className="lg-muted">No contributors</span>; } },
        { key: 'renewal', label: 'Renewal', render: (row) => row.renewal_date ? <DueText date={row.renewal_date} /> : <span className="lg-muted">—</span> },
        { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
      ]} />
  </>;
}

function Disclosure({ row }: { row: Row }) {
  const { patch, notify, userName } = useLegal();
  const [deciding, setDeciding] = useState(false);
  const [decision, setDecision] = useState('');
  const [note, setNote] = useState('');
  const step = str(row.disclosure_status) || 'draft';
  const move = async (next: string, done: string) => { const message = await patch('legal_ip_records', row.id, { disclosure_status: next }, done); if (message) notify(message); };
  const steps = ['draft', 'submitted', 'under_review', 'decided'];
  return <section className="lg-subsection lg-disclosure">
    <header><h3>Disclosure workflow</h3></header>
    <ol className="lg-steps">{steps.map((item, index) => <li key={item} data-state={item === step ? 'current' : steps.indexOf(step) > index ? 'done' : 'todo'} aria-current={item === step ? 'step' : undefined}>{STEP_LABEL[item]}</li>)}</ol>
    {row.submitted_at ? <p className="lg-muted">Submitted {formatDateTime(row.submitted_at)}</p> : null}
    {step === 'decided' && <div className="lg-review-block"><strong>{optionLabel(OPTIONS.ipDecision, row.decision)}</strong><p className="lg-pre">{str(row.decision_note)}</p><p className="lg-muted">{userName(row.decided_by)}, {formatDate(row.decided_at)}</p></div>}
    <div className="lg-detail-actions">
      {step === 'draft' && <Button kind="primary" onClick={() => void move('submitted', 'Disclosure submitted for review.')}>Submit for review</Button>}
      {step === 'submitted' && <><Button kind="primary" onClick={() => void move('under_review', 'Review started.')}>Start review</Button><Button kind="quiet" onClick={() => void move('draft', 'Returned to draft.')}>Return to draft</Button></>}
      {step === 'under_review' && <><Button kind="primary" onClick={() => setDeciding(true)}>Record decision</Button><Button kind="quiet" onClick={() => void move('submitted', 'Moved back to submitted.')}>Back to submitted</Button></>}
      {step === 'decided' && <Button kind="quiet" onClick={() => void move('under_review', 'Disclosure reopened for review.')}>Reopen review</Button>}
    </div>
    {deciding && <Modal title="Record the decision" onClose={() => setDeciding(false)} onSubmit={async (event: FormEvent) => {
      event.preventDefault();
      if (!decision) { notify('Choose a decision.'); return; }
      if (note.trim().length < 5) { notify('Explain the reasoning.'); return; }
      const message = await patch('legal_ip_records', row.id, { disclosure_status: 'decided', decision, decision_note: note.trim() }, 'Decision recorded.');
      if (message) notify(message); else setDeciding(false);
    }} footer={<><Button kind="quiet" onClick={() => setDeciding(false)}>Cancel</Button><Button kind="primary" type="submit">Record decision</Button></>}>
      <p className="lg-muted">This records an internal decision. Whether to file a patent, and when, should be confirmed with a patent attorney.</p>
      <div className="lg-form-grid">
        <label className="lg-field lg-wide"><span>Decision *</span><select value={decision} onChange={(event) => setDecision(event.target.value)}><option value="">Choose…</option>{OPTIONS.ipDecision.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <label className="lg-field lg-wide"><span>Reasoning *</span><textarea rows={4} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      </div>
    </Modal>}
  </section>;
}

function Contributors({ ip }: { ip: Row }) {
  const { data, openForm, remove, userName } = useLegal();
  const rows = data.contributors.filter((row) => row.ip_id === ip.id);
  return <section className="lg-subsection"><header><h3>Contributors and assignments</h3><Button icon={<Plus />} onClick={() => openForm({ kind: 'ip_contributor', fixed: { ip_id: ip.id } })}>Add contributor</Button></header>
    {rows.length ? <ul className="lg-rows">{rows.map((row) => { const doc = data.documents.find((item) => item.id === row.assignment_document_id); return <li key={row.id}>
      <div className="lg-cell-main"><strong>{str(row.name)}</strong><span className="lg-muted">{row.profile_id ? userName(row.profile_id) : 'No Flown profile'}{row.contribution ? ` · ${str(row.contribution)}` : ''}</span></div>
      <Badge value={row.assignment_status === 'signed' ? 'compliant' : row.assignment_status === 'not_required' ? 'not_applicable' : 'missing'} label={optionLabel(OPTIONS.assignment, row.assignment_status)} />
      {doc && <A href={`/legal/documents/${doc.id}`}>Assignment</A>}
      <Button kind="quiet" onClick={() => openForm({ kind: 'ip_contributor', record: row, fixed: { ip_id: ip.id } })}>Edit</Button>
      <Button kind="quiet" onClick={() => void remove('ip_contributor', row)}>Remove</Button>
    </li>; })}</ul> : <p className="lg-muted">No contributors recorded. Add everyone who helped create this so their IP assignment can be tracked.</p>}
  </section>;
}

function Assignments() {
  const { data, userName } = useLegal();
  const [status, setStatus] = useState('open');
  const rows = data.contributors.filter((row) => !status || (status === 'open' ? row.assignment_status === 'missing' || row.assignment_status === 'requested' : row.assignment_status === status));
  const ip = (id: unknown) => data.ip.find((row) => row.id === id);
  return <>
    <p className="lg-section-note">Each contributor to Flown IP, and whether a signed assignment is on file. Personnel IP-assignment requirements are tracked under People & Personnel.</p>
    <div className="lg-toolbar"><FilterSelect label="Assignment" value={status} onChange={setStatus} options={[{ value: 'open', label: 'Missing or requested' }, ...OPTIONS.assignment]} all="All" /></div>
    <div className="lg-panel"><div className="lg-table-wrap"><table className="lg-table"><caption className="lg-sr">IP assignments</caption>
      <thead><tr><th>Contributor</th><th>IP record</th><th>Assignment</th><th>Signed</th></tr></thead>
      <tbody>{rows.length ? rows.map((row) => <tr key={row.id}>
        <td><div className="lg-cell-main"><strong>{str(row.name)}</strong><span className="lg-muted">{row.profile_id ? userName(row.profile_id) : 'No Flown profile'}</span></div></td>
        <td>{ip(row.ip_id) ? <A href={`/legal/ip?focus=${row.ip_id}`}>{str(ip(row.ip_id)!.title)}</A> : '—'}</td>
        <td><Badge value={row.assignment_status === 'signed' ? 'compliant' : row.assignment_status === 'not_required' ? 'not_applicable' : 'missing'} label={optionLabel(OPTIONS.assignment, row.assignment_status)} /></td>
        <td>{formatDate(row.signed_on) || <span className="lg-muted">—</span>}</td>
      </tr>) : <tr><td colSpan={4}><div className="lg-empty"><strong>{data.contributors.length ? 'Nothing outstanding' : 'No contributors recorded'}</strong><p>{data.contributors.length ? 'Every listed contributor has an assignment on file or none is required.' : 'Add contributors from an IP record.'}</p></div></td></tr>}</tbody>
    </table></div></div>
    <p className="lg-muted">{humanize('not_required')} means a reviewer decided no assignment is needed, for example for work made by a vendor under a contract that already transfers ownership.</p>
  </>;
}
