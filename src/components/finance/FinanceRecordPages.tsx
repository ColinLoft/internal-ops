import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, Banknote, FileText, FolderOpen, Gift, History, Paperclip, Plus, Receipt, Upload } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { callStripe, isoDate, openFinanceFile, parseCents, recordError, uploadFinanceFile, usd, validRoutingNumber } from './financeStripe';
import { PaymentsTable } from './FinanceStripePages';
import { FinanceDialog, FinanceLink, LoadError, Panel, Pill, QuietState } from './financeUi';

type Person = { id: string; name: string | null; email: string | null };
function usePeople() {
  const [people, setPeople] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    void supabase.from('profiles').select('id,name,email').limit(1000).then(({ data }) =>
      setPeople(new Map(((data ?? []) as Person[]).map((person) => [person.id, person.name || person.email || 'Team member']))));
  }, []);
  return (id: string | null | undefined) => (id && people.get(id)) || 'Team member';
}

function useRows<T>(load: () => PromiseLike<{ data: unknown; error: unknown }>, fallback: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    void Promise.resolve(load()).then(({ data, error: loadError }) => {
      if (loadError) setError(recordError(loadError, fallback));
      else { setError(''); setRows((data ?? []) as T[]); }
    });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { rows, error, reload };
}

const openFile = (path: string, name?: string) => openFinanceFile(path, name).catch((error: Error) => window.alert(error.message));

// Reimbursements -------------------------------------------------------------------------------
type Reimbursement = {
  id: string; requester_id: string; title: string; amount_cents: number; expense_date: string; category: string; description: string; receipt_path: string;
  status: 'submitted' | 'approved' | 'rejected' | 'paid' | 'cancelled'; reviewed_by: string | null; reviewed_at: string | null; review_note: string;
  paid_by: string | null; paid_at: string | null; payment_method: 'stripe' | 'outside' | null; payout_last4: string | null; created_at: string;
};
const categories = ['stations', 'aircraft', 'tooling', 'spares', 'travel', 'software', 'space', 'events', 'other'];
const reimbursementTone = { submitted: 'info', approved: 'warn', paid: 'good', rejected: 'bad', cancelled: undefined } as const;
const label = (value: string) => value.replace(/^\w/, (letter) => letter.toUpperCase());

