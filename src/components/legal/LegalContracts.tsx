import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, Check, FilePlus2, MessageSquareWarning, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../lib/navigate';
import { sha256Hex } from '../../lib/pdfFiles';
import { userFacingError } from '../../lib/userFacingError';
import { useLegal, safeFileName } from './legalStore';
import { KINDS, OPTIONS, fillTemplate, formatDate, formatDateTime, humanize, money, todayIso, type Row } from './legalModel';
import {
  A, ActivityFeed, Badge, Button, DataTable, Empty, FieldGrid, FilterSelect, Modal, PageHeader, Panel, RecordDocuments, RecordLinks, RecordTasks,
  SearchBox, Tabs, optionLabel, str,
} from './LegalUI';

const ContractSuite = lazy(() => import('../customers/ContractSuite').then((module) => ({ default: module.ContractSuite })));

export function ContractsPage({ id, sub }: { id?: string; sub?: string }) {
  if (id) return <ContractDetail id={id} />;
  const nda = !sub && new URLSearchParams(window.location.search).get('type') === 'nda';
  return <>
    {nda ? <PageHeader title="Non-Disclosure Agreements" description="Confidentiality agreements with partners, contractors and visitors. Clear the category filter to see every contract." actions={<ContractActions />} />
      : <PageHeader title="Contracts & Agreements" description="Every agreement Flown is party to, from drafting and review through signature, renewal and termination." actions={<ContractActions />} />}
    <Tabs label="Contracts views" value={sub === 'templates' ? 'templates' : 'list'} onChange={(tab) => navigate(tab === 'templates' ? '/legal/contracts/templates' : '/legal/contracts')}
      tabs={[{ id: 'list', label: 'Contracts' }, { id: 'templates', label: 'Templates' }]} />
    {sub === 'templates' ? <Templates /> : <ContractList />}
  </>;
}

function ContractActions() {
  const { openForm, data } = useLegal();
  const [generating, setGenerating] = useState(false);
  return <>
    <Button icon={<FilePlus2 />} onClick={() => setGenerating(true)} disabled={!data.templates.some((row) => row.active && row.kind === 'contract')}
      title={data.templates.some((row) => row.active && row.kind === 'contract') ? undefined : 'Add a contract template first'}>From template</Button>
    <Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'contract', onSaved: (row) => navigate(`/legal/contracts/${row.id}`) })}>New contract</Button>
    {generating && <GenerateFromTemplate onClose={() => setGenerating(false)} />}
  </>;
}

