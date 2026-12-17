import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, CreditCard, FileText, Landmark, List, Pencil, Plus, Receipt, Send, Snowflake, Sun } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { callStripe, parseCents, recordError, stripeDate, usd, useStripe, type FinancialAccount, type IssuingCard, type StripeInvoice, type StripePayment, type StripeStatus } from './financeStripe';
import { CopyValue, FinanceDialog, FinanceLink, LoadError, Panel, Pill, QuietState } from './financeUi';

const STRIPE_DASHBOARD = 'https://dashboard.stripe.com';

/** Shown wherever Stripe data is needed but the key isn't set. */
export function StripeSetup() {
  return <Panel title="Connect Stripe" action={<span className="finance-connection">Not connected</span>}>
    <p className="finance-panel-note">Flown reads balances, cards, invoices and payments from Stripe once an administrator adds a Stripe key.</p>
    <ol className="finance-steps">
      <li>In Stripe, open <strong>Developers → API keys</strong> and create a restricted key. Give it write access to Invoices, Customers, Issuing cards and Treasury outbound payments, and read access to Balance, Charges, Issuing transactions and Treasury.</li>
      <li>In Supabase, open <strong>Edge Functions → Secrets</strong> and add <code>STRIPE_SECRET_KEY</code> with that key.</li>
      <li>Reload this page.</li>
    </ol>
    <a className="finance-inline" href={`${STRIPE_DASHBOARD}/apikeys`} target="_blank" rel="noreferrer">Open Stripe API keys <ArrowUpRight aria-hidden="true" /></a>
  </Panel>;
}

/** Runs a Stripe read and shows setup, loading and error states around its result. */
function StripeGate<T>({ result, reload, children }: { result: ReturnType<typeof useStripe>['result']; reload: () => void; children: (data: T) => JSX.Element }) {
  if (result.state === 'loading') return <p className="finance-panel-note" role="status">Loading from Stripe…</p>;
  if (result.state === 'error') return /isn’t connected yet/.test(result.message) ? <StripeSetup /> : <LoadError message={result.message} onRetry={reload} />;
  return children(result.data as T);
}

type Profile = { legal_name: string; ein: string; address: string; phone: string; email: string; notes: string; updated_at: string };
const profileFields: [keyof Profile, string][] = [['legal_name', 'Legal name'], ['ein', 'EIN'], ['address', 'Mailing address'], ['phone', 'Phone'], ['email', 'Finance email']];

function OrganizationPanel({ canManage }: { canManage: boolean }) {
  const [profile, setProfile] = useState<Profile | null>();
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const load = () => supabase.from('finance_profile').select('legal_name,ein,address,phone,email,notes,updated_at').maybeSingle().then(({ data, error: loadError }) => {
    if (loadError) setError(recordError(loadError, 'Organization details couldn’t be loaded.'));
    else setProfile(data as Profile | null);
  });
  useEffect(() => { void load(); }, []);
  return <Panel title="Organization" action={canManage && profile && <button type="button" className="finance-button" onClick={() => setEditing(true)}><Pencil aria-hidden="true" /> Edit</button>}>
    {error ? <p className="finance-panel-note" role="alert">{error}</p> : profile === undefined ? <p className="finance-panel-note" role="status">Loading…</p> : !profile
      ? <p className="finance-panel-note">Organization details aren’t set up yet.</p>
      : <dl className="finance-facts">{profileFields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>
        {profile[key] ? <>{profile[key]}{key === 'ein' && <CopyValue label="EIN" value={profile.ein} />}</> : <span className="finance-muted">Not added</span>}
      </dd></div>)}</dl>}
    {editing && profile && <ProfileDialog profile={profile} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void load(); }} />}
  </Panel>;
}

