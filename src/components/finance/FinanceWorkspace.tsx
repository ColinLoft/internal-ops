import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays, CircleDollarSign, Download, Gift, Landmark, List, Plus, Search, Wallet,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatMoney } from '../../lib/amounts';
import { useAppAccess } from '../../lib/useAppAccess';
import { AppLocalNav, useFinanceRecordLinks, useLocalNavGroups, type LocalNavItem } from '../navigation/AppLocalNav';
import { budgetPath, financePeriods, giftPath, grantPath, initialSources, readFinance, summarizeFinance, type Activity, type Period, type Sources } from './financeLive';
import { accounts, balance, cashflow, demoRecords, draftKinds, ledgerCsv, money, periods, posted, sections, totalBalance, transactions, type DraftKind, type FinanceDraft, type FinanceSection } from './financeDemo';
import { FinanceDialog, FinanceLink, Panel } from './financeUi';
import { AccountPage, BankTransactions, CardsPage, InvoicesPage, PaymentsTable, StripeOverviewBalance, type BalanceStatus } from './FinanceStripePages';
import { ChecksPage, DocumentsPage, DonationsPage, ReimbursementsPage } from './FinanceRecordPages';
import './financeWorkspace.css';

const taxItems = [
  { label: 'Reconcile the year-end ledger', description: 'Match posted transactions to statements and flag missing receipts.' },
  { label: 'Gather invoices and vendor records', description: 'Collect payment records, receipts, and any tax documents your accountant requests.' },
  { label: 'Document restricted funding', description: 'Keep grant agreements and spending records with your year-end materials.' },
  { label: 'Confirm filing deadlines', description: 'Ask your accountant which returns apply and when they are due.' },
];
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const openInvoices = demoRecords.invoices.filter((invoice) => invoice.status !== 'Paid');
const draftActions: Partial<Record<FinanceSection, DraftKind[]>> = {
  accounts: ['transfer', 'deposit'], invoices: ['invoice'], bills: ['bill', 'expense'], cards: ['card'],
};
type Detail = { title: string; fields: [string, string][] };

function CashFlow() {
  const [series, setSeries] = useState<'in' | 'out'>('in');
  const [period, setPeriod] = useState(periods[periods.length - 1].id);
  const totals = cashflow(period);
  const values = periods.map(({ id }) => cashflow(id)[series]);
  const x = (index: number) => (index + 0.5) * 81.5;
  const y = (value: number) => 99 - value / 400000 * 92;
  const selected = periods.findIndex(({ id }) => id === period);
  return <Panel title="Cash flow" className="finance-cash" action={<select aria-label="Cash flow month" value={period} onChange={(event) => setPeriod(event.target.value)}>
    {periods.map(({ id, label }) => <option key={id} value={id}>{label} 2026</option>)}
  </select>}>
    <div className="finance-balance"><span>Total posted balance</span><strong>{money(totalBalance)}</strong></div>
    <div className="finance-series" role="group" aria-label="Cash flow series">
      <button type="button" aria-pressed={series === 'in'} onClick={() => setSeries('in')}><span>Money in</span><strong>{money(totals.in)}</strong></button>
      <button type="button" aria-pressed={series === 'out'} onClick={() => setSeries('out')}><span>Money out</span><strong>{money(totals.out)}</strong></button>
    </div>
    <div className="finance-chart">
      <div className="finance-chart-scale" aria-hidden="true"><span>$4k</span><span>$3k</span><span>$2k</span><span>$1k</span><span>$0</span></div>
      <svg viewBox="0 0 326 106" preserveAspectRatio="none" role="img" aria-label={`${series === 'in' ? 'Money in' : 'Money out'} by month: ${periods.map(({ label }, index) => `${label} ${money(values[index])}`).join(', ')}`}>
        {[7, 30, 53, 76, 99].map((line) => <line key={line} x1="0" x2="326" y1={line} y2={line} />)}
        <line className="finance-chart-guide" x1={x(selected)} x2={x(selected)} y1={y(values[selected])} y2="99" />
        <polyline points={values.map((value, index) => `${x(index)},${y(value)}`).join(' ')} />
      </svg>
      <div className="finance-chart-months" role="group" aria-label="Select a month">{periods.map(({ id, label }, index) =>
        <button key={id} type="button" aria-pressed={period === id} onClick={() => setPeriod(id)} title={`${label}: ${money(values[index])}`}>{label}</button>)}</div>
    </div>
  </Panel>;
}

