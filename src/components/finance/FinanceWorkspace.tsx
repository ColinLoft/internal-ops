import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Download, Landmark, Plus, Search, X,
} from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { AppLocalNav, useFinanceRecordLinks, useLocalNavGroups, type LocalNavItem } from '../navigation/AppLocalNav';
import { accounts, balance, cashflow, demoRecords, draftKinds, ledgerCsv, money, periods, posted, sections, totalBalance, transactions, type DraftKind, type FinanceDraft, type FinanceSection } from './financeDemo';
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

function FinanceLink({ href, children, current, className }: { href: string; children: ReactNode; current?: boolean; className?: string }) {
  return <a className={className} href={href} aria-current={current ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, href)}>{children}</a>;
}

function Panel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`finance-panel ${className}`}><header><h2>{title}</h2>{action}</header>{children}</section>;
}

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
    ? <FinanceLink href="/finance/transactions" className="finance-inline">View all <ArrowRight /></FinanceLink>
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
  return <Panel title="Accounts" action={!full && <FinanceLink href="/finance/accounts" className="finance-inline">View all <ArrowRight /></FinanceLink>}>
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

function FinanceDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="finance-dialog" aria-labelledby="finance-dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header><h2 id="finance-dialog-title">{title}</h2><button type="button" className="finance-icon-button" aria-label="Close dialog" onClick={onClose}><X /></button></header>
    {children}
  </dialog>;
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

const recordCount: Record<string, () => PromiseLike<{ count: number | null; error: unknown }>> = {
  '/company/grants': () => supabase.from('grants').select('id', { count: 'exact', head: true }),
  '/engineering/flown/budget-expenses': () => flownCount('budget-expenses'),
  '/engineering/flown/donations': () => flownCount('donations'),
  '/engineering/flown/fiscal-sponsor': () => flownCount('fiscal-sponsor'),
};
function flownCount(moduleKey: string) {
  return supabase.from('flown_records').select('id', { count: 'exact', head: true }).eq('module_key', moduleKey).is('deleted_at', null).eq('is_test', false);
}

function LiveOverview({ records }: { records: LocalNavItem[] }) {
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const keys = records.map(({ href }) => href).join('|');
  useEffect(() => {
    let active = true;
    keys.split('|').filter((href) => recordCount[href]).forEach((href) => {
      void Promise.resolve(recordCount[href]()).then(({ count, error }) => {
        if (active) setCounts((current) => ({ ...current, [href]: error ? null : count }));
      }, () => { if (active) setCounts((current) => ({ ...current, [href]: null })); });
    });
    return () => { active = false; };
  }, [keys]);
  const countText = (href: string) => {
    if (!recordCount[href]) return '';
    if (!(href in counts)) return 'Loading…';
    const value = counts[href];
    return value === null || value === undefined ? 'Count unavailable' : `${value} ${value === 1 ? 'record' : 'records'}`;
  };
  return <div className="finance-overview-live">
    <Panel title="Live records" action={<span className="finance-live-tag">Live</span>}>
      {records.length ? <ul className="finance-live-list">{records.map(({ href, label }) => <li key={href}>
        <FinanceLink href={href}><strong>{label}</strong><small>{countText(href)}</small><ArrowRight /></FinanceLink>
      </li>)}</ul> : <p className="finance-panel-note">You don’t have access to any Finance records yet. Ask an admin for access.</p>}
    </Panel>
    <Panel title="Banking" action={<span className="finance-setup-tag">Not connected</span>}>
      <div className="finance-balance finance-balance-unknown"><span>Balance</span><strong aria-label="Balance unknown, banking not connected">—</strong></div>
      <p className="finance-panel-note">No bank or Stripe account is connected, so Flown doesn’t know this balance. It is not $0.</p>
      <FinanceLink href="/finance/demo" className="finance-inline">See how banking will look with sample data <ArrowRight /></FinanceLink>
    </Panel>
  </div>;
}

export function FinanceWorkspace({ routePath }: { routePath: string }) {
  const navGroups = useLocalNavGroups('finance');
  const records = useFinanceRecordLinks();
  const section = sections.find(({ id }) => routePath.replace(/\/$/, '') === `/finance/${id}`);
  const overview = /^\/finance\/?$/.test(routePath);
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
          <div><h1>{overview ? 'Finance' : demo ? 'Banking demo' : section?.label ?? 'Finance page not found'}</h1>
            <p>{overview ? 'Grants, donations and budget records are live. Banking isn’t connected yet.'
              : demo ? 'See what came in, what went out, and what needs your attention, using sample data.'
              : section?.description ?? 'Choose a section from the Finance menu.'}</p></div>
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
        {overview && <LiveOverview records={records} />}
        {demo && <>
          <div className="finance-overview-grid">
            <CashFlow />
            <div className="finance-side-stack">
              <AccountList onDetail={setDetail} />
              <Panel title="Open invoices" className="finance-invoice-summary" action={<FinanceLink href="/finance/invoices" className="finance-inline">View all <ArrowRight /></FinanceLink>}>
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
