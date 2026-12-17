import { useMemo, useState, type FormEvent } from 'react';
import { ClipboardCheck, ListPlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { useLegal } from './legalStore';
import { COMPLIANCE_CATALOG, OPTIONS, formatDate, formatDateTime, humanize, type Row } from './legalModel';
import { RecordCollection } from './LegalCollection';
import { Badge, Button, DueText, FilterSelect, Modal, PageHeader, SearchBox, Tabs, optionLabel, str } from './LegalUI';

const AREAS = [{ id: 'all', label: 'All requirements' }, { id: 'organizational', label: 'Organizational' }, { id: 'aviation', label: 'Aviation' }, { id: 'operational', label: 'Operational' }];
const APPLICABILITY_VIEWS = [
  { value: 'applies_now', label: 'Applies now' }, { value: 'future_operations', label: 'May apply to future operations' },
  { value: 'not_applicable', label: 'Reviewed, does not apply' }, { value: 'not_reviewed', label: 'Not reviewed yet' },
];

export function CompliancePage({ sub }: { sub?: string }) {
  const { data, userName } = useLegal();
  const area = AREAS.some((item) => item.id === sub) ? sub! : 'all';
  const [applicability, setApplicability] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState(false);
  const [reviewing, setReviewing] = useState<Row | null>(null);
  const term = query.trim().toLowerCase();
  const inArea = data.compliance.filter((row) => area === 'all' || row.area === area);
  const rows = inArea.filter((row) => (!applicability || row.applicability === applicability) && (!status || row.status === status)
    && (!term || ['name', 'topic', 'authority', 'reference', 'description'].some((key) => str(row[key]).toLowerCase().includes(term))));
  const summary = AREAS.slice(1).map((item) => {
    const list = data.compliance.filter((row) => row.area === item.id);
    return { ...item, total: list.length, verified: list.filter((row) => row.status === 'compliant' && row.verified_at).length, open: list.filter((row) => ['non_compliant', 'not_reviewed', 'awaiting_verification'].includes(str(row.status))).length };
  });

  return <>
    <PageHeader title="Regulatory Compliance" description="Organizational, aviation and operational requirements. A status changes only when a person reviews the requirement and records what they checked."
      actions={<><Button icon={<ListPlus />} onClick={() => setCatalog(true)}>Add common requirements</Button></>} />
    <dl className="lg-stats lg-stats-3">{summary.map((item) => <div key={item.id}>
      <dt>{item.label}</dt><dd>{item.total}</dd>
      <small>{item.total ? `${item.verified} verified compliant · ${item.open} need action` : 'No requirements recorded'}</small>
    </div>)}</dl>
    <Tabs label="Compliance areas" value={area} onChange={(id) => navigate(id === 'all' ? '/legal/compliance' : `/legal/compliance/${id}`)}
      tabs={AREAS.map((item) => ({ ...item, count: item.id === 'all' ? data.compliance.length : data.compliance.filter((row) => row.area === item.id).length }))} />
    <div className="lg-segmented" role="group" aria-label="Applicability">
      <button type="button" aria-pressed={!applicability} onClick={() => setApplicability('')}>All <span>{inArea.length}</span></button>
      {APPLICABILITY_VIEWS.map((view) => <button key={view.value} type="button" aria-pressed={applicability === view.value} onClick={() => setApplicability(view.value)}>
        {view.label} <span>{inArea.filter((row) => row.applicability === view.value).length}</span></button>)}
    </div>
    <RecordCollection kind="compliance" rows={rows} label="Compliance requirements" addLabel="Add requirement"
      preset={area !== 'all' ? { area } : undefined}
      toolbar={<><SearchBox value={query} onChange={setQuery} placeholder="Search requirements, authorities, references" />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={OPTIONS.complianceStatus} all="All statuses" /></>}
      emptyTitle={data.compliance.length ? 'No requirements match' : 'No requirements recorded'}
      emptyBody={data.compliance.length ? 'Clear a filter to see more.' : 'Add a requirement, or start from the list of common requirements. Each starts as Not reviewed.'}
      subtitle={(row) => `${humanize(str(row.area))}${row.reference ? ` · ${str(row.reference)}` : ''}`}
      detail={(row) => <ComplianceStatus row={row} onReview={() => setReviewing(row)} />}
      columns={[
        { key: 'name', label: 'Requirement', render: (row) => <div className="lg-cell-main"><strong>{str(row.name)}</strong><span className="lg-muted">{str(row.topic) || humanize(str(row.area))}</span></div> },
        { key: 'authority', label: 'Authority and reference', render: (row) => <div className="lg-cell-main"><span>{str(row.authority) || '—'}</span><span className="lg-muted">{str(row.reference)}</span></div> },
        { key: 'applicability', label: 'Applicability', render: (row) => <Badge value={str(row.applicability)} label={optionLabel(OPTIONS.applicability, row.applicability)} /> },
        { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
        { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
        { key: 'due', label: 'Due', render: (row) => row.due_date ? <DueText date={row.due_date} /> : row.renewal_date ? <DueText date={row.renewal_date} /> : <span className="lg-muted">—</span> },
        { key: 'reviewed', label: 'Last reviewed', render: (row) => row.last_reviewed_at ? <div className="lg-cell-main"><span>{formatDate(row.last_reviewed_at)}</span><span className="lg-muted">{userName(row.last_reviewed_by)}</span></div> : <span className="lg-muted">Never</span> },
      ]} />
    {catalog && <CatalogDialog onClose={() => setCatalog(false)} />}
    {reviewing && <ReviewDialog row={reviewing} onClose={() => setReviewing(null)} />}
  </>;
}

function ComplianceStatus({ row, onReview }: { row: Row; onReview: () => void }) {
  const { data, userName } = useLegal();
  const history = data.complianceReviews.filter((review) => review.requirement_id === row.id);
  return <div className="lg-review-block">
    <div className="lg-entity-status">
      <div><span>Applicability</span><Badge value={str(row.applicability)} label={optionLabel(OPTIONS.applicability, row.applicability)} /></div>
      <div><span>Status</span><Badge value={str(row.status)} /></div>
      <div><span>Verified</span><strong>{row.verified_at ? `${userName(row.verified_by)}, ${formatDate(row.verified_at)}` : 'Not verified'}</strong></div>
    </div>
    {row.verification_note ? <p className="lg-quote">{str(row.verification_note)}</p> : null}
    <Button kind="primary" icon={<ClipboardCheck />} onClick={onReview}>Review requirement</Button>
    {history.length > 0 && <section className="lg-subsection"><header><h3>Review history</h3></header>
      <ol className="lg-activity">{history.map((review) => <li key={review.id}><span className="lg-dot" data-action="compliance_review" aria-hidden />
        <div><p><strong>{userName(review.reviewer_id)}</strong> {humanize(str(review.from_status)).toLowerCase()} → {humanize(str(review.to_status)).toLowerCase()}
          {review.from_applicability !== review.to_applicability ? `, ${optionLabel(OPTIONS.applicability, review.to_applicability).toLowerCase()}` : ''}</p>
          <p className="lg-muted">{str(review.note)}</p>
          {review.evidence_document_id ? <p className="lg-muted">Evidence: {str(data.documents.find((doc) => doc.id === review.evidence_document_id)?.title ?? 'restricted document')}</p> : null}
          <time>{formatDateTime(review.created_at)}</time></div></li>)}</ol>
    </section>}
  </div>;
}

function ReviewDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const { rpc, data } = useLegal();
  const [applicability, setApplicability] = useState(str(row.applicability) === 'not_reviewed' ? 'applies_now' : str(row.applicability));
  const [status, setStatus] = useState(str(row.status) === 'not_reviewed' ? 'applicable' : str(row.status));
  const [note, setNote] = useState('');
  const [evidence, setEvidence] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const statusOptions = useMemo(() => applicability === 'not_applicable'
    ? OPTIONS.complianceStatus.filter((option) => option.value === 'not_applicable')
    : OPTIONS.complianceStatus.filter((option) => option.value !== 'not_applicable' && (applicability !== 'not_reviewed' || option.value !== 'compliant')), [applicability]);
  const effectiveStatus = statusOptions.some((option) => option.value === status) ? status : statusOptions[0].value;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (note.trim().length < 10) { setError('Describe what you reviewed, in at least 10 characters.'); return; }
    if (effectiveStatus === 'compliant' && !confirmed) { setError('Confirm that you verified the requirement is met.'); return; }
    setBusy(true);
    const result = await rpc('legal_review_requirement', { p_requirement_id: row.id, p_status: effectiveStatus, p_applicability: applicability, p_note: note.trim(), p_evidence_document_id: evidence || null }, 'Review recorded.');
    setBusy(false);
    if (result.error) setError(result.error); else onClose();
  };
  return <Modal title={`Review: ${str(row.name)}`} onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Recording…' : 'Record review'}</Button></>}>
    <p className="lg-muted">Your review is recorded under your name with the date. Uploading a document does not by itself make a requirement compliant.</p>
    <div className="lg-form-grid">
      <label className="lg-field"><span>Does it apply to Flown?</span><select value={applicability} onChange={(event) => { setApplicability(event.target.value); setError(''); }}>
        {OPTIONS.applicability.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="lg-field"><span>Status</span><select value={effectiveStatus} onChange={(event) => { setStatus(event.target.value); setError(''); }}>
        {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="lg-field lg-wide"><span>What you reviewed *</span><textarea rows={4} value={note} onChange={(event) => { setNote(event.target.value); setError(''); }}
        placeholder="For example: Checked FAA DroneZone, registration FA3XXXXXXX is current until …" aria-describedby="review-note-help" />
        <small id="review-note-help">At least 10 characters. Name the sources you checked.</small></label>
      <label className="lg-field lg-wide"><span>Evidence document</span><select value={evidence} onChange={(event) => setEvidence(event.target.value)}>
        <option value="">None</option>{data.documents.map((doc) => <option key={doc.id} value={doc.id}>{str(doc.title)}</option>)}</select></label>
      {effectiveStatus === 'compliant' && <label className="lg-check lg-wide"><input type="checkbox" checked={confirmed} onChange={(event) => { setConfirmed(event.target.checked); setError(''); }} />
        <span>I verified this requirement is currently met, and my name will be recorded as the verifier.</span></label>}
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}

function CatalogDialog({ onClose }: { onClose: () => void }) {
  const { data, me, reload, notify } = useLegal();
  const existing = new Set(data.compliance.map((row) => str(row.name).toLowerCase()));
  const available = COMPLIANCE_CATALOG.filter((item) => !existing.has(item.name.toLowerCase()));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const toggle = (name: string) => setPicked((current) => { const next = new Set(current); if (next.has(name)) next.delete(name); else next.add(name); return next; });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!picked.size) { notify('Choose at least one requirement.'); return; }
    setBusy(true);
    const rows = available.filter((item) => picked.has(item.name)).map((item) => ({ ...item, owner_id: me.id }));
    const { error } = await supabase.from('legal_compliance_requirements').insert(rows);
    setBusy(false);
    if (error) { notify(userFacingError(error, 'The requirements were not added.')); return; }
    await reload();
    notify(`${rows.length} requirement${rows.length === 1 ? '' : 's'} added as Not reviewed.`);
    onClose();
  };
  return <Modal title="Add common requirements" wide onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy || !picked.size}>{busy ? 'Adding…' : `Add ${picked.size || ''} as Not reviewed`}</Button></>}>
    <p className="lg-muted">A starting list of rules that commonly affect drone operations, station deployments and nonprofits. Each is added as Not reviewed, for someone to confirm whether and how it applies. Check the current text of each regulation.</p>
    {available.length ? AREAS.slice(1).map((area) => {
      const items = available.filter((item) => item.area === area.id);
      if (!items.length) return null;
      return <fieldset key={area.id} className="lg-catalog"><legend>{area.label}</legend>
        <button type="button" className="lg-link" onClick={() => setPicked((current) => { const next = new Set(current); const all = items.every((item) => next.has(item.name)); items.forEach((item) => all ? next.delete(item.name) : next.add(item.name)); return next; })}>
          {items.every((item) => picked.has(item.name)) ? 'Clear all' : 'Select all'}</button>
        {items.map((item) => <label key={item.name} className="lg-check"><input type="checkbox" checked={picked.has(item.name)} onChange={() => toggle(item.name)} />
          <span><strong>{item.name}</strong> <span className="lg-muted">{item.authority} · {item.reference}</span><small>{item.description}</small></span></label>)}
      </fieldset>;
    }) : <p className="lg-muted">Every common requirement is already on your list.</p>}
  </Modal>;
}