function Ledger({ overview, onDetail, onExport }: { overview: boolean; onDetail: (detail: Detail) => void; onExport: (rows: typeof transactions) => void }) {
  const [query, setQuery] = useState('');
  const [account, setAccount] = useState('');
  const [status, setStatus] = useState('');
  const rows = transactions.filter((row) => (!account || row.account === account) && (!status || row.status === status) &&
     `${row.label} ${row.category} ${row.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <Panel title={overview ? 'Recent transactions' : 'Transaction ledger'} action={overview
    ? <FinanceLink href="/finance/demo/transactions" className="finance-inline">View all <ArrowRight /></FinanceLink>
    : <button type="button" className="finance-button" disabled={!rows.length} onClick={() => onExport(rows)}><Download /> Export CSV</button>}>
    {!overview && <div className="finance-filters">
      <label><Search /><input aria-label="Search transactions" placeholder="Search transactions" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <select aria-label="Filter by account" value={account} onChange={(event) => setAccount(event.target.value)}><option value="">All accounts</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
      <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option>Posted</option><option>Pending</option></select>
    </div>}
    <div className="finance-table-wrap" tabIndex={0} role="region" aria-label="Transactions table">
      <table><thead><tr><th scope="col">Description</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Amount</th></tr></thead>
        <tbody>{(overview ? rows.slice(0, 4) : rows).map((row) => <tr key={row.id}>
          <th scope="row"><button type="button" className="finance-record" onClick={() => onDetail({ title: row.label, fields: [
            ['Reference', row.id], ['Account', accounts.find((item) => item.id === row.account)?.label ?? row.account],
            ['Date', row.date], ['Category', row.category], ['Amount', money(row.cents)], ['Status', row.status],
          ] })}>{row.label}</button><small>{row.category}</small></th>
          <td>{shortDate.format(new Date(row.date))}</td><td><Status value={row.status} /></td>
          <td data-positive={row.cents > 0 || undefined}>{row.cents > 0 ? '+' : ''}{money(row.cents)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="finance-empty">No transactions match these filters.</p>}
  </Panel>;
}

function Status({ value }: { value: string }) {
  return <span className="finance-status" data-status={value.toLowerCase()}>{value}</span>;
}

function AccountList({ full, onDetail }: { full?: boolean; onDetail: (detail: Detail) => void }) {
  return <Panel title="Accounts" action={!full && <FinanceLink href="/finance/demo/accounts" className="finance-inline">View all <ArrowRight /></FinanceLink>}>
    <ul className="finance-rows">{accounts.map((account) => <li key={account.id}><button type="button" onClick={() => onDetail({ title: account.label, fields: [
      ['Account', account.description], ['Ending in', account.suffix], ['Posted balance', money(balance(account))],
    ] })}><span className="finance-account-mark"><Landmark /></span><span><strong>{account.label}</strong><small>Ending in {account.suffix}</small></span><strong>{money(balance(account))}</strong></button></li>)}</ul>
    <p className="finance-panel-note">Sample USD accounts. No bank is connected.</p>
  </Panel>;
}

function RecordList({ kind, onDetail }: { kind: keyof typeof demoRecords; onDetail: (detail: Detail) => void }) {
  const amount = kind === 'cards' ? 'Spending limit' : 'Amount';
  return <Panel title={kind === 'cards' ? 'Company cards' : kind === 'invoices' ? 'Sample invoices' : 'Vendor bills'}>
    <div className="finance-table-wrap" tabIndex={0} role="region" aria-label={`${kind} table`}>
      <table><thead><tr><th scope="col">{kind === 'cards' ? 'Card' : 'Description'}</th><th scope="col">Status</th><th scope="col">{amount}</th></tr></thead>
      <tbody>{demoRecords[kind].map((row) => <tr key={row.id}><th scope="row"><button className="finance-record" type="button" onClick={() => onDetail({
        title: row.label, fields: [['Reference', row.id], ['Details', row.description], ['Status', row.status], [amount, money(row.cents)]],
      })}>{row.label}</button><small>{row.description}</small></th><td><Status value={row.status} /></td><td>{money(row.cents)}</td></tr>)}</tbody></table>
    </div>
  </Panel>;
}

function DraftDialog({ kind, onClose, onSave }: { kind: DraftKind; onClose: () => void; onSave: (draft: FinanceDraft) => void }) {
  const spec = draftKinds[kind];
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState(accounts[0].id);
  const [to, setTo] = useState(accounts[1].id);
  const [review, setReview] = useState<FinanceDraft>();
  const [error, setError] = useState('');
  function prepare(event: FormEvent) {
    event.preventDefault();
    const cents = Math.round(Number(amount) * 100);
    if (!title.trim() || !Number.isSafeInteger(cents) || cents < 1 || (kind === 'transfer' && from === to)) {
      setError('Enter a description and a valid amount. Transfers need two different accounts.');
      return;
    }
    setError('');
    setReview({ id: crypto.randomUUID(), kind, title: title.trim(), cents, accountId: from, ...(kind === 'transfer' ? { toAccountId: to } : {}) });
  }
  return <FinanceDialog title={review ? 'Review demo draft' : spec.label} onClose={onClose}>
    <p className="finance-panel-note">Use sample information only. Nothing is submitted or sent.</p>
    {review ? <>
      <dl className="finance-detail">{draftDetails(review).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <footer><button className="finance-button" type="button" onClick={() => setReview(undefined)}>Back</button><button className="finance-button finance-primary" type="button" onClick={() => onSave(review)}>Save demo draft</button></footer>
    </> : <form onSubmit={prepare}>
      <label>{spec.titleLabel}<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={100} /></label>
      <label>{spec.amountLabel} (USD)<input type="number" min="0.01" max="10000000" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label>{kind === 'transfer' ? 'From account' : 'Account'}<select value={from} onChange={(event) => setFrom(event.target.value)}>{accounts.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {kind === 'transfer' && <label>To account<select value={to} onChange={(event) => setTo(event.target.value)}>{accounts.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
      {error && <p role="alert">{error}</p>}
      <footer><button className="finance-button" type="button" onClick={onClose}>Cancel</button><button className="finance-button finance-primary" type="submit">Review draft</button></footer>
    </form>}
  </FinanceDialog>;
}

function draftDetails(draft: FinanceDraft): Detail['fields'] {
  return [
    ['Type', draftKinds[draft.kind].label], ['Description', draft.title], [draftKinds[draft.kind].amountLabel, money(draft.cents)],
    [draft.toAccountId ? 'From account' : 'Account', accounts.find((item) => item.id === draft.accountId)?.label ?? draft.accountId],
    ...(draft.toAccountId ? [['To account', accounts.find((item) => item.id === draft.toAccountId)?.label ?? draft.toAccountId] satisfies [string, string]] : []),
  ];
}

const liveRecords = {
  [grantPath]: { icon: CircleDollarSign, hint: 'Applications, awards and reports', count: () => supabase.from('grants').select('id', { count: 'exact', head: true }) },
  [giftPath]: { icon: Gift, hint: 'Cash and in-kind gifts', count: () => flownCount('donations') },
  [budgetPath]: { icon: Wallet, hint: 'Planned spending and recorded expenses', count: () => flownCount('budget-expenses') },
};
type LivePath = keyof typeof liveRecords;
function flownCount(moduleKey: string) {
  return supabase.from('flown_records').select('id', { count: 'exact', head: true }).eq('module_key', moduleKey).is('deleted_at', null).eq('is_test', false);
}

function LiveRecords({ records }: { records: LocalNavItem[] }) {
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const keys = records.map(({ href }) => href).join('|');
  useEffect(() => {
    let active = true;
    (keys.split('|') as LivePath[]).filter((href) => liveRecords[href]).forEach((href) => {
      void Promise.resolve(liveRecords[href].count()).then(({ count, error }) => {
        if (error) console.error('Finance record count could not be loaded:', error);
        if (active) setCounts((current) => ({ ...current, [href]: error ? null : count }));
      }, (error) => {
        console.error('Finance record count could not be loaded:', error);
        if (active) setCounts((current) => ({ ...current, [href]: null }));
      });
    });
    return () => { active = false; };
  }, [keys]);
  const countText = (href: string) => {
    if (!(href in counts)) return 'Loading…';
    const value = counts[href];
    return value === null || value === undefined ? 'Count unavailable' : `${value} ${value === 1 ? 'record' : 'records'}`;
  };
  return <Panel title="Live records" className="finance-live-panel">
    {records.length ? <ul className="finance-live-list">{records.map(({ href, label }) => {
      const { icon: Icon, hint } = liveRecords[href as LivePath];
      return <li key={href}><FinanceLink href={href}><Icon aria-hidden="true" /><span><strong>{label}</strong><small>{hint}</small></span><small>{countText(href)}</small><ArrowRight aria-hidden="true" /></FinanceLink></li>;
    })}</ul> : <p className="finance-panel-note">No Finance records are available to your account.</p>}
  </Panel>;
}

type Total = { amount: number | null; count: number; missing: number };
function showTotal(total: Total, sources: Sources[keyof Sources][]) {
  if (sources.some((source) => source === 'loading')) return { value: '—', note: 'Loading records' };
  if (sources.some((source) => source === 'unavailable')) return { value: '—', note: 'Records unavailable' };
  if (sources.some((source) => source === 'restricted')) return { value: '—', note: 'Source not accessible' };
  if (total.missing) return { value: '—', note: 'Amount or date missing' };
  if (total.amount === null) return { value: '—', note: 'No matching records' };
  return { value: formatMoney(total.amount), note: `${total.count} ${total.count === 1 ? 'record' : 'records'}` };
}
const usdCents = (cents: number | null | undefined) => typeof cents === 'number' ? formatMoney(cents / 100) : '—';
const activityDate = (date: string | null) => date ? shortDate.format(new Date(`${date}T00:00:00Z`)) : 'Date not recorded';
const ledgerDate = (date: string | null) => date ? new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { dateStyle: 'medium' }) : 'Not recorded';
const signedAmount = (row: Activity) => row.amount === null ? null : row.incoming ? row.amount : -row.amount;
const signedMoney = (row: Activity) => {
  const amount = signedAmount(row);
  return amount === null ? '—' : `${amount === 0 ? '' : amount > 0 ? '+' : '−'}${formatMoney(Math.abs(amount))}`;
};

function ActivityTable({ rows }: { rows: Activity[] }) {
  return <table className="finance-activity-table">
    <thead><tr>{['Description', 'Date', 'Category', 'Account', 'Status', 'Amount'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={`${row.category}:${row.id}`}>
      <th scope="row"><FinanceLink href={row.href}>{row.title}</FinanceLink><small>{row.category} · {ledgerDate(row.date)}</small></th>
      <td>{ledgerDate(row.date)}</td><td>{row.category}</td><td>Not recorded</td>
      <td><span className="finance-activity-status">{row.status}</span></td>
      <td data-direction={(signedAmount(row) ?? 0) > 0 ? 'in' : (signedAmount(row) ?? 0) < 0 ? 'out' : undefined}>{signedMoney(row)}</td>
    </tr>)}</tbody>
  </table>;
}

function FinanceActivity({ summary, sources, full }: { summary: ReturnType<typeof summarizeFinance>; sources: Sources; full: boolean }) {
  const activitySources = [sources.payments, sources.gifts, sources.expenses];
  const loading = activitySources.includes('loading');
  const unavailable = activitySources.includes('unavailable');
  const restricted = activitySources.includes('restricted');
  const rows = full ? summary.activity : summary.activity.slice(0, 6);
  return <Panel title={full ? 'Recorded transactions' : 'Recent transactions'} className="finance-ledger"
    action={!full && <FinanceLink href="/finance/activity" className="finance-inline">View all <ArrowRight aria-hidden="true" /></FinanceLink>}>
    <p className="finance-panel-note">Grant receipts, cash donations and expenses entered in Flown. Bank transactions aren't synced.</p>
    {unavailable && <p className="finance-panel-note" role="status">Some transaction sources couldn't be loaded.</p>}
    {restricted && <p className="finance-panel-note">Only sources you can access are shown.</p>}
    {rows.length ? <ActivityTable rows={rows} /> : <div className="finance-quiet-state">
      <List aria-hidden="true" /><div><strong>{loading ? 'Loading transactions' : unavailable ? 'No transactions could be shown' : 'No recorded transactions in this period'}</strong>
        <p>Only recorded cash activity appears here, not awards, purchase requests or sample data.</p></div>
    </div>}
  </Panel>;
}

function LiveFinance({ records, activity, period }: { records: LocalNavItem[]; activity: boolean; period: Period }) {
  const paths = records.map(({ href }) => href).join('|');
  const [result, setResult] = useState<{ paths: string; sources: Sources }>();
  useEffect(() => {
    let active = true;
    void readFinance(paths.split('|')).then((sources) => { if (active) setResult({ paths, sources }); });
    return () => { active = false; };
  }, [paths]);
  const sources = result?.paths === paths ? result.sources : initialSources;
  const summary = summarizeFinance(sources, period);
  const [bank, setBank] = useState<BalanceStatus>({ cash: null, label: 'Checking Stripe', connected: false, configured: true });
  const onBank = useCallback((status: BalanceStatus) => setBank(status), []);
  if (activity) return <><BankTransactions /><FinanceActivity summary={summary} sources={sources} full /></>;
  const receipts = showTotal(summary.receipts, [sources.payments, sources.gifts]);
  const expenses = showTotal(summary.expenses, [sources.expenses]);
  const awarded = showTotal(summary.awards, [sources.grants]);
  const grantReceipts = showTotal(summary.grantReceipts, [sources.payments]);
  const giftReceipts = showTotal(summary.cashDonations, [sources.gifts]);
  const pending = Array.isArray(sources.grants) ? summary.pending : null;
  const pendingTotal = showTotal({ amount: pending?.knownCount ? pending.total : null, count: pending?.count ?? 0, missing: pending?.unknownCount ?? 0 }, [sources.grants]);
  const count = pending ? `${pending.count} ${pending.count === 1 ? 'application' : 'applications'}` : pendingTotal.note;
  const metrics: { label: string; value: string; note: string; href: string; tone?: 'in' | 'out' | 'pending' }[] = [
    { label: 'Available balance', value: usdCents(bank.cash), note: bank.label, href: bank.connected ? '/finance/account' : '#finance-banking' },
    { label: 'Funding received', ...receipts, href: '#finance-funding', tone: receipts.value === '—' ? undefined : 'in' },
    { label: 'Paid expenses', ...expenses, href: paths.split('|').includes(budgetPath) ? budgetPath : '/finance/activity', tone: expenses.value === '—' ? undefined : 'out' },
    { label: 'Pending funding', value: pendingTotal.value, note: pending && pendingTotal.value === '—' && pending.unknownCount ? `${count} · amounts missing` : `${count}${pending ? ' · current pipeline' : ''}`, href: '#finance-funding', tone: pendingTotal.value === '—' ? undefined : 'pending' },
  ];
  return <>
    <StripeOverviewBalance onStatus={onBank} />
    <section className="finance-metrics" aria-label="Financial summary">
      {metrics.map(({ label, value, note, href, tone }, index) => {
        const content = <><span>{label}</span><strong data-direction={tone}>{value}</strong><small>{note}</small></>;
        return href.startsWith('#')
          ? <a key={label} href={href} className={index === 0 && bank.cash === null ? 'finance-balance-unknown' : undefined}>{content}</a>
          : <FinanceLink key={label} href={href}>{content}</FinanceLink>;
      })}
    </section>
    <div className="finance-dashboard-grid">
      <div className="finance-dashboard-column">
        <div id="finance-funding" tabIndex={-1}>
          <Panel title="Funding overview" className="finance-funding" action={paths.split('|').includes(grantPath) &&
            <FinanceLink href={grantPath} className="finance-inline">View grants <ArrowRight aria-hidden="true" /></FinanceLink>}>
            <p className="finance-panel-note">Awards are commitments. Receipts show money recorded as received.</p>
            <dl>{([
              ['Grant awards', awarded], ['Grant payments received', grantReceipts], ['Cash donations received', giftReceipts],
            ] as const).map(([label, { value, note }]) =>
              <div key={label}><dt>{label}</dt><dd><strong>{value}</strong><small>{note}</small></dd></div>)}</dl>
            <div className="finance-funding-next">
              <h3><CalendarDays aria-hidden="true" /> Upcoming grant dates</h3>
              {summary.upcoming.length ? <ul>{summary.upcoming.slice(0, 3).map((item) => <li key={`${item.kind}:${item.id}`}>
                <FinanceLink href={`${grantPath}/${item.grantId}`}><strong>{item.title}</strong><small>{item.kind} · {activityDate(item.date)}</small></FinanceLink>
              </li>)}</ul> : <p className="finance-panel-note">{Array.isArray(sources.grants) && Array.isArray(sources.reports) ? 'No upcoming grant decisions or reports.' : 'Grant dates unavailable.'}</p>}
            </div>
          </Panel>
        </div>
        <FinanceActivity summary={summary} sources={sources} full={false} />
      </div>
      <div className="finance-dashboard-column">
        <LiveRecords records={records} />
        <div id="finance-banking" tabIndex={-1}>
          {bank.connected && bank.bank ? <Panel title="Banking" action={<span className="finance-connection" data-tone="good">Connected</span>}>
            <dl className="finance-facts">
              <div><dt>Bank</dt><dd>{bank.bank.aba?.bankName ?? 'Stripe Treasury'}</dd></div>
              <div><dt>Routing</dt><dd className="finance-mono-num">{bank.bank.aba?.routingNumber ?? '—'}</dd></div>
              <div><dt>Account</dt><dd className="finance-mono-num">{bank.bank.aba?.last4 ? `•••• ${bank.bank.aba.last4}` : '—'}</dd></div>
              <div><dt>Incoming</dt><dd>{usdCents(bank.bank.inboundPending)}</dd></div>
            </dl>
            <FinanceLink href="/finance/account" className="finance-inline finance-preview-link">Account details <ArrowRight aria-hidden="true" /></FinanceLink>
          </Panel> : <Panel title="Banking" action={<span className="finance-connection">{bank.label === 'Checking Stripe' ? 'Checking…' : bank.configured ? 'Unavailable' : 'Not connected'}</span>}>
            <p className="finance-panel-note">{bank.configured
              ? 'Flown couldn’t read the Stripe Treasury balance. Check Account details for the reason.'
              : 'Connect Stripe to see Flown’s Treasury balance, routing number, cards and transactions here.'}</p>
            <div className="finance-link-row">
              <FinanceLink href="/finance/account" className="finance-inline">{bank.configured ? 'Open account details' : 'How to connect Stripe'} <ArrowRight aria-hidden="true" /></FinanceLink>
              {!bank.configured && <FinanceLink href="/finance/demo" className="finance-inline">Explore banking preview <ArrowRight aria-hidden="true" /></FinanceLink>}
            </div>
          </Panel>}
        </div>
        {paths.split('|').includes(giftPath) && <Panel title="Recent donations">
          {summary.donations.length ? <ul className="finance-gifts">{summary.donations.slice(0, 3).map((gift) => <li key={gift.id}>
            <FinanceLink href={gift.href}><span><strong>{gift.title}</strong><small>{gift.category} · {activityDate(gift.date)}</small></span><strong>{gift.amount === null ? '—' : formatMoney(gift.amount)}</strong></FinanceLink>
          </li>)}</ul> : <p className="finance-panel-note">{Array.isArray(sources.gifts) ? 'No received donations in this period.' : sources.gifts === 'loading' ? 'Loading donations…' : 'Donations unavailable.'}</p>}
        </Panel>}
      </div>
    </div>
  </>;
}

const pages: Record<string, { title: string; description: string; render: () => JSX.Element }> = {
  account: { title: 'Account details', description: 'Flown’s bank account, routing number, EIN and Stripe account.', render: () => <AccountPage /> },
  cards: { title: 'Cards', description: 'Stripe Issuing cards, their limits and recent purchases.', render: () => <CardsPage /> },
  checks: { title: 'Check deposits', description: 'Every paper check from arrival to cleared funds.', render: () => <ChecksPage /> },
  donations: { title: 'Donations', description: 'Gifts made online and by check.', render: () => <DonationsPage /> },
  payments: { title: 'Payments', description: 'Card payments taken through Stripe for donations, events, sales and invoices.', render: () => <PaymentsTable /> },
  invoices: { title: 'Invoices', description: 'Bill customers and sites through Stripe and track what’s been paid.', render: () => <InvoicesPage /> },
  reimbursements: { title: 'Reimbursements', description: 'Get paid back for things you bought for Flown.', render: () => <ReimbursementsPage /> },
  documents: { title: 'Documents', description: 'Tax, banking and Stripe documents, with every version kept.', render: () => <DocumentsPage /> },
};

export function FinanceWorkspace({ routePath }: { routePath: string }) {
  const navGroups = useLocalNavGroups('finance');
  const records = useFinanceRecordLinks().filter(({ href }) => Object.prototype.hasOwnProperty.call(liveRecords, href));
  const { canEdit } = useAppAccess('finance');
  const canAdd = canEdit && records.some(({ href }) => href === budgetPath);
  const section = sections.find(({ id }) => routePath.replace(/\/$/, '') === `/finance/demo/${id}`);
  const overview = /^\/finance\/?$/.test(routePath);
  const page = pages[routePath.match(/^\/finance\/([a-z]+)\/?$/)?.[1] ?? ''];
  const activity = /^\/finance\/activity\/?$/.test(routePath);
  const [period, setPeriod] = useState<Period>('year');
  const demo = /^\/finance\/demo\/?$/.test(routePath);
  const [drafts, setDrafts] = useState<FinanceDraft[]>([]);
  const [draftKind, setDraftKind] = useState<DraftKind>();
  const [detail, setDetail] = useState<Detail>();
  const [checked, setChecked] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const canvas = useRef<HTMLElement>(null);
  useEffect(() => {
    canvas.current?.scrollTo?.(0, 0);
  }, [routePath]);
  const start = (kind: DraftKind) => setDraftKind(kind);
  const download = (rows: typeof transactions) => {
    const url = URL.createObjectURL(new Blob([ledgerCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'flown-demo-ledger.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const actions = demo ? ['send', 'request', 'transfer', 'deposit', 'invoice'] as const : section && draftActions[section.id];
  const visibleDrafts = demo ? drafts : drafts.filter(({ kind }) =>
    section?.id === 'accounts' ? ['send', 'request', 'transfer', 'deposit'].includes(kind) : actions?.some((action) => action === kind));
  const sample = demo || !!section;
  return <div className="finance-workspace">
    <AppLocalNav app="finance" routePath={routePath} groups={navGroups} />
    <main className="finance-canvas" ref={canvas}>
      <div className="finance-inner">
        <header className="finance-page-heading">
          <div><h1>{overview ? 'Finance' : activity ? 'Transactions' : page ? page.title : demo ? 'Banking preview' : section ? `${section.label} preview` : 'Finance page not found'}</h1>
            <p>{overview ? 'Your funding, expenses, donations, and financial activity in one place.'
              : activity ? 'Stripe bank activity, and cash activity recorded in Flown.'
              : page ? page.description
              : demo ? 'See what came in, what went out, and what needs your attention, using sample data.'
              : section?.description ?? 'Choose a section from the Finance menu.'}</p></div>
          {(overview || activity) && <div className="finance-heading-actions">
            <select aria-label="Financial period" value={period} onChange={(event) => {
              const next = Object.keys(financePeriods).find((key): key is Period => key === event.target.value);
              if (next) setPeriod(next);
            }}>{Object.entries(financePeriods).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select>
            {canAdd && <FinanceLink href={`${budgetPath}?new=expense`} className="finance-button finance-primary"><Plus aria-hidden="true" /> Record expense</FinanceLink>}
          </div>}
          {sample && <span className="finance-mode">Demo · sample data</span>}
        </header>
        {sample && <p className="finance-disclosure">Everything on this page is sample data. Stripe and bank feeds aren’t connected, and nothing here is sent or saved.</p>}
        {actions && <div className="finance-actions" aria-label="Demo finance actions">
          {actions.map((kind) => {
            const Icon = kind === 'send' ? ArrowUpRight : kind === 'request' ? ArrowDownLeft : kind === 'transfer' ? ArrowLeftRight : Plus;
            return <button className={`finance-button${kind === 'invoice' ? ' finance-primary' : ''}`} key={kind} type="button" onClick={() => start(kind)}><Icon />{draftKinds[kind].label}</button>;
          })}
        </div>}
        {notice && <p className="finance-notice" role="status">{notice}</p>}
        {(overview || activity) && <LiveFinance records={records} activity={activity} period={period} />}
        {page?.render()}
        {demo && <>
          <div className="finance-overview-grid">
            <CashFlow />
            <div className="finance-side-stack">
              <AccountList onDetail={setDetail} />
              <Panel title="Open invoices" className="finance-invoice-summary" action={<FinanceLink href="/finance/demo/invoices" className="finance-inline">View all <ArrowRight /></FinanceLink>}>
                <ul className="finance-follow-up">{openInvoices.map((invoice) => <li key={invoice.id}>
                  <span><strong>{invoice.label}</strong><Status value={invoice.status} /></span><strong>{money(invoice.cents)}</strong>
                </li>)}</ul>
                <p className="finance-invoice-total"><span>Outstanding</span><strong>{money(openInvoices.reduce((sum, row) => sum + row.cents, 0))}</strong></p>
              </Panel>
            </div>
          </div>
          <Ledger key="overview" overview onDetail={setDetail} onExport={download} />
        </>}
        {section?.id === 'accounts' && <AccountList full onDetail={setDetail} />}
        {section?.id === 'transactions' && <Ledger key="ledger" overview={false} onDetail={setDetail} onExport={download} />}
        {(section?.id === 'cards' || section?.id === 'invoices' || section?.id === 'bills') && <RecordList kind={section.id} onDetail={setDetail} />}
        {section?.id === 'tax' && <><Panel title="Year-end checklist" action={<span className="finance-panel-note">{checked.length} of {taxItems.length} complete</span>}>
          <ul className="finance-checklist">{taxItems.map(({ label, description }) => <li key={label}><label>
            <input type="checkbox" checked={checked.includes(label)} onChange={(event) => setChecked(event.target.checked ? [...checked, label] : checked.filter((item) => item !== label))} />
            <span><strong>{label}</strong><small>{description}</small></span>
          </label></li>)}</ul>
          <button type="button" className="finance-button" onClick={() => download(transactions)}><Download /> Export sample ledger</button>
        </Panel><Panel title="Accountant handoff">
          <p className="finance-panel-note">2026 sample ledger. Categories are for review, not a determination of deductibility or taxes owed.</p>
          <dl className="finance-detail">{[...new Set(posted.map(({ category }) => category))].map((category) => <div key={category}>
            <dt>{category}</dt><dd>{money(posted.filter((row) => row.category === category).reduce((sum, row) => sum + row.cents, 0))}</dd>
          </div>)}</dl>
        </Panel></>}
        {section?.id === 'reports' && <><CashFlow /><Ledger key="report" overview={false} onDetail={setDetail} onExport={download} /></>}
        {!!visibleDrafts.length && <Panel title="Demo drafts">
          <p className="finance-panel-note">Drafts stay in this visit and do not change balances or records.</p>
          <ul className="finance-rows">{visibleDrafts.map((draft) => <li key={draft.id}><button type="button" onClick={() => setDetail({ title: 'Demo draft', fields: draftDetails(draft) })}>
            <span><strong>{draft.title}</strong><small>{draftKinds[draft.kind].label}</small></span><strong>{money(draft.cents)}</strong>
          </button></li>)}</ul>
        </Panel>}
      </div>
      {draftKind && <DraftDialog kind={draftKind} onClose={() => setDraftKind(undefined)} onSave={(draft) => {
        setDrafts((current) => [draft, ...current]);
        setDraftKind(undefined);
        setNotice('Demo draft saved for this visit. Nothing was submitted.');
      }} />}
      {detail && <FinanceDialog title={detail.title} onClose={() => setDetail(undefined)}>
        <p className="finance-panel-note">Demo record</p>
        <dl className="finance-detail">{detail.fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <footer><button type="button" className="finance-button" onClick={() => setDetail(undefined)}>Done</button></footer>
      </FinanceDialog>}
    </main>
  </div>;
}