export function ReimbursementsPage() {
  const { currentUser } = useWorkspace();
  const { canView, canManage } = useAppAccess('finance');
  const name = usePeople();
  const { rows, error, reload } = useRows<Reimbursement>(() => supabase.from('finance_reimbursements').select('*').order('created_at', { ascending: false }).limit(500), 'Reimbursements couldn’t be loaded.');
  const [picked, setView] = useState<'mine' | 'review' | 'pay' | 'done'>();
  const view = picked ?? (canView ? 'review' : 'mine');
  const [submitting, setSubmitting] = useState(() => new URLSearchParams(window.location.search).get('new') === '1');
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('new')) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);
  const [acting, setActing] = useState<{ kind: 'approve' | 'reject' | 'pay' | 'outside'; row: Reimbursement }>();
  const [message, setMessage] = useState('');
  const isStaff = currentUser.systemRole !== 'guest';
  const lists = {
    mine: (rows ?? []).filter((row) => row.requester_id === currentUser.id),
    review: (rows ?? []).filter((row) => row.status === 'submitted'),
    pay: (rows ?? []).filter((row) => row.status === 'approved'),
    done: (rows ?? []).filter((row) => ['paid', 'rejected', 'cancelled'].includes(row.status)),
  };
  const tabs: [typeof view, string][] = canView
    ? [['review', 'Needs review'], ['pay', 'Ready to pay'], ['done', 'Closed'], ['mine', 'My requests']] : [['mine', 'My requests']];
  const shown = lists[view];
  async function cancel(row: Reimbursement) {
    const { error: cancelError } = await supabase.rpc('finance_cancel_reimbursement', { p_id: row.id });
    setMessage(cancelError ? recordError(cancelError, 'The request couldn’t be cancelled.') : 'Request cancelled.');
    reload();
  }
  return <>
    {message && <p className="finance-notice" role="status">{message}</p>}
    <Panel title="Reimbursements" className="finance-ledger" action={isStaff && <button type="button" className="finance-button finance-primary" onClick={() => setSubmitting(true)}><Plus aria-hidden="true" /> Request reimbursement</button>}>
      <p className="finance-panel-note">Paid for something for Flown? Submit it with the receipt. A Finance manager reviews it and pays you, and it’s added to Budget as a paid expense.</p>
      <div className="finance-tabs" role="tablist" aria-label="Reimbursement lists">{tabs.map(([key, text]) =>
        <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)}>{text}<span>{lists[key].length}</span></button>)}</div>
      {error ? <LoadError message={error} onRetry={reload} /> : rows === null ? <p className="finance-panel-note" role="status">Loading…</p> : shown.length ? <ul className="finance-request-list">{shown.map((row) => {
        const own = row.requester_id === currentUser.id;
        return <li key={row.id}>
          <div className="finance-request-main">
            <strong>{row.title}</strong>
            <small>{view === 'mine' ? '' : `${name(row.requester_id)} · `}{label(row.category)} · spent {isoDate(row.expense_date)}</small>
            {row.description && <p>{row.description}</p>}
            {row.review_note && <p className="finance-muted">{row.status === 'rejected' ? 'Reason: ' : 'Note: '}{row.review_note}</p>}
            {row.status === 'paid' && <p className="finance-muted">Paid {isoDate(row.paid_at)} by {name(row.paid_by)}{row.payment_method === 'stripe' ? ` via Stripe to •••• ${row.payout_last4}` : ' outside Stripe'}</p>}
          </div>
          <div className="finance-request-side">
            <strong>{usd(row.amount_cents)}</strong>
            <Pill value={row.status} tone={reimbursementTone[row.status]} />
            <div className="finance-row-actions">
              <button type="button" className="finance-inline" onClick={() => void openFile(row.receipt_path)}><Paperclip aria-hidden="true" /> Receipt</button>
              {own && row.status === 'submitted' && <button type="button" className="finance-inline" onClick={() => void cancel(row)}>Cancel</button>}
              {canManage && !own && row.status === 'submitted' && <>
                <button type="button" className="finance-button finance-primary" onClick={() => setActing({ kind: 'approve', row })}>Approve</button>
                <button type="button" className="finance-button" onClick={() => setActing({ kind: 'reject', row })}>Reject</button></>}
              {canManage && !own && row.status === 'approved' && <>
                <button type="button" className="finance-button finance-primary" onClick={() => setActing({ kind: 'pay', row })}><Banknote aria-hidden="true" /> Pay with Stripe</button>
                <button type="button" className="finance-button" onClick={() => setActing({ kind: 'outside', row })}>Paid another way</button></>}
            </div>
            {canManage && own && ['submitted', 'approved'].includes(row.status) && <small className="finance-muted">Another Finance manager must review and pay your own request.</small>}
          </div>
        </li>;
      })}</ul> : <QuietState icon={Receipt} title={view === 'review' ? 'Nothing waiting for review' : view === 'pay' ? 'Nothing waiting to be paid' : view === 'mine' ? 'You haven’t requested any reimbursements' : 'No closed requests yet'} />}
    </Panel>
    {submitting && <ReimbursementDialog userId={currentUser.id} onClose={() => setSubmitting(false)} onDone={() => { setSubmitting(false); setView('mine'); setMessage('Request submitted. Finance will review it.'); reload(); }} />}
    {acting && <ReimbursementAction kind={acting.kind} row={acting.row} requester={name(acting.row.requester_id)} onClose={() => setActing(undefined)}
      onDone={(text) => { setActing(undefined); setMessage(text); reload(); }} />}
  </>;
}