function ProfileDialog({ profile, onClose, onSaved }: { profile: Profile; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState(profile);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    const ein = values.ein.trim();
    if (ein && !/^\d{2}-\d{7}$/.test(ein)) { setError('Enter the EIN as 12-3456789.'); return; }
    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { error: saveError } = await supabase.from('finance_profile').update({
      legal_name: values.legal_name.trim(), ein, address: values.address.trim(), phone: values.phone.trim(), email: values.email.trim(), notes: values.notes.trim(), updated_by: user?.id,
    }).eq('id', true);
    setSaving(false);
    if (saveError) setError(recordError(saveError, 'The details couldn’t be saved.'));
    else onSaved();
  }
  return <FinanceDialog title="Edit organization details" onClose={onClose}>
    <form onSubmit={save}>
      {profileFields.map(([key, label]) => <label key={key}>{label}
        {key === 'address' ? <textarea rows={3} maxLength={400} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
          : <input value={values[key]} maxLength={key === 'ein' ? 10 : 200} inputMode={key === 'ein' ? 'numeric' : undefined} placeholder={key === 'ein' ? '12-3456789' : undefined}
            type={key === 'email' ? 'email' : 'text'} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />}
      </label>)}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="finance-button" onClick={onClose}>Cancel</button><button className="finance-button finance-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></footer>
    </form>
  </FinanceDialog>;
}

function BankAccount({ account }: { account: FinancialAccount }) {
  const aba = account.aba;
  return <section className="finance-bank" aria-label={account.nickname ?? 'Stripe financial account'}>
    <div className="finance-bank-balance">
      <span>Available</span><strong>{usd(account.cash)}</strong>
      <small>{usd(account.inboundPending)} incoming · {usd(account.outboundPending)} outgoing</small>
    </div>
    {aba ? <dl className="finance-facts">
      <div><dt>Bank</dt><dd>{aba.bankName ?? '—'}</dd></div>
      <div><dt>Account holder</dt><dd>{aba.holder ?? '—'}</dd></div>
      <div><dt>Routing number</dt><dd className="finance-mono-num">{aba.routingNumber ?? '—'}{aba.routingNumber && <CopyValue label="routing number" value={aba.routingNumber} />}</dd></div>
      <div><dt>Account number</dt><dd className="finance-mono-num">{aba.accountNumber ?? (aba.last4 ? `•••• ${aba.last4}` : '—')}{aba.accountNumber && <CopyValue label="account number" value={aba.accountNumber} />}</dd></div>
      <div><dt>Accepts</dt><dd>{account.networks.map((network) => network === 'ach' ? 'ACH' : network === 'us_domestic_wire' ? 'Domestic wire' : network).join(', ') || '—'}</dd></div>
    </dl> : <p className="finance-panel-note">Stripe hasn’t issued account and routing numbers for this account yet.</p>}
  </section>;
}

