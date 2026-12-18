import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { PenLine, Pencil } from 'lucide-react';
import { consumeNewParam } from '../../lib/navigate';
import { useLegal } from './legalStore';
import { OPTIONS, formatDate, isPendingSignature, signatureRows, todayIso, type Row } from './legalModel';
import { A, Badge, Button, DataTable, Empty, Modal, PageHeader, SearchBox, Tabs, optionLabel, str } from './LegalUI';

const VIEWS = [{ id: 'pending', label: 'Awaiting signature' }, { id: 'signed', label: 'Signed' }, { id: 'declined', label: 'Declined' }, { id: 'all', label: 'All' }];

export function SignaturesPage() {
  const { data, openForm } = useLegal();
  const [view, setView] = useState('pending');
  const [query, setQuery] = useState('');
  const [recording, setRecording] = useState<{ contractId?: string; partyId?: string } | null>(null);
  useEffect(() => { if (consumeNewParam(/^\/legal\/signatures\/?$/) !== null) setRecording({}); }, []);
  const all = useMemo(() => signatureRows(data), [data]);
  const term = query.trim().toLowerCase();
  const inView = (item: { party: Row; contract: Row }) => view === 'all' ? true : view === 'pending' ? isPendingSignature(item) : item.party.signature_status === view;
  const rows = all.filter((item) => inView(item) && (!term || [item.party.name, item.party.signatory_name, item.party.email, item.contract.name, item.contract.counterparty_name]
    .some((value) => str(value).toLowerCase().includes(term))))
    .sort((a, b) => str(a.contract.name).localeCompare(str(b.contract.name)) || str(a.party.name).localeCompare(str(b.party.name)));
  const count = (id: string) => all.filter((item) => id === 'all' || (id === 'pending' ? isPendingSignature(item) : item.party.signature_status === id)).length;
  const byId = new Map(rows.map((item) => [item.party.id, item]));

  return <>
    <PageHeader title="Signatures" description="Who has signed each agreement and who still needs to. Signatures made in Flown are recorded automatically; record ones made on paper or in another service here."
      actions={<Button kind="primary" icon={<PenLine />} onClick={() => setRecording({})} disabled={!data.contracts.length}>Record signature</Button>} />
    <Tabs label="Signature views" value={view} onChange={setView} tabs={VIEWS.map((item) => ({ ...item, count: count(item.id) }))} />
    <div className="lg-toolbar">
      <SearchBox value={query} onChange={setQuery} placeholder="Search parties, signatories and contracts" />
      <span className="lg-muted lg-count">{rows.length} {rows.length === 1 ? 'signature' : 'signatures'}</span>
    </div>
    <DataTable label="Signatures" rows={rows.map((item) => item.party)} columns={[
      { key: 'party', label: 'Party', render: (party) => <div className="lg-cell-main"><strong>{str(party.name)}</strong>
        <span className="lg-muted">{[str(party.signatory_name), str(party.signatory_title)].filter(Boolean).join(', ') || str(party.email) || optionLabel(OPTIONS.partyRole, party.party_role)}</span></div> },
      { key: 'contract', label: 'Agreement', render: (party) => { const contract = byId.get(party.id)!.contract;
        return <div className="lg-cell-main"><A href={`/legal/contracts/${contract.id}?tab=parties`}>{str(contract.name)}</A><span className="lg-muted">{optionLabel(OPTIONS.contractCategory, contract.contract_type)}</span></div>; } },
      { key: 'status', label: 'Signature', render: (party) => <Badge value={str(party.signature_status)} label={party.signature_status === 'pending' ? 'Awaiting signature' : undefined} /> },
      { key: 'signed', label: 'Signed', render: (party) => party.signed_at ? <div className="lg-cell-main"><span>{formatDate(party.signed_at)}</span><span className="lg-muted">{optionLabel(OPTIONS.signatureMethod, party.signature_method)}</span></div> : <span className="lg-muted">—</span> },
      { key: 'actions', label: 'Actions', className: 'lg-actions-cell', render: (party) => <span className="lg-actions">
        {party.signature_status !== 'signed' && <Button onClick={() => setRecording({ contractId: str(party.contract_id), partyId: str(party.id) })}>Record</Button>}
        <button type="button" className="lg-icon-button" aria-label={`Edit ${str(party.name)}`} title="Edit party" onClick={() => openForm({ kind: 'party', record: party })}><Pencil /></button>
      </span> },
    ]} empty={<Empty title={all.length ? 'No signatures in this view' : 'No signatures tracked yet'} action={!all.length ? <A href="/legal/contracts">Go to contracts</A> : undefined}>
      {all.length ? 'Try another view or search.' : 'Add the parties to a contract and their signature status is tracked here.'}</Empty>} />
    {recording && <RecordSignature initial={recording} onClose={() => setRecording(null)} />}
  </>;
}