function ContractList() {
  const { data, lookups, userName } = useLegal();
  const params = new URLSearchParams(window.location.search);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [category, setCategory] = useState(() => { const type = params.get('type') ?? ''; return OPTIONS.contractCategory.some((option) => option.value === type) ? type : ''; });
  const [owner, setOwner] = useState('');
  const orgName = (id: unknown) => lookups.orgs.find((org) => org.id === id)?.name ?? '';
  const term = query.trim().toLowerCase();
  const rows = data.contracts.filter((row) => (!status || row.status === status || (status === 'active' && row.status === 'renewal_due'))
    && (!category || row.contract_type === category) && (!owner || row.owner_id === owner)
    && (!term || [row.name, row.reference_number, row.counterparty_name, row.description, orgName(row.organization_id),
      ...data.parties.filter((party) => party.contract_id === row.id).map((party) => party.name)].some((value) => str(value).toLowerCase().includes(term))));
  const owners = [...new Set(data.contracts.map((row) => str(row.owner_id)).filter(Boolean))].map((value) => ({ value, label: userName(value) }));
  return <>
    <div className="lg-status-strip" role="group" aria-label="Filter by status">
      {OPTIONS.contractStatus.map((option) => { const count = data.contracts.filter((row) => row.status === option.value).length; return <button key={option.value} type="button" aria-pressed={status === option.value} onClick={() => setStatus(status === option.value ? '' : option.value)}>
        <span>{option.label}</span><strong>{count}</strong></button>; })}
    </div>
    <div className="lg-toolbar">
      <SearchBox value={query} onChange={setQuery} placeholder="Search title, reference, party or company" />
      <FilterSelect label="Category" value={category} onChange={setCategory} options={OPTIONS.contractCategory} all="All categories" />
      <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.contractStatus} all="All statuses" />
      <FilterSelect label="Responsible person" value={owner} onChange={setOwner} options={owners} all="Everyone" />
    </div>
    <Panel>
      <DataTable label="Contracts" rows={rows} onOpen={(row) => navigate(`/legal/contracts/${row.id}`)} columns={[
        { key: 'ref', label: 'Reference', render: (row) => <span className="lg-mono-num">{str(row.reference_number)}</span> },
        { key: 'title', label: 'Contract', render: (row) => <div className="lg-cell-main"><A href={`/legal/contracts/${row.id}`}>{str(row.name)}</A><span className="lg-muted">{orgName(row.organization_id) || str(row.counterparty_name) || 'No counterparty recorded'}</span></div> },
        { key: 'category', label: 'Category', render: (row) => optionLabel(OPTIONS.contractCategory, row.contract_type) },
        { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        { key: 'effective', label: 'Effective', render: (row) => formatDate(row.start_date) || <span className="lg-muted">—</span> },
        { key: 'expires', label: 'Expires', render: (row) => formatDate(row.end_date) || <span className="lg-muted">—</span> },
        { key: 'value', label: 'Value', className: 'lg-num', render: (row) => row.value != null ? money(row.value, str(row.currency)) : <span className="lg-muted">—</span> },
        { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
      ]} empty={<Empty title={data.contracts.length ? 'No contracts match' : 'No contracts yet'}>{data.contracts.length ? 'Clear a filter or search for something else.' : 'Add the first agreement, or create one from a template.'}</Empty>} />
    </Panel>
  </>;
}

// Contract page -------------------------------------------------------------------------------
const DETAIL_TABS = [{ id: 'overview', label: 'Overview' }, { id: 'documents', label: 'Documents' }, { id: 'parties', label: 'Parties' }, { id: 'activity', label: 'Activity' }, { id: 'related', label: 'Related records' }];

function ContractDetail({ id }: { id: string }) {
  const api = useLegal();
  const { data, openForm, patch, confirm, reload, remove } = api;
  const row = data.contracts.find((item) => item.id === id);
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('tab') ?? 'overview');
  const changeTab = (next: string) => { setTab(next); const url = new URL(window.location.href); url.searchParams.set('tab', next); window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`); };
  if (!row) return <div className="lg-missing"><h1>Contract not found</h1><p>It may have been deleted. <A href="/legal/contracts">Back to contracts</A></p></div>;

  const reviews = data.reviews.filter((item) => item.contract_id === id);
  const openReviews = reviews.filter((item) => item.status !== 'approved');
  const signedCopy = data.contractFiles.some((file) => file.contract_id === id && file.file_kind === 'signed_copy');
  const move = async (status: string, done: string, extra: Record<string, unknown> = {}) => {
    if (openReviews.length && ['legal_review', 'pending_signature', 'active'].includes(status)
      && !await confirm({ title: 'Reviews are still open', message: `${openReviews.length} review${openReviews.length === 1 ? ' has' : 's have'} not been approved. Continue anyway?`, confirmLabel: 'Continue', variant: 'primary' })) return;
    const message = await patch('customer_contracts', id, { status, ...extra }, done);
    if (message) api.notify(message);
  };
  const status = str(row.status);
  return <>
    <A href="/legal/contracts" className="lg-back"><ArrowLeft aria-hidden />Contracts</A>
    <header className="lg-record-head">
      <div>
        <p className="lg-ref">{str(row.reference_number)} · {optionLabel(OPTIONS.contractCategory, row.contract_type)}</p>
        <h1>{str(row.name)}</h1>
        <div className="lg-head-meta"><Badge value={status} />{row.end_date ? <span>Expires {formatDate(row.end_date)}</span> : null}{row.value != null ? <span>{money(row.value, str(row.currency))}</span> : null}</div>
      </div>
      <div className="lg-actions">
        {status === 'draft' && <Button onClick={() => void move('internal_review', 'Sent to internal review.')}>Send to internal review</Button>}
        {status === 'internal_review' && <><Button kind="quiet" onClick={() => void move('draft', 'Returned to draft.')}>Back to draft</Button><Button onClick={() => void move('legal_review', 'Moved to legal review.')}>Move to legal review</Button></>}
        {status === 'legal_review' && <Button kind="quiet" onClick={() => void move('draft', 'Returned to draft.')}>Back to draft</Button>}
        {['draft', 'internal_review', 'legal_review', 'pending_signature'].includes(status) && signedCopy && <Button onClick={() => void move('active', 'Marked active from the signed copy.', { signed_at: new Date().toISOString() })}>Mark active from signed copy</Button>}
        {status === 'active' && <Button onClick={() => void move('renewal_due', 'Marked as expiring.')}>Mark expiring</Button>}
        {status === 'renewal_due' && <><Button onClick={() => void move('active', 'Marked active.')}>Renewed, mark active</Button><Button onClick={() => void move('expired', 'Marked expired.')}>Mark expired</Button></>}
        {['active', 'renewal_due'].includes(status) && <Button kind="danger" onClick={async () => { if (await confirm({ title: `Terminate ${str(row.name)}?`, message: 'The contract is recorded as terminated. Attach any termination notice to its documents.', confirmLabel: 'Terminate' })) await move('ended', 'Contract terminated.', { ended_at: new Date().toISOString() }); }}>Terminate</Button>}
        <Button icon={<Pencil />} onClick={() => openForm({ kind: 'contract', record: row })}>Edit</Button>
        <Button kind="danger" icon={<Trash2 />} title="Delete contract" onClick={async () => { if (await remove('contract', row)) navigate('/legal/contracts'); }} />
      </div>
    </header>
    <Tabs label="Contract sections" value={tab} onChange={changeTab} tabs={DETAIL_TABS.map((item) => ({ ...item,
      count: item.id === 'parties' ? data.parties.filter((party) => party.contract_id === id).length : item.id === 'documents' ? data.contractFiles.filter((file) => file.contract_id === id).length + data.links.filter((link) => link.source_type === 'contract' && link.source_id === id && link.target_type === 'document').length : undefined }))} />

    {tab === 'overview' && <div className="lg-two">
      <Panel title="Contract details" id="contract-details"><FieldGrid def={KINDS.contract} row={row} skip={['name']} /></Panel>
      <div className="lg-column">
        <Reviewers contract={row} />
        <Panel><RecordTasks type="contract" id={id} /></Panel>
      </div>
    </div>}

    {tab === 'documents' && <div className="lg-column">
      <Suspense fallback={<p className="lg-loading">Loading signing…</p>}>
        <ContractSuite contractId={id} canEditOverride onEditDetails={() => openForm({ kind: 'contract', record: row })} onChanged={reload} />
      </Suspense>
      <Amendments contract={row} />
      <Panel><RecordDocuments type="contract" id={id} title="Supporting documents in the library" /></Panel>
    </div>}

    {tab === 'parties' && <Parties contract={row} />}

    {tab === 'activity' && <Panel><ContractActivity contract={row} /></Panel>}

    {tab === 'related' && <div className="lg-two">
      <Panel title="Linked in Flown" id="contract-linked"><FieldGrid def={KINDS.contract} row={row} skip={KINDS.contract.fields.map((field) => field.key).filter((key) => !['organization_id', 'contact_id', 'grant_id', 'project_id', 'owner_id'].includes(key))} />
        <PersonnelUses contractId={id} /></Panel>
      <Panel><RecordLinks type="contract" id={id} /></Panel>
    </div>}
  </>;
}

function PersonnelUses({ contractId }: { contractId: string }) {
  const { data } = useLegal();
  const uses = data.personRequirements.filter((row) => row.contract_id === contractId);
  if (!uses.length) return null;
  return <section className="lg-subsection"><header><h3>Used by personnel records</h3></header>
    <ul className="lg-rows">{uses.map((row) => { const person = data.people.find((item) => item.id === row.person_id); return <li key={row.id}>
      {person ? <A href={`/legal/people/${person.id}`}>{str(person.full_name)}</A> : 'Person'}<span className="lg-muted">{str(row.title)}</span><Badge value={str(row.status)} /></li>; })}</ul>
  </section>;
}

function Reviewers({ contract }: { contract: Row }) {
  const { data, me, users, userName, insert, patch, remove, notify } = useLegal();
  const reviews = data.reviews.filter((row) => row.contract_id === contract.id);
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState<{ row: Row; status: 'approved' | 'changes_requested' } | null>(null);
  const [reviewer, setReviewer] = useState('');
  const [stage, setStage] = useState(contract.status === 'legal_review' ? 'legal' : 'internal');
  const [comment, setComment] = useState('');
  return <Panel title="Reviewers" id="contract-reviewers" actions={<Button icon={<UserPlus />} onClick={() => setAdding(true)}>Assign reviewer</Button>}>
    {reviews.length ? <ul className="lg-rows">{reviews.map((row) => <li key={row.id}>
      <span className="lg-cell-main"><strong>{userName(row.reviewer_id)}</strong><span className="lg-muted">{humanize(str(row.stage))} review{row.decided_at ? ` · ${formatDateTime(row.decided_at)}` : ''}{row.comment ? ` · “${str(row.comment)}”` : ''}</span></span>
      <Badge value={str(row.status)} />
      {row.reviewer_id === me.id && row.status === 'requested' && <>
        <Button icon={<Check />} onClick={() => { setComment(''); setDeciding({ row, status: 'approved' }); }}>Approve</Button>
        <Button icon={<MessageSquareWarning />} onClick={() => { setComment(''); setDeciding({ row, status: 'changes_requested' }); }}>Request changes</Button>
      </>}
      {(row.requested_by === me.id || row.reviewer_id === me.id) && row.status === 'requested' && <button type="button" className="lg-icon-button" aria-label="Withdraw review request" onClick={() => void remove('review', row)}><Trash2 /></button>}
    </li>)}</ul> : <p className="lg-muted">No reviewers assigned. Approval is recorded only by the reviewer themself.</p>}
    {adding && <Modal title="Assign a reviewer" onClose={() => setAdding(false)} onSubmit={async (event: FormEvent) => {
      event.preventDefault();
      if (!reviewer) { notify('Choose a reviewer.'); return; }
      const result = await insert('legal_contract_reviews', { contract_id: contract.id, reviewer_id: reviewer, stage, requested_by: me.id }, 'Reviewer assigned and notified.');
      if (!result.error) { setAdding(false); setReviewer(''); } else notify(result.error);
    }} footer={<><Button kind="quiet" onClick={() => setAdding(false)}>Cancel</Button><Button kind="primary" type="submit">Assign</Button></>}>
      <div className="lg-form-grid">
        <label className="lg-field"><span>Reviewer</span><select value={reviewer} onChange={(event) => setReviewer(event.target.value)}>
          <option value="">Choose…</option>{users.filter((user) => user.accountStatus !== 'removed').map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
        <label className="lg-field"><span>Stage</span><select value={stage} onChange={(event) => setStage(event.target.value)}><option value="internal">Internal review</option><option value="legal">Legal review</option></select></label>
      </div>
    </Modal>}
    {deciding && <Modal title={deciding.status === 'approved' ? 'Approve this contract' : 'Request changes'} onClose={() => setDeciding(null)} onSubmit={async (event: FormEvent) => {
      event.preventDefault();
      if (deciding.status === 'changes_requested' && comment.trim().length < 5) { notify('Describe the changes needed.'); return; }
      const message = await patch('legal_contract_reviews', deciding.row.id, { status: deciding.status, comment: comment.trim() }, deciding.status === 'approved' ? 'Review approved.' : 'Changes requested.');
      if (!message) setDeciding(null); else notify(message);
    }} footer={<><Button kind="quiet" onClick={() => setDeciding(null)}>Cancel</Button><Button kind="primary" type="submit">{deciding.status === 'approved' ? 'Approve' : 'Request changes'}</Button></>}>
      <p className="lg-muted">Your decision is recorded under your name in the audit log.</p>
      <label className="lg-field lg-wide"><span>{deciding.status === 'approved' ? 'Comment (optional)' : 'What needs to change'}</span><textarea rows={4} value={comment} onChange={(event) => setComment(event.target.value)} /></label>
    </Modal>}
  </Panel>;
}

function Amendments({ contract }: { contract: Row }) {
  const { data, openForm, remove } = useLegal();
  const rows = data.amendments.filter((row) => row.contract_id === contract.id);
  const files = data.contractFiles.filter((file) => file.contract_id === contract.id);
  return <Panel title="Amendments" id="contract-amendments" actions={<Button icon={<Plus />} onClick={() => openForm({ kind: 'amendment', fixed: { contract_id: contract.id } })}>Record amendment</Button>}>
    {rows.length ? <ul className="lg-rows">{rows.map((row) => <li key={row.id}>
      <span className="lg-cell-main"><strong>{str(row.title)}</strong><span className="lg-muted">{row.effective_date ? `Effective ${formatDate(row.effective_date)} · ` : ''}{str(row.summary)}</span>
        {row.file_id ? <span className="lg-muted">File: {str(files.find((file) => file.id === row.file_id)?.file_name)}</span> : null}</span>
      <Button icon={<Pencil />} title="Edit amendment" onClick={() => openForm({ kind: 'amendment', record: row })} />
      <Button kind="danger" icon={<Trash2 />} title="Delete amendment" onClick={() => void remove('amendment', row)} />
    </li>)}</ul> : <p className="lg-muted">No amendments recorded. Upload amendment PDFs in the agreement section above, then record what changed here.</p>}
  </Panel>;
}

function Parties({ contract }: { contract: Row }) {
  const { data, openForm, remove, lookups } = useLegal();
  const rows = data.parties.filter((row) => row.contract_id === contract.id);
  return <Panel title="Parties" id="contract-parties" actions={<Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'party', fixed: { contract_id: contract.id } })}>Add party</Button>}>
    <p className="lg-muted lg-tight">Signatures made in Flown are recorded automatically on the Documents tab. Record signatures made elsewhere here, with the date and method.</p>
    <DataTable label="Contract parties" rows={rows} onOpen={(row) => openForm({ kind: 'party', record: row })} columns={[
      { key: 'name', label: 'Party', render: (row) => <div className="lg-cell-main"><strong>{str(row.name)}</strong><span className="lg-muted">{lookups.orgs.find((org) => org.id === row.organization_id)?.name ?? ''}</span></div> },
      { key: 'role', label: 'Role', render: (row) => optionLabel(OPTIONS.partyRole, row.party_role) },
      { key: 'signatory', label: 'Signatory', render: (row) => row.signatory_name ? `${str(row.signatory_name)}${row.signatory_title ? `, ${str(row.signatory_title)}` : ''}` : <span className="lg-muted">Not recorded</span> },
      { key: 'signature', label: 'Signature', render: (row) => <span className="lg-cell-main"><Badge value={str(row.signature_status)} />{row.signed_at ? <span className="lg-muted">{formatDate(row.signed_at)} · {optionLabel(OPTIONS.signatureMethod, row.signature_method)}</span> : null}</span> },
      { key: 'remove', label: 'Remove', className: 'lg-actions-cell', render: (row) => <button type="button" className="lg-icon-button" aria-label={`Remove ${str(row.name)}`} onClick={() => void remove('party', row)}><Trash2 /></button> },
    ]} empty={<Empty title="No parties recorded">{contract.counterparty_name ? `The signing recipient is ${str(contract.counterparty_name)}. ` : ''}Add each party to the agreement, including Flown.</Empty>} />
  </Panel>;
}

function ContractActivity({ contract }: { contract: Row }) {
  const { data } = useLegal();
  const [events, setEvents] = useState<{ id: string; event_type: string; details: string; created_at: string }[]>([]);
  useEffect(() => {
    void supabase.from('customer_contract_events').select('id,event_type,details,created_at').eq('contract_id', contract.id).order('created_at', { ascending: false }).limit(50)
      .then(({ data: rows }) => setEvents((rows ?? []) as typeof events));
  }, [contract.id, contract.updated_at]);
  const ids = [contract.id, ...[...data.parties, ...data.reviews, ...data.amendments, ...data.contractFiles].filter((row) => row.contract_id === contract.id).map((row) => row.id)];
  return <>
    <ActivityFeed ids={[...new Set(ids)]} title="Audit history" limit={100} />
    {events.length > 0 && <section className="lg-subsection"><header><h3>Signing events</h3></header>
      <ol className="lg-activity">{events.map((event) => <li key={event.id}><span className="lg-dot" aria-hidden /><div><p><strong>{humanize(event.event_type)}</strong></p>{event.details && <p className="lg-muted">{event.details}</p>}<time>{formatDateTime(event.created_at)}</time></div></li>)}</ol>
    </section>}
  </>;
}

// Templates -----------------------------------------------------------------------------------
function Templates() {
  const { data, openForm, remove, patch } = useLegal();
  const [preview, setPreview] = useState<Row | null>(null);
  return <Panel title="Templates" id="contract-templates" actions={<Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'template' })}>New template</Button>}>
    <p className="lg-muted lg-tight">Flown ships no template text. Add templates your counsel has reviewed, or draft one with the Legal Assistant and have it reviewed before use.</p>
    <DataTable label="Templates" rows={data.templates} onOpen={setPreview} columns={[
      { key: 'name', label: 'Template', render: (row) => <div className="lg-cell-main"><strong>{str(row.name)}</strong><span className="lg-muted">{str(row.description)}</span></div> },
      { key: 'kind', label: 'Used for', render: (row) => humanize(str(row.kind)) },
      { key: 'category', label: 'Category', render: (row) => row.kind === 'contract' ? optionLabel(OPTIONS.contractCategory, row.category) : '—' },
      { key: 'active', label: 'Available', render: (row) => <Badge value={row.active ? 'active' : 'draft'} label={row.active ? 'Available' : 'Hidden'} /> },
      { key: 'actions', label: 'Actions', className: 'lg-actions-cell', render: (row) => <span className="lg-actions">
        <button type="button" className="lg-icon-button" aria-label={`Edit ${str(row.name)}`} onClick={() => openForm({ kind: 'template', record: row })}><Pencil /></button>
        <button type="button" className="lg-link" onClick={() => void patch('legal_templates', row.id, { active: !row.active }, row.active ? 'Template hidden.' : 'Template available.')}>{row.active ? 'Hide' : 'Make available'}</button>
        <button type="button" className="lg-icon-button" aria-label={`Delete ${str(row.name)}`} onClick={() => void remove('template', row)}><Trash2 /></button>
      </span> },
    ]} empty={<Empty title="No templates yet">Create a template with placeholders, then generate draft agreements from it.</Empty>} />
    {preview && <Modal title={str(preview.name)} wide onClose={() => setPreview(null)}><pre className="lg-template-text">{str(preview.body)}</pre></Modal>}
  </Panel>;
}

/** Lays out plain text on letter-size pages with the standard Helvetica font. */
export async function textToPdf(title: string, body: string) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setProducer('Flown Legal');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const clean = (value: string) => value.replace(/\t/g, '    ').replace(/[^\n\x20-\x7E\u00A0-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2022\u2026]/g, '?');
  const [width, height, margin, size, leading] = [612, 792, 64, 11, 15];
  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const newPage = () => { page = pdf.addPage([width, height]); y = height - margin; };
  const lines = (text: string, face: typeof font, fontSize: number) => {
    const out: string[] = [];
    for (const paragraph of clean(text).split('\n')) {
      if (!paragraph.trim()) { out.push(''); continue; }
      let line = '';
      for (const word of paragraph.split(/(\s+)/)) {
        const next = line + word;
        if (face.widthOfTextAtSize(next.trimEnd(), fontSize) > width - margin * 2 && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
        else line = next;
      }
      out.push(line.trimEnd());
    }
    return out;
  };
  for (const line of lines(title, bold, 16)) { page.drawText(line, { x: margin, y, size: 16, font: bold }); y -= 22; }
  y -= 10;
  for (const line of lines(body, font, size)) {
    if (y < margin) newPage();
    if (line) page.drawText(line, { x: margin, y, size, font });
    y -= leading;
  }
  return pdf.save();
}

function GenerateFromTemplate({ onClose }: { onClose: () => void }) {
  const { data, lookups, me, reload, notify } = useLegal();
  const templates = data.templates.filter((row) => row.active && row.kind === 'contract');
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const template = templates.find((row) => row.id === templateId);
  const [values, setValues] = useState({ title: '', counterparty: '', counterparty_email: '', organization_id: '', effective_date: '', expiration_date: '', value: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof values, value: string) => { setValues((current) => ({ ...current, [key]: value })); setError(''); };
  const organization = lookups.orgs.find((org) => org.id === values.organization_id)?.name ?? '';
  const filled = useMemo(() => template ? fillTemplate(str(template.body), {
    title: values.title, counterparty: values.counterparty, organization, effective_date: values.effective_date ? formatDate(values.effective_date) : '',
    expiration_date: values.expiration_date ? formatDate(values.expiration_date) : '', value: values.value ? money(values.value) : '', today: formatDate(todayIso()),
  }) : '', [template, values, organization]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!template) { setError('Choose a template.'); return; }
    if (!values.title.trim()) { setError('Enter a contract title.'); return; }
    if (values.counterparty_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.counterparty_email)) { setError('Enter a valid counterparty email.'); return; }
    if (values.effective_date && values.expiration_date && values.expiration_date < values.effective_date) { setError('The expiration date must be after the effective date.'); return; }
    if (values.value && (!Number.isFinite(Number(values.value)) || Number(values.value) < 0)) { setError('The value must be zero or more.'); return; }
    setBusy(true);
    const created = await supabase.from('customer_contracts').insert({
      name: values.title.trim(), contract_type: str(template.category) || 'other', status: 'draft', created_by: me.id, owner_id: me.id,
      counterparty_name: values.counterparty.trim(), counterparty_email: values.counterparty_email.trim(), organization_id: values.organization_id || null,
      start_date: values.effective_date || null, end_date: values.expiration_date || null, value: values.value ? Number(values.value) : null, currency: 'USD',
      description: `Generated from the template “${str(template.name)}”.`,
    }).select('id').single();
    if (created.error || !created.data) { setBusy(false); setError(userFacingError(created.error, 'The contract was not created.')); return; }
    const contractId = created.data.id as string;
    try {
      const bytes = await textToPdf(values.title.trim(), filled);
      const fileName = `${safeFileName(values.title.trim())}.pdf`;
      const path = `${me.id}/${contractId}/${crypto.randomUUID()}-${fileName}`;
      const stored = await supabase.storage.from('contracts-files').upload(path, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: false });
      if (stored.error) throw stored.error;
      const file = await supabase.from('customer_contract_files').insert({
        contract_id: contractId, uploaded_by: me.id, file_name: fileName, storage_path: path, file_size: bytes.byteLength,
        mime_type: 'application/pdf', file_kind: 'original_pdf', sha256: await sha256Hex(bytes),
      });
      if (file.error) { await supabase.storage.from('contracts-files').remove([path]); throw file.error; }
      await supabase.from('customer_contract_events').insert({ contract_id: contractId, actor_id: me.id, event_type: 'created', details: `Draft generated from the template “${str(template.name)}”.` });
    } catch (failure) {
      notify(`The contract was created, but its PDF was not: ${userFacingError(failure, 'upload the agreement manually')}`);
    }
    await reload();
    setBusy(false);
    onClose();
    navigate(`/legal/contracts/${contractId}?tab=documents`);
  };

  return <Modal title="Create a contract from a template" wide onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create draft and PDF'}</Button></>}>
    <div className="lg-form-grid">
      <label className="lg-field lg-wide"><span>Template</span><select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
        {templates.map((row) => <option key={row.id} value={row.id}>{str(row.name)}</option>)}</select></label>
      <label className="lg-field"><span>Contract title *</span><input value={values.title} onChange={(event) => set('title', event.target.value)} maxLength={200} /></label>
      <label className="lg-field"><span>Company or organization</span><select value={values.organization_id} onChange={(event) => set('organization_id', event.target.value)}>
        <option value="">None</option>{lookups.orgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>
      <label className="lg-field"><span>Counterparty signer</span><input value={values.counterparty} onChange={(event) => set('counterparty', event.target.value)} /></label>
      <label className="lg-field"><span>Counterparty email</span><input type="email" value={values.counterparty_email} onChange={(event) => set('counterparty_email', event.target.value)} /></label>
      <label className="lg-field"><span>Effective date</span><input type="date" value={values.effective_date} onChange={(event) => set('effective_date', event.target.value)} /></label>
      <label className="lg-field"><span>Expiration date</span><input type="date" value={values.expiration_date} onChange={(event) => set('expiration_date', event.target.value)} /></label>
      <label className="lg-field"><span>Value (USD)</span><input type="number" min={0} step="any" value={values.value} onChange={(event) => set('value', event.target.value)} /></label>
    </div>
    <section className="lg-subsection"><header><h3>Preview</h3></header><pre className="lg-template-text">{filled || 'Choose a template to preview it.'}</pre>
      <p className="lg-muted">Blanks show as a line. The draft is created as a PDF you can review, edit outside Flown and replace, then send for signature.</p></section>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}
