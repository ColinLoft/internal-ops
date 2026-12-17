import { useState, type FormEvent } from 'react';
import { ArrowLeft, Lock, Pencil, Plus, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useLegal } from './legalStore';
import { KINDS, OPTIONS, formatDate, formatDateTime, humanize, isOpenMatter, type Row } from './legalModel';
import {
  A, ActivityFeed, Badge, Button, DataTable, Drawer, Empty, FieldGrid, FilterSelect, Modal, PageHeader, Panel, RecordDocuments, RecordLinks, RecordTasks,
  SearchBox, Tabs, focusParam, optionLabel, setFocusParam, str,
} from './LegalUI';

const TABS = [{ id: 'all', label: 'All' }, { id: 'incidents', label: 'Incidents' }, { id: 'legal', label: 'Legal matters' }, { id: 'holds', label: 'Legal holds' }];

export function MattersPage({ id, sub }: { id?: string; sub?: string }) {
  const { data, openForm } = useLegal();
  if (id) return <MatterDetail id={id} />;
  const tab = TABS.some((item) => item.id === sub) ? sub! : 'all';
  return <>
    <PageHeader title="Incidents & Legal Matters" description="Aircraft and operational incidents, disputes, claims, inquiries and complaints, with legal holds to preserve records."
      actions={<>
        <Button icon={<Plus />} onClick={() => openForm({ kind: 'matter', preset: { kind: 'matter' }, title: 'Create a legal matter', onSaved: (row) => navigate(`/legal/matters/${row.id}`) })}>Legal matter</Button>
        <Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'matter', preset: { kind: 'incident' }, title: 'Record an incident', onSaved: (row) => navigate(`/legal/matters/${row.id}`) })}>Record incident</Button>
      </>} />
    <Tabs label="Matter views" value={tab} onChange={(next) => navigate(next === 'all' ? '/legal/matters' : `/legal/matters/${next}`)} tabs={TABS.map((item) => ({ ...item,
      count: item.id === 'holds' ? data.holds.filter((row) => row.status === 'active').length : item.id === 'all' ? data.matters.length : data.matters.filter((row) => row.kind === (item.id === 'incidents' ? 'incident' : 'matter')).length }))} />
    {tab === 'holds' ? <Holds /> : <MatterList kind={tab === 'incidents' ? 'incident' : tab === 'legal' ? 'matter' : ''} />}
  </>;
}

function MatterList({ kind }: { kind: string }) {
  const { data, userName } = useLegal();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('open');
  const term = query.trim().toLowerCase();
  const rows = data.matters.filter((row) => (!kind || row.kind === kind) && (!category || row.category === category)
    && (!status || (status === 'open' ? isOpenMatter(row) : row.status === status))
    && (!term || ['title', 'reference_number', 'location', 'description', 'people_involved'].some((key) => str(row[key]).toLowerCase().includes(term))));
  const held = (id: string) => data.holds.some((hold) => hold.status === 'active' && (hold.matter_id === id || data.holdItems.some((item) => item.hold_id === hold.id && item.record_type === 'matter' && item.record_id === id)));
  return <>
    <div className="lg-toolbar">
      <SearchBox value={query} onChange={setQuery} placeholder="Search by title, reference, location or people" />
      <FilterSelect label="Category" value={category} onChange={setCategory} options={OPTIONS.matterCategory} all="All categories" />
      <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: 'open', label: 'Open, investigating or awaiting response' }, ...OPTIONS.matterStatus]} all="Any status" />
    </div>
    <Panel>
      <DataTable label="Incidents and matters" rows={rows} onOpen={(row) => navigate(`/legal/matters/${row.id}`)} columns={[
        { key: 'ref', label: 'Reference', render: (row) => <span className="lg-mono-num">{str(row.reference_number)}</span> },
        { key: 'title', label: 'Title', render: (row) => <div className="lg-cell-main"><A href={`/legal/matters/${row.id}`}>{str(row.title)}</A><span className="lg-muted">{optionLabel(OPTIONS.matterCategory, row.category)}{row.location ? ` · ${str(row.location)}` : ''}</span></div> },
        { key: 'date', label: 'Date', render: (row) => formatDate(row.occurred_on) || <span className="lg-muted">—</span> },
        { key: 'severity', label: 'Severity', render: (row) => <Badge value={str(row.severity)} /> },
        { key: 'status', label: 'Status', render: (row) => <span className="lg-cell-inline"><Badge value={str(row.status)} />{held(row.id) && <Lock aria-label="Under legal hold" className="lg-hold-icon" />}</span> },
        { key: 'owner', label: 'Responsible', render: (row) => row.owner_id ? userName(row.owner_id) : <Badge value="missing" label="Unassigned" /> },
      ]} empty={<Empty title={data.matters.length ? 'Nothing matches' : 'No incidents or matters recorded'}>{data.matters.length ? 'Change the status filter to include closed records.' : 'Record an incident as soon as it happens, while details are fresh.'}</Empty>} />
    </Panel>
  </>;
}