function ReimbursementDialog({ userId, onClose, onDone }: { userId: string; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseCents(String(form.get('amount') ?? ''));
    const file = form.get('receipt');
    if (!amount) { setError('Enter the amount you paid, like 42.50.'); return; }
    if (!(file instanceof File) || !file.size) { setError('Attach the receipt.'); return; }
    setSaving(true);
    try {
      const receipt_path = await uploadFinanceFile(userId, 'receipts', file);
      const { error: saveError } = await supabase.from('finance_reimbursements').insert({
        title: String(form.get('title') ?? '').trim(), amount_cents: amount, expense_date: String(form.get('expense_date')),
        category: String(form.get('category')), description: String(form.get('description') ?? '').trim(), receipt_path,
      });
      if (saveError) throw new Error(recordError(saveError, 'The request couldn’t be submitted.'));
      onDone();
    } catch (submitError) { setError((submitError as Error).message); } finally { setSaving(false); }
  }
  return <FinanceDialog title="Request reimbursement" onClose={onClose}>
    <form onSubmit={submit}>
      <label>What you bought<input name="title" required maxLength={160} placeholder="Replacement LiPo packs" /></label>
      <label>Amount paid (USD)<input name="amount" required inputMode="decimal" placeholder="0.00" /></label>
      <label>Date of purchase<input name="expense_date" type="date" required max={new Date().toISOString().slice(0, 10)} /></label>
      <label>Budget category<select name="category" defaultValue="other">{categories.map((category) => <option key={category} value={category}>{label(category)}</option>)}</select></label>
      <label>Notes (optional)<textarea name="description" rows={3} maxLength={2000} /></label>
      <label>Receipt<input name="receipt" type="file" required accept="application/pdf,image/*" aria-describedby="receipt-help" /></label>
      <small id="receipt-help" className="finance-muted">PDF or photo, up to 25 MB.</small>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="finance-button" onClick={onClose}>Cancel</button><button className="finance-button finance-primary" disabled={saving}>{saving ? 'Submitting…' : 'Submit request'}</button></footer>
    </form>
  </FinanceDialog>;
}

