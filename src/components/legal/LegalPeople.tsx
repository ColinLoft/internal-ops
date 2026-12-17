import { useState } from 'react';
import { ArrowLeft, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useLegal } from './legalStore';
import { KINDS, OPTIONS, PERSON_CHECKLIST, formatDate, type Row } from './legalModel';
import {
  A, ActivityFeed, Badge, Button, DataTable, DueText, Empty, FieldGrid, FilterSelect, PageHeader, Panel, RecordDocuments, RecordLinks, SearchBox, Tabs, optionLabel, str,
} from './LegalUI';

const OPEN_REQ = new Set(['missing', 'requested', 'expired']);

export function PeoplePage({ id }: { id?: string }) {
  if (id) return <PersonDetail id={id} />;
  return <PeopleList />;
}

function PeopleList() {
  const { data, openForm } = useLegal();
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('active');
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const rows = data.people.filter((row) => (category === 'all' || row.category === category) && (!status || row.status === status)
    && (!term || `${str(row.full_name)} ${str(row.title)} ${str(row.email)}`.toLowerCase().includes(term)));
  const outstanding = (person: Row) => data.personRequirements.filter((row) => row.person_id === person.id && OPEN_REQ.has(str(row.status)));
  return <>
    <PageHeader title="People & Personnel" description="Leadership, board, staff, contractors, volunteers and advisors, with the agreements and acknowledgments each role needs."
      actions={<Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'person', preset: category !== 'all' ? { category } : undefined, onSaved: (row) => navigate(`/legal/people/${row.id}`) })}>Add person</Button>} />
    <Tabs label="People by category" value={category} onChange={setCategory}
      tabs={[{ id: 'all', label: 'Everyone', count: data.people.length }, ...OPTIONS.personCategory.map((option) => ({ id: option.value, label: option.label, count: data.people.filter((row) => row.category === option.value).length }))]} />
    <div className="lg-toolbar">
      <SearchBox value={query} onChange={setQuery} placeholder="Search people" />
      <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.personStatus} all="Any status" />
    </div>
    <Panel>
      <DataTable label="People" rows={rows} onOpen={(row) => navigate(`/legal/people/${row.id}`)} columns={[
        { key: 'name', label: 'Name', render: (row) => <div className="lg-cell-main"><A href={`/legal/people/${row.id}`}>{str(row.full_name)}</A><span className="lg-muted">{str(row.title) || optionLabel(OPTIONS.personCategory, row.category)}</span></div> },
        { key: 'category', label: 'Category', render: (row) => optionLabel(OPTIONS.personCategory, row.category) },
        { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        { key: 'reqs', label: 'Paperwork', render: (row) => { const all = data.personRequirements.filter((req) => req.person_id === row.id); const open = outstanding(row).length;
          return !all.length ? <span className="lg-muted">No checklist</span> : open ? <Badge value="missing" label={`${open} outstanding`} /> : <Badge value="compliant" label={`${all.length} complete`} />; } },
        { key: 'start', label: 'Started', render: (row) => formatDate(row.start_date) || <span className="lg-muted">—</span> },
      ]} empty={<Empty title={data.people.length ? 'Nobody matches' : 'No personnel records'}>{data.people.length ? 'Change the category or status filter.' : 'Add the people who work with Flown to track their agreements, disclosures and training.'}</Empty>} />
    </Panel>
  </>;
}