function MatterDetail({ id }: { id: string }) {
  const { data, openForm, patch, remove, notify } = useLegal();
  const row = data.matters.find((item) => item.id === id);
  const [holding, setHolding] = useState(false);
  if (!row) return <div className="lg-missing"><h1>Record not found</h1><p><A href="/legal/matters">Back to incidents and matters</A></p></div>;
  const holds = data.holds.filter((hold) => hold.matter_id === id || data.holdItems.some((item) => item.hold_id === hold.id && item.record_type === 'matter' && item.record_id === id));
  const claims = data.claims.filter((claim) => claim.matter_id === id);
  return <>
    <A href="/legal/matters" className="lg-back"><ArrowLeft aria-hidden />Incidents & Legal Matters</A>
    <header className="lg-record-head">
      <div>
        <p className="lg-ref">{str(row.reference_number)} · {humanize(str(row.kind))} · {optionLabel(OPTIONS.matterCategory, row.category)}</p>
        <h1>{str(row.title)}</h1>
        <div className="lg-head-meta"><Badge value={str(row.status)} /><Badge value={str(row.severity)} label={`${humanize(str(row.severity))} severity`} />
          {row.occurred_on ? <span>{formatDate(row.occurred_on)}</span> : null}{holds.some((hold) => hold.status === 'active') && <Badge value="critical" label="Legal hold" />}</div>
      </div>
      <div className="lg-actions">
        <label className="lg-filter"><span className="lg-sr">Status</span><select aria-label="Status" value={str(row.status)} onChange={(event) => void patch('legal_matters', id, { status: event.target.value }, `Status set to ${humanize(event.target.value).toLowerCase()}.`).then((message) => message && notify(message))}>
          {OPTIONS.matterStatus.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <Button icon={<ShieldCheck />} onClick={() => setHolding(true)}>Place legal hold</Button>
        <Button icon={<Pencil />} onClick={() => openForm({ kind: 'matter', record: row })}>Edit</Button>
        <Button kind="danger" icon={<Trash2 />} title="Delete record" onClick={async () => { if (await remove('matter', row)) navigate('/legal/matters'); }} />
      </div>
    </header>
    <div className="lg-two">
      <div className="lg-column">
        <Panel title="Details" id="matter-details"><FieldGrid def={KINDS.matter} row={row} skip={['title', 'kind', 'category', 'status', 'severity']} /></Panel>
        <Panel><RecordDocuments type="matter" id={id} title="Supporting documents and photographs" /></Panel>
        <Panel><RecordTasks type="matter" id={id} /></Panel>
      </div>
      <div className="lg-column">
        <Panel title="Legal holds" id="matter-holds">
          {holds.length ? <ul className="lg-rows">{holds.map((hold) => <li key={hold.id}>{hold.status === 'active' ? <Lock aria-hidden /> : <Unlock aria-hidden />}
            <A href={`/legal/matters/holds?focus=${hold.id}`}>{str(hold.title)}</A><Badge value={hold.status === 'active' ? 'critical' : 'closed'} label={hold.status === 'active' ? 'Active' : 'Released'} /></li>)}</ul>
            : <p className="lg-muted">No hold. Place one when litigation or an investigation is reasonably anticipated.</p>}
        </Panel>
        <Panel title="Insurance claims" id="matter-claims" actions={<Button icon={<Plus />} onClick={() => openForm({ kind: 'claim', preset: { matter_id: id, title: str(row.title) } })}>Add claim</Button>}>
          {claims.length ? <ul className="lg-rows">{claims.map((claim) => <li key={claim.id}><A href={`/legal/insurance/claims?focus=${claim.id}`}>{str(claim.title)}</A><span className="lg-muted">{str(claim.claim_number)}</span><Badge value={str(claim.status)} /></li>)}</ul>
            : <p className="lg-muted">{row.insurance_claim_ref ? `Reference recorded: ${str(row.insurance_claim_ref)}.` : 'No claim recorded.'}</p>}
        </Panel>
        <Panel><RecordLinks type="matter" id={id} /></Panel>
        <Panel><ActivityFeed ids={[id, ...holds.map((hold) => hold.id), ...claims.map((claim) => claim.id)]} /></Panel>
      </div>
    </div>
    {holding && <HoldForm matter={row} onClose={() => setHolding(false)} />}
  </>;
}

function HoldForm({ matter, onClose }: { matter?: Row; onClose: () => void }) {
  const { insert, data } = useLegal();
  const [title, setTitle] = useState(matter ? `Hold: ${str(matter.title)}` : '');
  const [matterId, setMatterId] = useState(matter?.id ?? '');
  const [scope, setScope] = useState('');
  const [custodians, setCustodians] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError('Name the hold.'); return; }
    if (scope.trim().length < 5) { setError('Describe what must be preserved.'); return; }
    setBusy(true);
    const result = await insert('legal_holds', { title: title.trim(), matter_id: matterId || null, scope: scope.trim(), custodians: custodians.trim() }, 'Legal hold placed.');
    if (!result.error && result.row && matterId) await insert('legal_hold_items', { hold_id: result.row.id, record_type: 'matter', record_id: matterId });
    setBusy(false);
    if (result.error) setError(result.error); else { onClose(); navigate(`/legal/matters/holds?focus=${result.row!.id}`); }
  };
  return <Modal title="Place a legal hold" onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Placing…' : 'Place hold'}</Button></>}>
    <p className="lg-muted">Records under an active hold cannot be deleted. Releasing a hold needs a written reason, and holds cannot be deleted.</p>
    <div className="lg-form-grid">
      <label className="lg-field lg-wide"><span>Hold name *</span><input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="lg-field lg-wide"><span>Incident or matter</span><select value={matterId} onChange={(event) => setMatterId(event.target.value)} disabled={!!matter}>
        <option value="">None</option>{data.matters.map((row) => <option key={row.id} value={row.id}>{str(row.reference_number)} · {str(row.title)}</option>)}</select></label>
      <label className="lg-field lg-wide"><span>What must be preserved *</span><textarea rows={4} value={scope} onChange={(event) => setScope(event.target.value)} placeholder="Flight logs, telemetry, photos, emails and messages about …" /></label>
      <label className="lg-field lg-wide"><span>Custodians</span><textarea rows={2} value={custodians} onChange={(event) => setCustodians(event.target.value)} placeholder="People who hold relevant records" /></label>
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}