function ReimbursementAction({ kind, row, requester, onClose, onDone }: { kind: 'approve' | 'reject' | 'pay' | 'outside'; row: Reimbursement; requester: string; onClose: () => void; onDone: (message: string) => void }) {
  const [note, setNote] = useState('');
  const [bank, setBank] = useState({ holder: requester, routing: '', account: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (kind === 'pay') {
      if (!validRoutingNumber(bank.routing)) { setError('Enter a valid 9-digit routing number.'); return; }
      if (!/^\d{4,17}$/.test(bank.account)) { setError('Enter the account number (4 to 17 digits).'); return; }
      if (bank.account !== bank.confirm) { setError('The account numbers don’t match.'); return; }
    }
    setBusy(true);
    try {
      if (kind === 'pay') {
        const result = await callStripe('reimbursement_pay', { id: row.id, holderName: bank.holder, routingNumber: bank.routing, accountNumber: bank.account });
        onDone(result.recorded ? `Stripe is sending ${usd(row.amount_cents)} to ${requester}.`
          : `Stripe accepted the payment (${result.id}), but Flown couldn’t mark it paid. Use “Paid another way” only after checking Stripe.`);
        return;
      }
      const { error: rpcError } = kind === 'outside'
        ? await supabase.rpc('finance_mark_reimbursement_paid', { p_id: row.id, p_note: note })
        : await supabase.rpc('finance_review_reimbursement', { p_id: row.id, p_approve: kind === 'approve', p_note: note });
      if (rpcError) throw new Error(recordError(rpcError, 'The request couldn’t be updated.'));
      onDone(kind === 'approve' ? 'Request approved. It’s ready to pay.' : kind === 'reject' ? 'Request rejected.' : 'Marked paid and added to Budget.');
    } catch (actionError) { setError((actionError as Error).message); } finally { setBusy(false); }
  }
  const titles = { approve: 'Approve reimbursement', reject: 'Reject reimbursement', pay: 'Pay with Stripe', outside: 'Record a payment made another way' };
  return <FinanceDialog title={titles[kind]} onClose={onClose}>
    <p className="finance-panel-note"><strong>{usd(row.amount_cents)}</strong> to {requester} for {row.title}.</p>
    <form onSubmit={run}>
      {kind === 'pay' ? <>
        <p className="finance-panel-note">Stripe sends an ACH payment from Flown’s Treasury account. The bank details go straight to Stripe; Flown keeps only the last four digits.</p>
        <label>Account holder<input required maxLength={120} value={bank.holder} onChange={(event) => setBank({ ...bank, holder: event.target.value })} /></label>
        <label>Routing number<input required inputMode="numeric" maxLength={9} autoComplete="off" value={bank.routing} onChange={(event) => setBank({ ...bank, routing: event.target.value.replace(/\D/g, '') })} /></label>
        <label>Account number<input required inputMode="numeric" maxLength={17} autoComplete="off" value={bank.account} onChange={(event) => setBank({ ...bank, account: event.target.value.replace(/\D/g, '') })} /></label>
        <label>Confirm account number<input required inputMode="numeric" maxLength={17} autoComplete="off" value={bank.confirm} onChange={(event) => setBank({ ...bank, confirm: event.target.value.replace(/\D/g, '') })} /></label>
      </> : <label>{kind === 'reject' ? 'Reason (shared with the requester)' : 'Note (optional)'}
        <textarea rows={3} maxLength={1000} required={kind === 'reject'} value={note} onChange={(event) => setNote(event.target.value)}
          placeholder={kind === 'outside' ? 'Paid by check #1042' : undefined} /></label>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="finance-button" onClick={onClose}>Cancel</button>
        <button className="finance-button finance-primary" disabled={busy}>{busy ? 'Working…' : kind === 'pay' ? `Send ${usd(row.amount_cents)}` : kind === 'approve' ? 'Approve' : kind === 'reject' ? 'Reject' : 'Mark paid'}</button></footer>
    </form>
  </FinanceDialog>;
}

// Check deposits -------------------------------------------------------------------------------
type CheckRow = {
  id: string; payer: string; amount_cents: number; check_number: string; check_date: string | null; received_on: string; purpose: string; memo: string;
  front_path: string | null; back_path: string | null; status: 'received' | 'deposited' | 'cleared' | 'returned'; deposited_on: string | null; cleared_on: string | null; created_by: string;
};
const checkNext: Record<CheckRow['status'], CheckRow['status'][]> = { received: ['deposited'], deposited: ['cleared', 'returned'], cleared: [], returned: [] };
const checkTone = { received: 'info', deposited: 'warn', cleared: 'good', returned: 'bad' } as const;

export function ChecksPage({ purpose }: { purpose?: string } = {}) {
  const { currentUser } = useWorkspace();
  const { canEdit } = useAppAccess('finance');
  const { rows, error, reload } = useRows<CheckRow>(() => supabase.from('finance_checks').select('*').order('received_on', { ascending: false }).limit(500), 'Checks couldn’t be loaded.');
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState('');
  const shown = useMemo(() => (rows ?? []).filter((row) => !purpose || row.purpose === purpose), [rows, purpose]);
  const outstanding = shown.filter((row) => row.status !== 'cleared' && row.status !== 'returned').reduce((sum, row) => sum + row.amount_cents, 0);
  async function advance(row: CheckRow, status: CheckRow['status']) {
    const { error: saveError } = await supabase.from('finance_checks').update({ status }).eq('id', row.id);
    setMessage(saveError ? recordError(saveError, 'The check couldn’t be updated.') : `Check from ${row.payer} marked ${status}.`);
    reload();
  }
  return <>
    {message && <p className="finance-notice" role="status">{message}</p>}
    {!purpose && <Panel title="How to deposit a check">
      <ol className="finance-steps">
        <li>Endorse the back: sign it and write “For credit to the account of Stripe Payments Company, for mobile deposit only.”</li>
        <li>Log it here with photos of the front and back so everyone can see it arrived.</li>
        <li>Deposit it with the Stripe Dashboard app, then mark it deposited. Mark it cleared when the money shows in Transactions, usually within 5 business days.</li>
      </ol>
      <a className="finance-inline" href="https://dashboard.stripe.com/treasury" target="_blank" rel="noreferrer">Open Stripe Treasury <ArrowUpRight aria-hidden="true" /></a>
    </Panel>}
    <Panel title={purpose === 'donation' ? 'Donations by check' : 'Checks'} className="finance-ledger" action={canEdit && <button type="button" className="finance-button finance-primary" onClick={() => setAdding(true)}><Plus aria-hidden="true" /> Log a check</button>}>
      {error ? <LoadError message={error} onRetry={reload} /> : rows === null ? <p className="finance-panel-note" role="status">Loading…</p> : shown.length ? <>
        <p className="finance-panel-note">{usd(outstanding)} not yet cleared.</p>
        <ul className="finance-request-list">{shown.map((row) => <li key={row.id}>
          <div className="finance-request-main">
            <strong>{row.payer}</strong>
            <small>{label(row.purpose)}{row.check_number ? ` · #${row.check_number}` : ''} · received {isoDate(row.received_on)}
              {row.deposited_on ? ` · deposited ${isoDate(row.deposited_on)}` : ''}{row.cleared_on ? ` · cleared ${isoDate(row.cleared_on)}` : ''}</small>
            {row.memo && <p>{row.memo}</p>}
          </div>
          <div className="finance-request-side">
            <strong>{usd(row.amount_cents)}</strong>
            <Pill value={row.status} tone={checkTone[row.status]} />
            <div className="finance-row-actions">
              {row.front_path && <button type="button" className="finance-inline" onClick={() => void openFile(row.front_path!)}>Front</button>}
              {row.back_path && <button type="button" className="finance-inline" onClick={() => void openFile(row.back_path!)}>Back</button>}
              {canEdit && checkNext[row.status].map((status) => <button key={status} type="button" className="finance-button" onClick={() => void advance(row, status)}>Mark {status}</button>)}
            </div>
          </div>
        </li>)}</ul>
      </> : <QuietState icon={Banknote} title="No checks logged yet" />}
    </Panel>
    {adding && <CheckDialog userId={currentUser.id} purpose={purpose} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setMessage('Check logged.'); reload(); }} />}
  </>;
}