export function AccountPage() {
  const { canManage } = useAppAccess('finance');
  const { result, reload } = useStripe('status');
  return <div className="finance-two-col">
    <div className="finance-dashboard-column">
      <StripeGate<StripeStatus> result={result} reload={reload}>{(status) => !status.configured ? <StripeSetup /> : <>
        <Panel title="Bank account" action={<a className="finance-inline" href={`${STRIPE_DASHBOARD}/treasury`} target="_blank" rel="noreferrer">Open in Stripe <ArrowUpRight aria-hidden="true" /></a>}>
          {status.financialAccounts.length ? status.financialAccounts.map((account) => <BankAccount key={account.id} account={account} />)
            : <QuietState icon={Landmark} title="No Treasury account found">{status.treasuryError ?? 'Open a financial account in Stripe Treasury to see its routing and account numbers here.'}</QuietState>}
          <p className="finance-panel-note">Checked {new Date(status.checkedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.</p>
        </Panel>
        <Panel title="Stripe account">
          <dl className="finance-facts">
            <div><dt>Account</dt><dd>{status.account.name ?? '—'}<small className="finance-muted"> {status.account.id}</small></dd></div>
            <div><dt>Email</dt><dd>{status.account.email ?? '—'}</dd></div>
            <div><dt>Card payments</dt><dd><Pill value={status.account.chargesEnabled ? 'Enabled' : 'Not enabled'} tone={status.account.chargesEnabled ? 'good' : 'warn'} /></dd></div>
            <div><dt>Payouts</dt><dd><Pill value={status.account.payoutsEnabled ? 'Enabled' : 'Not enabled'} tone={status.account.payoutsEnabled ? 'good' : 'warn'} /></dd></div>
            <div><dt>Payments balance</dt><dd>{usd(status.payments.available)} available · {usd(status.payments.pending)} pending</dd></div>
          </dl>
        </Panel>
      </>}</StripeGate>
    </div>
    <div className="finance-dashboard-column">
      <OrganizationPanel canManage={canManage} />
      <Panel title="Key documents">
        <p className="finance-panel-note">Keep the EIN letter, W-9, IRS determination letter and bank letters in Documents so everyone uses the current version.</p>
        <FinanceLink href="/finance/documents" className="finance-inline">Open documents <ArrowUpRight aria-hidden="true" /></FinanceLink>
      </Panel>
    </div>
  </div>;
}

const flowLabels: Record<string, string> = {
  received_credit: 'Money received', received_debit: 'Debit received', outbound_payment: 'Payment sent', outbound_transfer: 'Transfer out',
  inbound_transfer: 'Transfer in', issuing_authorization: 'Card purchase', credit_reversal: 'Credit reversed', debit_reversal: 'Debit reversed', other: 'Other',
};

export function BankTransactions() {
  const { result, reload } = useStripe('transactions');
  return <Panel title="Bank transactions" className="finance-ledger" action={<a className="finance-inline" href={`${STRIPE_DASHBOARD}/treasury`} target="_blank" rel="noreferrer">Open in Stripe <ArrowUpRight aria-hidden="true" /></a>}>
    <StripeGate<{ transactions: { id: string; amount: number; description: string; flowType: string | null; status: string; created: number }[] }> result={result} reload={reload}>{({ transactions }) =>
      transactions.length ? <table className="finance-activity-table finance-stripe-table">
        <thead><tr><th scope="col">Description</th><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Amount</th></tr></thead>
        <tbody>{transactions.map((row) => <tr key={row.id}>
          <th scope="row">{row.description || flowLabels[row.flowType ?? 'other'] || 'Transaction'}<small>{stripeDate(row.created)}</small></th>
          <td>{stripeDate(row.created)}</td><td>{flowLabels[row.flowType ?? 'other'] ?? row.flowType}</td>
          <td><Pill value={row.status} tone={row.status === 'posted' ? 'good' : row.status === 'open' ? 'warn' : undefined} /></td>
          <td data-direction={row.amount > 0 ? 'in' : row.amount < 0 ? 'out' : undefined}>{row.amount > 0 ? '+' : row.amount < 0 ? '−' : ''}{usd(Math.abs(row.amount))}</td>
        </tr>)}</tbody>
      </table> : <QuietState icon={List} title="No bank transactions yet" />}</StripeGate>
  </Panel>;
}

const limitPeriod: Record<string, string> = { per_authorization: 'per purchase', daily: 'a day', weekly: 'a week', monthly: 'a month', yearly: 'a year', all_time: 'in total' };

export function CardsPage() {
  const { canManage } = useAppAccess('finance');
  const { result, reload } = useStripe('cards');
  const [confirm, setConfirm] = useState<IssuingCard>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function toggle(card: IssuingCard) {
    setBusy(true);
    try {
      await callStripe('card_status', { card: card.id, status: card.status === 'active' ? 'inactive' : 'active' });
      setMessage(card.status === 'active' ? `Card •••• ${card.last4} is frozen.` : `Card •••• ${card.last4} is active again.`);
      setConfirm(undefined);
      reload();
    } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  }
  return <>
    {message && <p className="finance-notice" role="status">{message}</p>}
    <StripeGate<{ cards: IssuingCard[]; transactions: { id: string; card: string; amount: number; merchant: string; category: string; created: number }[] }> result={result} reload={reload}>{({ cards, transactions }) => <>
      <Panel title="Cards" action={<a className="finance-inline" href={`${STRIPE_DASHBOARD}/issuing/cards`} target="_blank" rel="noreferrer">Issue a card in Stripe <ArrowUpRight aria-hidden="true" /></a>}>
        {cards.length ? <ul className="finance-card-list">{cards.map((card) => <li key={card.id}>
          <CreditCard aria-hidden="true" />
          <span><strong>{card.cardholder ?? 'Unassigned'} · •••• {card.last4}</strong>
            <small>{card.type === 'virtual' ? 'Virtual' : 'Physical'} {card.brand} · expires {String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}
              {card.limits[0] ? ` · ${usd(card.limits[0].amount)} ${limitPeriod[card.limits[0].interval] ?? card.limits[0].interval.replace(/_/g, ' ')}` : ''}</small></span>
          <Pill value={card.status === 'inactive' ? 'Frozen' : card.status} tone={card.status === 'active' ? 'good' : card.status === 'inactive' ? 'warn' : 'bad'} />
          {canManage && card.status !== 'canceled' && <button type="button" className="finance-button" onClick={() => setConfirm(card)}>
            {card.status === 'active' ? <><Snowflake aria-hidden="true" /> Freeze</> : <><Sun aria-hidden="true" /> Unfreeze</>}</button>}
        </li>)}</ul> : <QuietState icon={CreditCard} title="No cards issued yet">Issue cards from Stripe Issuing. They appear here automatically.</QuietState>}
      </Panel>
      <Panel title="Recent card purchases" className="finance-ledger">
        {transactions.length ? <table className="finance-activity-table finance-stripe-table">
          <thead><tr><th scope="col">Merchant</th><th scope="col">Date</th><th scope="col">Card</th><th scope="col">Category</th><th scope="col">Amount</th></tr></thead>
          <tbody>{transactions.map((row) => <tr key={row.id}>
            <th scope="row">{row.merchant || 'Card purchase'}<small>{stripeDate(row.created)}</small></th>
            <td>{stripeDate(row.created)}</td><td>•••• {cards.find((card) => card.id === row.card)?.last4 ?? '—'}</td><td>{row.category.replace(/_/g, ' ')}</td>
            <td data-direction={row.amount < 0 ? 'out' : row.amount > 0 ? 'in' : undefined}>{row.amount < 0 ? '−' : row.amount > 0 ? '+' : ''}{usd(Math.abs(row.amount))}</td>
          </tr>)}</tbody>
        </table> : <QuietState icon={Receipt} title="No card purchases yet" />}
      </Panel>
    </>}</StripeGate>
    {confirm && <FinanceDialog title={confirm.status === 'active' ? 'Freeze this card?' : 'Unfreeze this card?'} onClose={() => setConfirm(undefined)}>
      <p className="finance-panel-note">{confirm.status === 'active'
        ? `New purchases on ${confirm.cardholder ?? 'this card'}’s card ending ${confirm.last4} will be declined until it’s unfrozen.`
        : `${confirm.cardholder ?? 'This'} card ending ${confirm.last4} will work again.`}</p>
      <footer><button type="button" className="finance-button" onClick={() => setConfirm(undefined)}>Cancel</button>
        <button type="button" className="finance-button finance-primary" disabled={busy} onClick={() => void toggle(confirm)}>{busy ? 'Saving…' : confirm.status === 'active' ? 'Freeze card' : 'Unfreeze card'}</button></footer>
    </FinanceDialog>}
  </>;
}

const invoiceTone = (status: string) => status === 'paid' ? 'good' : status === 'open' ? 'warn' : status === 'uncollectible' || status === 'void' ? 'bad' : undefined;

export function InvoicesPage() {
  const { canEdit, canManage } = useAppAccess('finance');
  const { result, reload } = useStripe('invoices');
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState<StripeInvoice>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('all');
  async function send(invoice: StripeInvoice) {
    setBusy(true);
    try {
      await callStripe('invoice_send', { invoice: invoice.id });
      setMessage(`Invoice sent to ${invoice.email ?? invoice.customer ?? 'the customer'}.`);
      setSending(undefined);
      reload();
    } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  }
  return <>
    {message && <p className="finance-notice" role="status">{message}</p>}
    <Panel title="Invoices" className="finance-ledger" action={<div className="finance-heading-actions">
      <select aria-label="Invoice status" value={filter} onChange={(event) => setFilter(event.target.value)}>
        {[['all', 'All'], ['draft', 'Drafts'], ['open', 'Open'], ['paid', 'Paid'], ['void', 'Void']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {canEdit && <button type="button" className="finance-button finance-primary" onClick={() => setCreating(true)}><Plus aria-hidden="true" /> New invoice</button>}
    </div>}>
      <StripeGate<{ invoices: StripeInvoice[] }> result={result} reload={reload}>{({ invoices }) => {
        const rows = invoices.filter((invoice) => filter === 'all' || invoice.status === filter);
        return rows.length ? <table className="finance-activity-table finance-stripe-table">
          <thead><tr><th scope="col">Customer</th><th scope="col">Due</th><th scope="col">Number</th><th scope="col">Status</th><th scope="col">Amount</th></tr></thead>
          <tbody>{rows.map((invoice) => <tr key={invoice.id}>
            <th scope="row">{invoice.customer ?? 'Customer'}<small>{invoice.description || invoice.email}{invoice.dueDate ? ` · due ${stripeDate(invoice.dueDate)}` : ''}</small>
              <span className="finance-row-actions">
                {invoice.url && <a className="finance-inline" href={invoice.url} target="_blank" rel="noreferrer">View <ArrowUpRight aria-hidden="true" /></a>}
                {canManage && ['draft', 'open'].includes(invoice.status) && <button type="button" className="finance-inline" onClick={() => setSending(invoice)}><Send aria-hidden="true" /> {invoice.status === 'draft' ? 'Send' : 'Resend'}</button>}
              </span></th>
            <td>{stripeDate(invoice.dueDate)}</td><td>{invoice.number ?? 'Draft'}</td>
            <td><Pill value={invoice.status} tone={invoiceTone(invoice.status)} /></td>
            <td>{usd(invoice.status === 'paid' ? invoice.amountPaid : invoice.total)}</td>
          </tr>)}</tbody>
        </table> : <QuietState icon={FileText} title={filter === 'all' ? 'No invoices yet' : 'No invoices with this status'}>Invoices created here or in Stripe appear in this list.</QuietState>;
      }}</StripeGate>
    </Panel>
    {creating && <InvoiceDialog onClose={() => setCreating(false)} onCreated={() => { setCreating(false); setMessage('Draft invoice created. Review it, then send it.'); reload(); }} />}
    {sending && <FinanceDialog title="Send this invoice?" onClose={() => setSending(undefined)}>
      <p className="finance-panel-note">Stripe will email {usd(sending.total)} to {sending.email ?? sending.customer} with a link to pay online.{sending.status === 'draft' ? ' The invoice is finalized first and can’t be edited afterward.' : ''}</p>
      <footer><button type="button" className="finance-button" onClick={() => setSending(undefined)}>Cancel</button>
        <button type="button" className="finance-button finance-primary" disabled={busy} onClick={() => void send(sending)}>{busy ? 'Sending…' : 'Send invoice'}</button></footer>
    </FinanceDialog>}
  </>;
}

function InvoiceDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [values, setValues] = useState({ name: '', email: '', description: '', amount: '', days: '30' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = parseCents(values.amount);
    const days = Number(values.days);
    if (!amount) { setError('Enter an amount, like 250 or 250.00.'); return; }
    if (!Number.isInteger(days) || days < 1 || days > 120) { setError('Enter between 1 and 120 days until due.'); return; }
    setSaving(true);
    try {
      await callStripe('invoice_create', { name: values.name, email: values.email, description: values.description, amount, daysUntilDue: days });
      onCreated();
    } catch (createError) { setError((createError as Error).message); } finally { setSaving(false); }
  }
  const field = (key: keyof typeof values) => ({ value: values[key], onChange: (event: { target: { value: string } }) => setValues({ ...values, [key]: event.target.value }) });
  return <FinanceDialog title="New invoice" onClose={onClose}>
    <p className="finance-panel-note">This creates a draft in Stripe. Nothing is sent until a Finance manager sends it.</p>
    <form onSubmit={submit}>
      <label>Customer name<input required maxLength={200} {...field('name')} /></label>
      <label>Customer email<input required type="email" maxLength={200} {...field('email')} /></label>
      <label>What it’s for<input required maxLength={500} {...field('description')} /></label>
      <label>Amount (USD)<input required inputMode="decimal" placeholder="0.00" {...field('amount')} /></label>
      <label>Days until due<input required type="number" min={1} max={120} {...field('days')} /></label>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" className="finance-button" onClick={onClose}>Cancel</button><button className="finance-button finance-primary" disabled={saving}>{saving ? 'Creating…' : 'Create draft'}</button></footer>
    </form>
  </FinanceDialog>;
}

const purposes: [StripePayment['purpose'] | 'all', string][] = [['all', 'All'], ['donation', 'Donations'], ['event', 'Events'], ['sale', 'Sales'], ['invoice', 'Invoices'], ['other', 'Other']];

export function PaymentsTable({ purpose: fixed }: { purpose?: StripePayment['purpose'] }) {
  const { result, reload } = useStripe('payments');
  const [purpose, setPurpose] = useState<StripePayment['purpose'] | 'all'>(fixed ?? 'all');
  return <Panel title={fixed === 'donation' ? 'Online donations' : 'Card payments'} className="finance-ledger" action={!fixed && <select aria-label="Payment type" value={purpose}
    onChange={(event) => setPurpose(event.target.value as typeof purpose)}>{purposes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}>
    <StripeGate<{ payments: StripePayment[] }> result={result} reload={reload}>{({ payments }) => {
      const rows = payments.filter((row) => purpose === 'all' || row.purpose === purpose);
      const received = rows.filter((row) => row.paid && row.status === 'succeeded').reduce((sum, row) => sum + row.amount - row.refunded, 0);
      return rows.length ? <>
        <p className="finance-panel-note">{usd(received)} received across {rows.length} {rows.length === 1 ? 'payment' : 'payments'} (latest 100 in Stripe, after refunds).</p>
        <table className="finance-activity-table finance-stripe-table">
          <thead><tr><th scope="col">From</th><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Amount</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <th scope="row">{row.name ?? row.email ?? 'Card payment'}<small>{row.description || row.email || stripeDate(row.created)}</small>
              {row.receiptUrl && <span className="finance-row-actions"><a className="finance-inline" href={row.receiptUrl} target="_blank" rel="noreferrer">Receipt <ArrowUpRight aria-hidden="true" /></a></span>}</th>
            <td>{stripeDate(row.created)}</td><td>{purposes.find(([value]) => value === row.purpose)?.[1].replace(/s$/, '') ?? 'Other'}</td>
            <td><Pill value={row.refunded >= row.amount && row.refunded > 0 ? 'Refunded' : row.status} tone={row.status === 'succeeded' && !row.refunded ? 'good' : row.status === 'failed' ? 'bad' : 'warn'} /></td>
            <td data-direction={row.paid ? 'in' : undefined}>{usd(row.amount - row.refunded)}</td>
          </tr>)}</tbody>
        </table>
      </> : <QuietState icon={Receipt} title={purpose === 'donation' ? 'No online donations yet' : 'No payments of this type yet'}>
        {purpose === 'donation' ? 'Payments from Flown’s donation page appear here when Stripe marks them with flown_purpose = donation.' : undefined}
      </QuietState>;
    }}</StripeGate>
  </Panel>;
}

export type BalanceStatus = { cash: number | null; label: string; connected: boolean; configured: boolean; bank?: FinancialAccount };
export function StripeOverviewBalance({ onStatus }: { onStatus: (status: BalanceStatus) => void }) {
  const { result } = useStripe('status');
  useEffect(() => {
    if (result.state === 'loading') onStatus({ cash: null, label: 'Checking Stripe', connected: false, configured: true });
    else if (result.state === 'error') onStatus({ cash: null, label: /isn’t connected/.test(result.message) ? 'Stripe not connected' : 'Stripe unavailable', connected: false, configured: !/isn’t connected/.test(result.message) });
    else if (!result.data.configured) onStatus({ cash: null, label: 'Stripe not connected', connected: false, configured: false });
    else {
      const accounts = result.data.financialAccounts;
      const known = accounts.every((account) => account.cash !== null);
      onStatus({
        cash: accounts.length && known ? accounts.reduce((sum, account) => sum + (account.cash ?? 0), 0) : null,
        label: accounts.length ? `Stripe Treasury · ${new Date(result.data.checkedAt).toLocaleTimeString('en-US', { timeStyle: 'short' })}` : 'No Treasury account',
        connected: accounts.length > 0, configured: true, bank: accounts[0],
      });
    }
  }, [result, onStatus]);
  return null;
}