function Holds() {
  const { data, userName } = useLegal();
  const [selected, setSelected] = useState<string | null>(() => focusParam());
  const [creating, setCreating] = useState(false);
  const select = (id: string | null) => { setSelected(id); setFocusParam(id); };
  const hold = data.holds.find((row) => row.id === selected);
  return <div className="lg-collection" data-open={hold ? true : undefined}>
    <div className="lg-collection-list">
      <div className="lg-toolbar"><span className="lg-muted">Every member with Legal access can see holds. Placing, adding to and releasing a hold is recorded in the audit log.</span><span className="lg-spacer" />
        <Button kind="primary" icon={<ShieldCheck />} onClick={() => setCreating(true)}>Place legal hold</Button></div>
      <DataTable label="Legal holds" rows={data.holds} onOpen={(row) => select(row.id)} selectedId={selected} columns={[
        { key: 'title', label: 'Hold', render: (row) => <div className="lg-cell-main"><strong>{str(row.title)}</strong><span className="lg-muted lg-clamp">{str(row.scope)}</span></div> },
        { key: 'matter', label: 'Matter', render: (row) => { const matter = data.matters.find((item) => item.id === row.matter_id); return matter ? <A href={`/legal/matters/${matter.id}`}>{str(matter.reference_number)}</A> : <span className="lg-muted">—</span>; } },
        { key: 'items', label: 'Records held', className: 'lg-num', render: (row) => data.holdItems.filter((item) => item.hold_id === row.id).length },
        { key: 'issued', label: 'Issued', render: (row) => <div className="lg-cell-main"><span>{formatDate(row.issued_at)}</span><span className="lg-muted">{userName(row.issued_by)}</span></div> },
        { key: 'status', label: 'Status', render: (row) => <Badge value={row.status === 'active' ? 'critical' : 'closed'} label={row.status === 'active' ? 'Active' : 'Released'} /> },
      ]} empty={<Empty title="No legal holds">Place a hold when litigation or an investigation is reasonably anticipated.</Empty>} />
    </div>
    {hold && <HoldDrawer hold={hold} onClose={() => select(null)} />}
    {creating && <HoldForm onClose={() => setCreating(false)} />}
  </div>;
}

const HOLDABLE = [{ value: 'document', label: 'Document' }, { value: 'contract', label: 'Contract' }, { value: 'matter', label: 'Incident or matter' }];