function CheckDialog({ userId, purpose, onClose, onDone }: { userId: string; purpose?: string; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseCents(String(form.get('amount') ?? ''));
    if (!amount) { setError('Enter the check amount, like 500.00.'); return; }
    setSaving(true);
    try {
      const image = async (key: string) => { const file = form.get(key); return file instanceof File && file.size ? uploadFinanceFile(userId, 'checks', file) : null; };
      const [front_path, back_path] = await Promise.all([image('front'), image('back')]);
      const { error: saveError } = await supabase.from('finance_checks').insert({
        payer: String(form.get('payer') ?? '').trim(), amount_cents: amount, check_number: String(form.get('check_number') ?? '').trim(),
        check_date: String(form.get('check_date') || '') || null, received_on: String(form.get('received_on')), purpose: String(form.get('purpose')),
        memo: String(form.get('memo') ?? '').trim(), front_path, back_path,
      });
      if (saveError) throw new Error(recordError(saveError, 'The check couldn’t be saved.'));
      onDone();
    } catch (saveError) { setError((saveError as Error).message); } finally { setSaving(false); }
  }
  return <FinanceDialog title="Log a check" onClose={onClose}>
    <form onSubmit={submit}>
      <label>From<input name="payer" required maxLength={200} /></label>
      <label>Amount (USD)<input name="amount" required inputMode="decimal" placeholder="0.00" /></label>
      <label>Check number (optional)<input name="check_number" maxLength={40} /></label>
      <label>Date on the check (optional)<input name="check_date" type="date" /></label>
      <label>Received on<input name="received_on" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
      <label>For<select name="purpose" defaultValue={purpose ?? 'donation'}>{['donation', 'invoice', 'grant', 'refund', 'other'].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label>Memo (optional)<input name="memo" maxLength={500} /></label>
      <label>Photo of the front<input name="front" type="file" accept="image/*,application/pdf" capture="environment" /></label>
      <label>Photo of the back<input name="back" type="file" accept="image/*,application/pdf" capture="environment" /></label>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="finance-button" onClick={onClose}>Cancel</button><button className="finance-button finance-primary" disabled={saving}>{saving ? 'Saving…' : 'Log check'}</button></footer>
    </form>
  </FinanceDialog>;
}

// Documents ------------------------------------------------------------------------------------
type Version = { id: string; storage_path: string; file_name: string; size_bytes: number; note: string; uploaded_by: string; created_at: string };
type Doc = { id: string; title: string; category: string; description: string; updated_at: string; archived_at: string | null; finance_document_versions: Version[] };
const docCategories: [string, string][] = [['tax', 'Tax and IRS'], ['banking', 'Banking'], ['stripe', 'Stripe'], ['legal', 'Legal'], ['policy', 'Policies'], ['grant', 'Grants'], ['other', 'Other']];
const size = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function DocumentsPage() {
  const { currentUser } = useWorkspace();
  const { canEdit } = useAppAccess('finance');
  const name = usePeople();
  const { rows, error, reload } = useRows<Doc>(() => supabase.from('finance_documents')
    .select('id,title,category,description,updated_at,archived_at,finance_document_versions(id,storage_path,file_name,size_bytes,note,uploaded_by,created_at)')
    .is('archived_at', null).order('updated_at', { ascending: false }), 'Documents couldn’t be loaded.');
  const [uploading, setUploading] = useState<Doc | 'new'>();
  const [history, setHistory] = useState<Doc>();
  const [message, setMessage] = useState('');
  const latest = (doc: Doc) => [...(doc.finance_document_versions ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return <>
    {message && <p className="finance-notice" role="status">{message}</p>}
    <Panel title="Documents" className="finance-ledger" action={canEdit && <button type="button" className="finance-button finance-primary" onClick={() => setUploading('new')}><Upload aria-hidden="true" /> Upload document</button>}>
      <p className="finance-panel-note">The current version of each finance document, with every earlier version kept. Everyone with Finance access can view and download them.</p>
      {error ? <LoadError message={error} onRetry={reload} /> : rows === null ? <p className="finance-panel-note" role="status">Loading…</p> : rows.length
        ? docCategories.filter(([key]) => rows.some((doc) => doc.category === key)).map(([key, title]) => <section key={key} className="finance-doc-group">
          <h3>{title}</h3>
          <ul className="finance-request-list">{rows.filter((doc) => doc.category === key).map((doc) => {
            const [current, ...older] = latest(doc);
            return <li key={doc.id}>
              <div className="finance-request-main"><strong><FileText aria-hidden="true" /> {doc.title}</strong>
                <small>{current ? `${current.file_name} · ${size(current.size_bytes)} · updated ${isoDate(current.created_at)} by ${name(current.uploaded_by)}` : 'No file yet'}</small>
                {doc.description && <p>{doc.description}</p>}
                {current?.note && <p className="finance-muted">What changed: {current.note}</p>}</div>
              <div className="finance-request-side"><div className="finance-row-actions">
                {current && <button type="button" className="finance-inline" onClick={() => void openFile(current.storage_path)}>View</button>}
                {current && <button type="button" className="finance-inline" onClick={() => void openFile(current.storage_path, current.file_name)}>Download</button>}
                {older.length > 0 && <button type="button" className="finance-inline" onClick={() => setHistory(doc)}><History aria-hidden="true" /> {older.length} earlier</button>}
                {canEdit && <button type="button" className="finance-button" onClick={() => setUploading(doc)}>New version</button>}
              </div></div>
            </li>;
          })}</ul>
        </section>) : <QuietState icon={FolderOpen} title="No documents yet">Start with the EIN letter, W-9 and IRS determination letter.</QuietState>}
    </Panel>
    {uploading && <DocumentDialog userId={currentUser.id} doc={uploading === 'new' ? undefined : uploading} onClose={() => setUploading(undefined)}
      onDone={(text) => { setUploading(undefined); setMessage(text); reload(); }} />}
    {history && <FinanceDialog title={`${history.title}: versions`} onClose={() => setHistory(undefined)}>
      <ul className="finance-request-list">{latest(history).map((version, index) => <li key={version.id}>
        <div className="finance-request-main"><strong>{version.file_name}{index === 0 ? ' (current)' : ''}</strong>
          <small>{isoDate(version.created_at)} · {name(version.uploaded_by)} · {size(version.size_bytes)}</small>{version.note && <p>{version.note}</p>}</div>
        <div className="finance-request-side"><button type="button" className="finance-inline" onClick={() => void openFile(version.storage_path, version.file_name)}>Download</button></div>
      </li>)}</ul>
    </FinanceDialog>}
  </>;
}

function DocumentDialog({ userId, doc, onClose, onDone }: { userId: string; doc?: Doc; onClose: () => void; onDone: (message: string) => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) { setError('Choose a file.'); return; }
    setSaving(true);
    try {
      let documentId = doc?.id;
      if (!documentId) {
        const { data, error: createError } = await supabase.from('finance_documents').insert({
          title: String(form.get('title') ?? '').trim(), category: String(form.get('category')), description: String(form.get('description') ?? '').trim(),
        }).select('id').single();
        if (createError || !data) throw new Error(recordError(createError, 'The document couldn’t be created.'));
        documentId = data.id as string;
      }
      const storage_path = await uploadFinanceFile(userId, 'documents', file);
      const { error: versionError } = await supabase.from('finance_document_versions').insert({
        document_id: documentId, storage_path, file_name: file.name.slice(0, 240), size_bytes: file.size, mime_type: file.type, note: String(form.get('note') ?? '').trim(),
      });
      if (versionError) throw new Error(recordError(versionError, 'The file uploaded but couldn’t be added. Try again.'));
      onDone(doc ? `New version of ${doc.title} saved.` : 'Document uploaded.');
    } catch (saveError) { setError((saveError as Error).message); } finally { setSaving(false); }
  }
  return <FinanceDialog title={doc ? `New version: ${doc.title}` : 'Upload document'} onClose={onClose}>
    <form onSubmit={submit}>
      {!doc && <>
        <label>Name<input name="title" required maxLength={160} placeholder="IRS EIN confirmation letter" /></label>
        <label>Category<select name="category" defaultValue="tax">{docCategories.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        <label>Description (optional)<input name="description" maxLength={1000} /></label>
      </>}
      <label>File<input name="file" type="file" required aria-describedby="doc-help" /></label>
      <small id="doc-help" className="finance-muted">PDF, image, CSV, Word or Excel, up to 25 MB.</small>
      <label>{doc ? 'What changed' : 'Note (optional)'}<input name="note" maxLength={500} required={!!doc} /></label>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="finance-button" onClick={onClose}>Cancel</button><button className="finance-button finance-primary" disabled={saving}>{saving ? 'Uploading…' : 'Upload'}</button></footer>
    </form>
  </FinanceDialog>;
}

// Donations ------------------------------------------------------------------------------------
export function DonationsPage() {
  return <>
    <PaymentsTable purpose="donation" />
    <ChecksPage purpose="donation" />
    <Panel title="Donor recognition">
      <p className="finance-panel-note">Track in-kind gifts, thank-you notes and recognition promises in the donation records.</p>
      <FinanceLink href="/engineering/flown/donations" className="finance-inline"><Gift aria-hidden="true" /> Open donation records <ArrowUpRight aria-hidden="true" /></FinanceLink>
    </Panel>
  </>;
}