function PersonDetail({ id }: { id: string }) {
  const { data, openForm, insert, patch, remove, notify, userName } = useLegal();
  const person = data.people.find((row) => row.id === id);
  const [busy, setBusy] = useState(false);
  if (!person) return <div className="lg-missing"><h1>Person not found</h1><p><A href="/legal/people">Back to People & Personnel</A></p></div>;
  const reqs = data.personRequirements.filter((row) => row.person_id === id);
  const checklist = PERSON_CHECKLIST[str(person.category)] ?? [];
  const toAdd = checklist.filter((item) => !reqs.some((req) => req.kind === item.kind));
  const addChecklist = async () => {
    setBusy(true);
    for (const item of toAdd) {
      const result = await insert('legal_person_requirements', { person_id: id, kind: item.kind, title: item.title, status: 'missing' });
      if (result.error) { notify(result.error); setBusy(false); return; }
    }
    setBusy(false);
    notify(`${toAdd.length} requirement${toAdd.length === 1 ? '' : 's'} added as missing.`);
  };
  const contracts = data.contracts.filter((contract) => reqs.some((req) => req.contract_id === contract.id));
  return <>
    <A href="/legal/people" className="lg-back"><ArrowLeft aria-hidden />People & Personnel</A>
    <header className="lg-record-head">
      <div>
        <p className="lg-ref">{optionLabel(OPTIONS.personCategory, person.category)}{person.title ? ` · ${str(person.title)}` : ''}</p>
        <h1>{str(person.full_name)}</h1>
        <div className="lg-head-meta"><Badge value={str(person.status)} />{person.profile_id ? <span>Flown profile: {userName(person.profile_id)}</span> : <span className="lg-muted">Not linked to a Flown profile</span>}</div>
      </div>
      <div className="lg-actions">
        <Button icon={<Pencil />} onClick={() => openForm({ kind: 'person', record: person })}>Edit</Button>
        <Button kind="danger" icon={<Trash2 />} title="Delete person" onClick={async () => { if (await remove('person', person)) navigate('/legal/people'); }} />
      </div>
    </header>
    <div className="lg-two">
      <div className="lg-column">
        <Panel title="Required paperwork" id="person-reqs" actions={<>
          {toAdd.length > 0 && <Button icon={<ListChecks />} disabled={busy} onClick={() => void addChecklist()}>{busy ? 'Adding…' : `Add standard checklist (${toAdd.length})`}</Button>}
          <Button icon={<Plus />} onClick={() => openForm({ kind: 'person_requirement', fixed: { person_id: id } })}>Add</Button></>}>
          {reqs.length ? <ul className="lg-checklist-rows">{reqs.map((req) => { const doc = data.documents.find((row) => row.id === req.document_id); const contract = data.contracts.find((row) => row.id === req.contract_id);
            return <li key={req.id} data-state={req.status === 'received' ? 'done' : req.status === 'not_required' ? 'na' : 'open'}>
              <div className="lg-cell-main"><strong>{str(req.title)}</strong>
                <span className="lg-muted">{optionLabel(OPTIONS.requirementKind, req.kind)}{req.completed_on ? ` · received ${formatDate(req.completed_on)}` : ''}</span>
                {(doc || contract) && <span>{doc && <A href={`/legal/documents/${doc.id}`}>{str(doc.title)}</A>}{doc && contract ? ' · ' : ''}{contract && <A href={`/legal/contracts/${contract.id}`}>{str(contract.reference_number)} · {str(contract.name)}</A>}</span>}
              </div>
              {req.expires_on ? <DueText date={req.expires_on} done={req.status !== 'received'} /> : null}
              <label className="lg-filter"><span className="lg-sr">Status of {str(req.title)}</span>
                <select value={str(req.status)} onChange={async (event) => {
                  const next = event.target.value;
                  if (next === 'received' && !req.document_id && !req.contract_id) { openForm({ kind: 'person_requirement', record: { ...req, status: 'received' }, fixed: { person_id: id }, title: 'Attach what was received' }); return; }
                  const message = await patch('legal_person_requirements', req.id, { status: next }, 'Requirement updated.'); if (message) notify(message);
                }}>{OPTIONS.requirementStatus.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <Button kind="quiet" icon={<Pencil />} title={`Edit ${str(req.title)}`} onClick={() => openForm({ kind: 'person_requirement', record: req, fixed: { person_id: id } })} />
              <Button kind="quiet" icon={<Trash2 />} title={`Remove ${str(req.title)}`} onClick={() => void remove('person_requirement', req)} />
            </li>; })}</ul>
            : <p className="lg-muted">No requirements yet. {checklist.length ? 'Add the standard checklist for this role, then attach each document as it arrives.' : ''}</p>}
          <p className="lg-muted lg-tight">Marking a requirement received needs the document or agreement attached.</p>
        </Panel>
        <Panel><RecordDocuments type="person" id={id} title="Documents" /></Panel>
      </div>
      <div className="lg-column">
        <Panel title="Details" id="person-details"><FieldGrid def={KINDS.person} row={person} skip={['full_name', 'category', 'status', 'title', 'profile_id']} /></Panel>
        {contracts.length > 0 && <Panel title="Agreements"><ul className="lg-rows">{contracts.map((contract) => <li key={contract.id}><A href={`/legal/contracts/${contract.id}`}>{str(contract.reference_number)} · {str(contract.name)}</A><Badge value={str(contract.status)} /></li>)}</ul></Panel>}
        <Panel><RecordLinks type="person" id={id} /></Panel>
        <Panel><ActivityFeed ids={[id, ...reqs.map((req) => req.id)]} /></Panel>
      </div>
    </div>
  </>;
}