function HoldDrawer({ hold, onClose }: { hold: Row; onClose: () => void }) {
  const { data, userName, insert, patch, notify } = useLegal();
  const [adding, setAdding] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [type, setType] = useState('document');
  const [recordId, setRecordId] = useState('');
  const [reason, setReason] = useState('');
  const items = data.holdItems.filter((item) => item.hold_id === hold.id);
  const active = hold.status === 'active';
  const choices = (type === 'document' ? data.documents.map((row) => ({ id: row.id, label: str(row.title) }))
    : type === 'contract' ? data.contracts.map((row) => ({ id: row.id, label: `${str(row.reference_number)} · ${str(row.name)}` }))
      : data.matters.map((row) => ({ id: row.id, label: `${str(row.reference_number)} · ${str(row.title)}` })))
    .filter((choice) => !items.some((item) => item.record_type === type && item.record_id === choice.id));
  const describe = (item: Row) => {
    const id = str(item.record_id);
    if (item.record_type === 'document') { const doc = data.documents.find((row) => row.id === id); return { label: doc ? str(doc.title) : 'Restricted document', href: `/legal/documents/${id}` }; }
    if (item.record_type === 'contract') { const contract = data.contracts.find((row) => row.id === id); return { label: contract ? `${str(contract.reference_number)} · ${str(contract.name)}` : 'Contract', href: `/legal/contracts/${id}` }; }
    if (item.record_type === 'matter') { const matter = data.matters.find((row) => row.id === id); return { label: matter ? `${str(matter.reference_number)} · ${str(matter.title)}` : 'Matter', href: `/legal/matters/${id}` }; }
    return { label: 'Contract file', href: null };
  };
  return <Drawer title={str(hold.title)} subtitle={active ? `Active since ${formatDate(hold.issued_at)}` : `Released ${formatDate(hold.released_at)}`} onClose={onClose}
    actions={active ? <><Button icon={<Plus />} onClick={() => setAdding(true)}>Add records</Button><Button kind="danger" icon={<Unlock />} onClick={() => setReleasing(true)}>Release hold</Button></> : undefined}>
    <dl className="lg-fields">
      <div className="lg-wide"><dt>What must be preserved</dt><dd className="lg-pre">{str(hold.scope)}</dd></div>
      <div className="lg-wide"><dt>Custodians</dt><dd className="lg-pre">{str(hold.custodians) || <span className="lg-muted">Not recorded</span>}</dd></div>
      <div><dt>Issued by</dt><dd>{userName(hold.issued_by)}, {formatDateTime(hold.issued_at)}</dd></div>
      {!active && <div><dt>Released by</dt><dd>{userName(hold.released_by)}, {formatDateTime(hold.released_at)}</dd></div>}
      {!active && <div className="lg-wide"><dt>Release reason</dt><dd className="lg-pre">{str(hold.release_reason)}</dd></div>}
    </dl>
    <section className="lg-subsection"><header><h3>Records preserved · {items.length}</h3></header>
      {items.length ? <ul className="lg-rows">{items.map((item) => { const info = describe(item); return <li key={item.id}><Lock aria-hidden /><span className="lg-muted">{humanize(str(item.record_type))}</span>
        {info.href ? <A href={info.href}>{info.label}</A> : <span>{info.label}</span>}</li>; })}</ul> : <p className="lg-muted">No specific records added yet.</p>}
    </section>
    <ActivityFeed ids={[hold.id, ...items.map((item) => item.id)]} />
    {adding && <Modal title="Add records to the hold" onClose={() => setAdding(false)} onSubmit={async (event: FormEvent) => {
      event.preventDefault();
      if (!recordId) { notify('Choose a record.'); return; }
      const result = await insert('legal_hold_items', { hold_id: hold.id, record_type: type, record_id: recordId }, 'Record added to the hold.');
      if (!result.error) { setRecordId(''); setAdding(false); } else notify(result.error);
    }} footer={<><Button kind="quiet" onClick={() => setAdding(false)}>Cancel</Button><Button kind="primary" type="submit">Add to hold</Button></>}>
      <div className="lg-form-grid">
        <label className="lg-field"><span>Record type</span><select value={type} onChange={(event) => { setType(event.target.value); setRecordId(''); }}>{HOLDABLE.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <label className="lg-field"><span>Record</span><select value={recordId} onChange={(event) => setRecordId(event.target.value)}><option value="">{choices.length ? 'Choose…' : 'Nothing left to add'}</option>
          {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label>
      </div>
    </Modal>}
    {releasing && <Modal title="Release legal hold" onClose={() => setReleasing(false)} onSubmit={async (event: FormEvent) => {
      event.preventDefault();
      if (reason.trim().length < 5) { notify('Give the reason for releasing the hold.'); return; }
      const message = await patch('legal_holds', hold.id, { status: 'released', release_reason: reason.trim() }, 'Legal hold released.');
      if (!message) setReleasing(false); else notify(message);
    }} footer={<><Button kind="quiet" onClick={() => setReleasing(false)}>Cancel</Button><Button kind="danger" type="submit">Release hold</Button></>}>
      <p className="lg-muted">Once released, the held records can be deleted again under normal rules. A released hold cannot be reopened; place a new one if needed.</p>
      <label className="lg-field lg-wide"><span>Reason for release *</span><textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Matter settled and the limitation period has passed, on counsel’s advice" /></label>
    </Modal>}
  </Drawer>;
}