/** Records a signature made outside Flown on a new or existing party: the same fields the party form requires for a signed party. */
function RecordSignature({ initial, onClose }: { initial: { contractId?: string; partyId?: string }; onClose: () => void }) {
  const { data, patch, insert } = useLegal();
  const contracts = data.contracts.filter((row) => !['ended', 'expired'].includes(str(row.status)) || row.id === initial.contractId)
    .slice().sort((a, b) => str(a.name).localeCompare(str(b.name)));
  const [contractId, setContractId] = useState(initial.contractId ?? '');
  const parties = data.parties.filter((row) => row.contract_id === contractId && row.signature_status !== 'signed');
  const [partyId, setPartyId] = useState(initial.partyId ?? '');
  const [name, setName] = useState('');
  const [method, setMethod] = useState('wet_ink');
  const [signedOn, setSignedOn] = useState(todayIso());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!contractId) { setError('Choose the agreement.'); return; }
    if (partyId === 'new' ? !name.trim() : !partyId) { setError(partyId === 'new' ? 'Name the party who signed.' : 'Choose who signed.'); return; }
    if (!signedOn) { setError('Record when they signed.'); return; }
    setBusy(true);
    const values = { signature_status: 'signed', signature_method: method, signed_at: signedOn };
    const message = partyId === 'new'
      ? (await insert('legal_contract_parties', { contract_id: contractId, name: name.trim(), party_role: 'counterparty', ...values }, 'Signature recorded.')).error
      : await patch('legal_contract_parties', partyId, values, 'Signature recorded.');
    setBusy(false);
    if (message) setError(message); else onClose();
  };
  return <Modal title="Record a signature" onClose={onClose} onSubmit={submit} busy={busy}
    footer={<><Button kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record signature'}</Button></>}>
    <div className="lg-form-grid">
      <label className="lg-field lg-wide"><span>Agreement *</span><select value={contractId} onChange={(event) => { setContractId(event.target.value); setPartyId(''); setError(''); }}>
        <option value="">Choose an agreement…</option>{contracts.map((row) => <option key={row.id} value={row.id}>{str(row.name)}</option>)}</select></label>
      <label className="lg-field lg-wide"><span>Who signed *</span><select value={partyId} disabled={!contractId} onChange={(event) => { setPartyId(event.target.value); setError(''); }}>
        <option value="">{contractId ? 'Choose a party…' : 'Choose the agreement first'}</option>
        {parties.map((row) => <option key={row.id} value={row.id}>{str(row.name)}{row.signatory_name ? ` (${str(row.signatory_name)})` : ''}</option>)}
        <option value="new">A party not listed yet…</option></select></label>
      {partyId === 'new' && <label className="lg-field lg-wide"><span>Party name *</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={200} /></label>}
      <label className="lg-field"><span>Method *</span><select value={method} onChange={(event) => setMethod(event.target.value)}>
        {OPTIONS.signatureMethod.filter((option) => option.value !== 'in_app').map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="lg-field"><span>Signed on *</span><input type="date" value={signedOn} max={todayIso()} onChange={(event) => setSignedOn(event.target.value)} /></label>
    </div>
    {error && <p className="lg-error" role="alert">{error}</p>}
  </Modal>;
}
