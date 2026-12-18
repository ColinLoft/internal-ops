import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  ArrowDownLeft, ArrowRight, ArrowUpRight, CircleDollarSign, CreditCard, FilePlus2, HandCoins, Heart, Landmark, List, Nfc, Plus, Receipt, RotateCcw,
} from 'lucide-react';
import { useAppAccess } from '../../lib/useAppAccess';
import { budgetPath, giftPath, grantPath, initialSources, readFinance, type Sources } from './financeLive';
import { stripeDate, usd, useStripe, type CardTransaction, type Loaded, type IssuingCard, type StripeStatus } from './financeStripe';
import {
  cashFlow, fundingTotals, newestFirst, overviewRanges, recordMovements, STRIPE_TRANSACTION_PAGE, stripeMovements, type Flow, type Movement, type OverviewRange,
} from './overviewData';
import { FinanceDialog, FinanceLink, LoadError } from './financeUi';
import './financeOverview.css';

const STRIPE = 'https://dashboard.stripe.com';
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const dateLabel = (date: string | null, format = shortDate) => date ? format.format(new Date(`${date}T00:00:00Z`)) : 'Date not recorded';
const signed = (cents: number | null) => cents === null ? '—' : `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${usd(Math.abs(cents))}`;
const expiry = (card: IssuingCard) => `${String(card.expMonth).padStart(2, '0')}/${String(card.expYear).slice(-2)}`;
const limitPeriod: Record<string, string> = { per_authorization: 'per purchase', daily: 'a day', weekly: 'a week', monthly: 'a month', yearly: 'a year', all_time: 'in total' };
const cardLimit = (card: IssuingCard) => card.limits[0] ? `${usd(card.limits[0].amount)} ${limitPeriod[card.limits[0].interval] ?? card.limits[0].interval.replace(/_/g, ' ')}` : 'No limit set';
const cardStatus = (card: IssuingCard) => card.status === 'inactive' ? 'Frozen' : card.status === 'canceled' ? 'Canceled' : 'Active';
const brandName = (brand: string) => brand ? brand.replace(/(^|\s)\w/g, (letter) => letter.toUpperCase()) : '';

type Connection =
  | { state: 'loading' }
  | { state: 'error'; message: string; retry: () => void }
  | { state: 'disconnected' }
  | { state: 'no-treasury'; status: Extract<StripeStatus, { configured: true }> }
  | { state: 'connected'; status: Extract<StripeStatus, { configured: true }> };

export function FinanceOverview({ paths, canAdd }: { paths: string[]; canAdd: boolean }) {
  const { canEdit, canManage } = useAppAccess('finance');
  const [range, setRange] = useState<OverviewRange>('30d');
  const status = useStripe('status');
  const connection: Connection = status.result.state === 'loading' ? { state: 'loading' }
    : status.result.state === 'error' ? /isn’t connected/.test(status.result.message) ? { state: 'disconnected' } : { state: 'error', message: status.result.message, retry: status.reload }
      : !status.result.data.configured ? { state: 'disconnected' }
        : status.result.data.financialAccounts.length ? { state: 'connected', status: status.result.data } : { state: 'no-treasury', status: status.result.data };
  const configured = connection.state === 'connected' || connection.state === 'no-treasury';
  const treasury = connection.state === 'connected';
  const transactions = useStripe('transactions', treasury);
  const cards = useStripe('cards', configured);

  const pathKey = paths.join('|');
  const [sources, setSources] = useState<Sources>(initialSources);
  useEffect(() => {
    let active = true;
    void readFinance(pathKey.split('|')).then((next) => { if (active) setSources(next); });
    return () => { active = false; };
  }, [pathKey]);

  const cashSources = [sources.payments, sources.gifts, sources.expenses];
  const recordsLoading = cashSources.includes('loading');
  const recordsBlocked = cashSources.every((source) => source === 'restricted');
  const recordsPartial = cashSources.some((source) => source === 'unavailable' || source === 'restricted');
  const feed: { state: 'loading' } | { state: 'error'; message: string; retry: () => void } | { state: 'blocked' } | { state: 'ready'; rows: Movement[]; partialPage: boolean } =
    connection.state === 'loading' ? { state: 'loading' }
      : treasury ? transactions.result.state === 'ready'
        ? { state: 'ready', rows: stripeMovements(transactions.result.data.transactions), partialPage: transactions.result.data.transactions.length >= STRIPE_TRANSACTION_PAGE }
        : transactions.result.state === 'error' ? { state: 'error', message: transactions.result.message, retry: transactions.reload } : { state: 'loading' }
        : recordsLoading ? { state: 'loading' } : recordsBlocked ? { state: 'blocked' } : { state: 'ready', rows: recordMovements(sources), partialPage: false };
  const sourceLabel = treasury ? 'From Stripe Treasury' : 'From records kept in Flown';
  const flow = feed.state === 'ready' ? cashFlow(feed.rows, range, { partialPage: feed.partialPage }) : null;

  return <div className="fo">
    <header className="fo-header">
      <div><h1>Finance</h1><p>Manage your organization’s money, accounts, and cards.</p></div>
      <div className="fo-header-actions">
        <select aria-label="Date range" value={range} onChange={(event) => setRange(event.target.value as OverviewRange)}>
          {Object.entries(overviewRanges).map(([value, label]) => <option key={value} value={value}>{value === 'year' ? label : `Last ${label}`}</option>)}
        </select>
        {canAdd && <FinanceLink href={`${budgetPath}?new=expense`} className="fo-button fo-primary"><Plus aria-hidden="true" />Record expense</FinanceLink>}
      </div>
    </header>

    <div className="fo-grid">
      <AccountPanel connection={connection} />
      <QuickActions canAdd={canAdd} canEdit={Boolean(canEdit)} />
      <CardRail result={cards.result} reload={cards.reload} configured={configured} loadingStatus={connection.state === 'loading'} canManage={Boolean(canManage)} />
      <CashFlowPanel range={range} onRange={setRange} flow={flow} feed={feed} sourceLabel={sourceLabel} recordsPartial={!treasury && recordsPartial} />
      <RecentTransactions feed={feed} sourceLabel={sourceLabel} />
      <Funding sources={sources} paths={paths} />
    </div>
  </div>;
}

function AccountArt() {
  return <svg className="fo-account-art" viewBox="0 0 320 200" aria-hidden="true" focusable="false">
    <circle cx="250" cy="70" r="120" />
    <circle cx="300" cy="170" r="80" />
    <path d="M10 170 C 80 150, 120 90, 180 100 S 270 40, 330 30" />
    <path d="M10 188 C 90 172, 130 120, 190 126 S 280 74, 330 66" />
  </svg>;
}

function AccountPanel({ connection }: { connection: Connection }) {
  const body = (() => {
    switch (connection.state) {
      case 'loading': return <>
        <strong className="fo-balance is-loading" aria-busy="true">—</strong>
        <p className="fo-account-meta">Checking Stripe…</p>
      </>;
      case 'error': return <>
        <strong className="fo-balance-title">Balance unavailable</strong>
        <p className="fo-account-meta">{connection.message}</p>
        <div className="fo-account-actions"><button type="button" className="fo-button fo-on-dark" onClick={connection.retry}>Try again</button>
          <FinanceLink href="/finance/account" className="fo-button fo-on-dark">View account</FinanceLink></div>
      </>;
      case 'disconnected': return <>
        <strong className="fo-balance-title">Connect your bank account</strong>
        <p className="fo-account-meta">Connect a supported provider to sync available account information and financial activity.</p>
        <p className="fo-connection"><span className="fo-dot" data-tone="off" />Stripe · Not connected</p>
        <div className="fo-account-actions">
          <FinanceLink href="/finance/account" className="fo-button fo-primary">Connect account</FinanceLink>
          <FinanceLink href="/finance/account" className="fo-button fo-on-dark">View account</FinanceLink>
        </div>
      </>;
      case 'no-treasury': {
        const { status } = connection;
        return <>
          <strong className="fo-balance-title">No Treasury account yet</strong>
          <p className="fo-account-meta">{status.treasuryError ?? 'Stripe is connected, but no Stripe Treasury financial account was found.'}</p>
          <p className="fo-account-meta">Stripe payments balance · {usd(status.payments.available)} available · {usd(status.payments.pending)} pending</p>
          <p className="fo-connection"><span className="fo-dot" data-tone="warn" />Stripe · {status.account.name ?? 'Connected'} · no Treasury account</p>
          <div className="fo-account-actions">
            <FinanceLink href="/finance/account" className="fo-button fo-on-dark">View account</FinanceLink>
            <a className="fo-button fo-on-dark" href={`${STRIPE}/treasury`} target="_blank" rel="noreferrer">Open Stripe Treasury <ArrowUpRight aria-hidden="true" /></a>
          </div>
        </>;
      }
      case 'connected': {
        const { status } = connection;
        const accounts = status.financialAccounts;
        const known = accounts.every((account) => account.cash !== null);
        const total = accounts.reduce((sum, account) => sum + (account.cash ?? 0), 0);
        const first = accounts[0];
        const inbound = accounts.reduce((sum, account) => sum + (account.inboundPending ?? 0), 0);
        const outbound = accounts.reduce((sum, account) => sum + (account.outboundPending ?? 0), 0);
        const checked = new Date(status.checkedAt).toLocaleTimeString('en-US', { timeStyle: 'short' });
        return <>
          <strong className="fo-balance">{known ? usd(total) : '—'}</strong>
          <p className="fo-account-meta">
            <span>{first.nickname ?? first.aba?.bankName ?? 'Stripe Treasury account'}{first.aba?.last4 ? ` · •••• ${first.aba.last4}` : ''}</span>
            <span>Stripe Treasury financial account{accounts.length > 1 ? ` · ${accounts.length} accounts` : ''}</span>
            {(inbound > 0 || outbound > 0) && <span>{usd(inbound)} incoming · {usd(outbound)} outgoing</span>}
            {!known && <span>Stripe didn’t report a balance for every account.</span>}
          </p>
          <p className="fo-connection"><span className="fo-dot" data-tone="good" />Connected · {status.account.name ?? 'Stripe'} · checked {checked}</p>
          <div className="fo-account-actions">
            <FinanceLink href="/finance/account" className="fo-button fo-on-dark">View account</FinanceLink>
            <a className="fo-button fo-on-dark" href={`${STRIPE}/treasury`} target="_blank" rel="noreferrer">Manage connection <ArrowUpRight aria-hidden="true" /></a>
          </div>
        </>;
      }
    }
  })();
  return <section className="fo-account" aria-labelledby="fo-account-label">
    <div className="fo-account-body">
      <h2 id="fo-account-label" className="fo-account-label">Total available balance</h2>
      {body}
    </div>
    <AccountArt />
  </section>;
}

function QuickActions({ canAdd, canEdit }: { canAdd: boolean; canEdit: boolean }) {
  const actions = [
    ...(canAdd ? [{ href: `${budgetPath}?new=expense`, label: 'Record expense', icon: Receipt }] : []),
    { href: canEdit ? '/finance/invoices?new=invoice' : '/finance/invoices', label: canEdit ? 'Create invoice' : 'View invoices', icon: FilePlus2 },
    { href: '/finance/cards', label: 'Manage cards', icon: CreditCard },
    { href: '/finance/activity', label: 'View transactions', icon: List },
  ];
  return <section className="fo-actions" aria-labelledby="fo-actions-title">
    <h2 id="fo-actions-title" className="fo-section-title">Quick actions</h2>
    <ul>{actions.map(({ href, label, icon: Icon }) => <li key={label}><FinanceLink href={href} className="fo-action"><Icon aria-hidden="true" /><span>{label}</span></FinanceLink></li>)}</ul>
  </section>;
}

function BankCard({ card, selected, onSelect }: { card: IssuingCard; selected?: boolean; onSelect?: () => void }) {
  const face = <>
    <span className="fo-card-top">
      <img src="/flown-wordmark.png" alt="Flown" className="fo-card-logo" />
      <span className="fo-card-kind"><Nfc aria-hidden="true" />{card.type === 'virtual' ? 'Virtual' : 'Physical'}</span>
    </span>
    <span className="fo-card-number" aria-label={`Card ending ${card.last4}`}>•••• •••• •••• {card.last4}</span>
    <span className="fo-card-bottom">
      <span><small>Cardholder</small>{card.cardholder ?? 'Unassigned'}</span>
      <span><small>Expires</small>{expiry(card)}</span>
      {card.brand && <span className="fo-card-network">{brandName(card.brand)}</span>}
    </span>
    {card.status !== 'active' && <span className="fo-card-state">{cardStatus(card)}</span>}
  </>;
  return onSelect
    ? <button type="button" className="fo-bank-card" data-status={card.status} aria-pressed={selected} onClick={onSelect}>{face}</button>
    : <div className="fo-bank-card" data-status={card.status}>{face}</div>;
}

type CardsResult = Loaded<{ cards: IssuingCard[]; transactions: CardTransaction[] }>;
function CardRail({ result, reload, configured, loadingStatus, canManage }: { result: CardsResult; reload: () => void; configured: boolean; loadingStatus: boolean; canManage: boolean }) {
  const [selected, setSelected] = useState<string>();
  const [open, setOpen] = useState<IssuingCard>();
  const ready = configured && result.state === 'ready' ? result.data : null;
  const cards = ready?.cards ?? [];
  const count = ready ? `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}` : null;
  const empty = (note: string, action?: JSX.Element) => <li><div className="fo-bank-card is-empty">
    <span className="fo-card-top"><img src="/flown-wordmark.png" alt="" className="fo-card-logo" /><Nfc aria-hidden="true" className="fo-card-nfc" /></span>
    <span className="fo-empty-copy"><strong>No cards issued yet</strong><span>Create a virtual card to manage company spending.</span></span>
    <span className="fo-empty-action">{action ?? <button type="button" className="fo-button fo-primary" disabled>Create card</button>}<small>{note}</small></span>
  </div></li>;
  return <section className="fo-cards" aria-labelledby="fo-cards-title">
    <header className="fo-section-head">
      <h2 id="fo-cards-title" className="fo-section-title">My cards{count && <span>{count}</span>}</h2>
      <FinanceLink href="/finance/cards" className="fo-link">Manage cards <ArrowRight aria-hidden="true" /></FinanceLink>
    </header>
    <ul className="fo-card-rail">
      {loadingStatus || (configured && result.state === 'loading') ? <li><div className="fo-bank-card is-loading" aria-busy="true"><span className="sr-only">Loading cards</span></div></li>
        : !configured ? empty('Connect Stripe to issue cards.')
          : result.state === 'error' ? empty(result.message, <button type="button" className="fo-button fo-on-dark" onClick={reload}>Try again</button>)
            : cards.length ? cards.map((card) => <li key={card.id}><BankCard card={card} selected={selected === card.id} onSelect={() => { setSelected(card.id); setOpen(card); }} /></li>)
              : empty(canManage ? 'Cards are issued in Stripe Issuing and appear here.' : 'Ask a Finance manager to issue a card.',
                canManage ? <a className="fo-button fo-primary" href={`${STRIPE}/issuing/cards`} target="_blank" rel="noreferrer">Create card <ArrowUpRight aria-hidden="true" /></a> : undefined)}
    </ul>
    {open && ready && <CardDetails card={open} purchases={ready.transactions.filter((row) => row.card === open.id)} onClose={() => setOpen(undefined)} />}
  </section>;
}

function CardDetails({ card, purchases, onClose }: { card: IssuingCard; purchases: CardTransaction[]; onClose: () => void }) {
  const facts: [string, string][] = [
    ['Cardholder', card.cardholder ?? 'Unassigned'], ['Card number', `•••• ${card.last4}`], ['Expires', expiry(card)],
    ['Type', card.type === 'virtual' ? 'Virtual' : 'Physical'], ...(card.brand ? [['Network', brandName(card.brand)] as [string, string]] : []),
    ['Spending limit', cardLimit(card)], ['Status', cardStatus(card)],
  ];
  return <FinanceDialog title={`Card ending ${card.last4}`} onClose={onClose}>
    <div className="fo-card-detail">
      <BankCard card={card} />
      <dl className="fo-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <h3>Recent purchases</h3>
      {purchases.length ? <ul className="fo-mini-list">{purchases.slice(0, 5).map((row) => <li key={row.id}>
        <span><strong>{row.merchant || 'Card purchase'}</strong><small>{row.category.replace(/_/g, ' ') || 'Purchase'} · {stripeDate(row.created)}</small></span>
        <strong>{signed(row.amount)}</strong>
      </li>)}</ul> : <p className="fo-muted">No recent purchases on this card.</p>}
      <footer><FinanceLink href="/finance/cards" className="fo-button">Freeze or manage card</FinanceLink>
        <button type="button" className="fo-button fo-primary" onClick={onClose}>Done</button></footer>
    </div>
  </FinanceDialog>;
}

const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
function niceMax(value: number) {
  if (value <= 0) return 100;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((multiple) => multiple * power >= value)!;
  return step * power;
}

type Feed = { state: 'loading' } | { state: 'error'; message: string; retry: () => void } | { state: 'blocked' } | { state: 'ready'; rows: Movement[]; partialPage: boolean };

function CashFlowPanel({ range, onRange, flow, feed, sourceLabel, recordsPartial }: { range: OverviewRange; onRange: (range: OverviewRange) => void; flow: Flow | null; feed: Feed; sourceLabel: string; recordsPartial: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const buckets = flow?.buckets ?? [];
  const max = niceMax(Math.max(0, ...buckets.flatMap(({ income, expenses }) => [income, expenses])));
  const width = 600;
  const height = 200;
  const x = (index: number) => buckets.length < 2 ? width / 2 : index / (buckets.length - 1) * width;
  const y = (cents: number) => height - cents / max * height;
  const line = (key: 'income' | 'expenses') => buckets.map((bucket, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(bucket[key]).toFixed(1)}`).join(' ');
  const area = (key: 'income' | 'expenses') => `${line(key)} L${x(buckets.length - 1).toFixed(1)},${height} L${x(0).toFixed(1)},${height} Z`;
  const labelEvery = Math.ceil(buckets.length / 6);
  // Evenly spaced axis labels that never crowd the last one; alternate labels are dropped on phones.
  const ticks = buckets.map((_, index) => index).filter((index) => index === buckets.length - 1 || (index % labelEvery === 0 && buckets.length - 1 - index >= labelEvery / 2))
    .map((index, order, all) => ({ index, minor: index !== buckets.length - 1 && order % 2 === 1 && all.length > 3 }));
  const empty = flow && flow.settled === 0;
  const onKey = (event: KeyboardEvent) => {
    if (!buckets.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = active ?? buckets.length - 1;
    setActive(event.key === 'Home' ? 0 : event.key === 'End' ? buckets.length - 1 : Math.min(buckets.length - 1, Math.max(0, current + (event.key === 'ArrowRight' ? 1 : -1))));
  };
  const point = active !== null ? buckets[active] : null;
  const metric = (label: string, value: string, tone?: string) => <div><dt>{label}</dt><dd data-tone={tone}>{value}</dd></div>;
  const notes = [
    flow?.coveredFrom && `Covers ${dateLabel(flow.coveredFrom, fullDate)} onward — Stripe returns the latest ${STRIPE_TRANSACTION_PAGE} transactions.`,
    flow?.unknown && `${flow.unknown} ${flow.unknown === 1 ? 'transaction has' : 'transactions have'} no amount and ${flow.unknown === 1 ? 'isn’t' : 'aren’t'} counted.`,
    flow?.undated && `${flow.undated} ${flow.undated === 1 ? 'record has' : 'records have'} no date and can’t be placed in a range.`,
    recordsPartial && 'Only records you can access are included.',
  ].filter(Boolean);
  return <section className="fo-panel fo-flow" aria-labelledby="fo-flow-title">
    <header className="fo-flow-head">
      <div><h2 id="fo-flow-title" className="fo-section-title">Cash flow</h2><p>Money received and spent over time.</p></div>
      <div className="fo-segments" role="group" aria-label="Cash flow range">
        {Object.entries(overviewRanges).map(([value, label]) => <button key={value} type="button" aria-pressed={range === value} onClick={() => { setActive(null); onRange(value as OverviewRange); }}>{label}</button>)}
      </div>
    </header>
    <dl className="fo-summary">
      {metric('Total income', flow ? usd(flow.income) : '—', flow && flow.income > 0 ? 'in' : undefined)}
      {metric('Total expenses', flow ? usd(flow.expenses) : '—')}
      {metric('Net cash flow', flow ? signed(flow.net) : '—', flow ? flow.net > 0 ? 'in' : flow.net < 0 ? 'out' : undefined : undefined)}
    </dl>
    <div className="fo-legend" aria-hidden="true"><span data-series="income">Income</span><span data-series="expenses">Expenses</span><small>{sourceLabel}</small></div>
    {feed.state === 'error' ? <LoadError message={feed.message} onRetry={feed.retry} />
      : feed.state === 'blocked' ? <div className="fo-chart-empty"><strong>No financial records available</strong><span>Your account can’t open the records cash flow is built from.</span></div>
        : !flow ? <div className="fo-chart is-loading" aria-busy="true"><span className="sr-only">Loading cash flow</span></div>
          : empty ? <div className="fo-chart-empty"><strong>No financial activity yet</strong><span>Recorded income and expenses will appear here.</span></div>
            : <div className="fo-chart" tabIndex={0} onKeyDown={onKey} onMouseLeave={() => setActive(null)} onBlur={() => setActive(null)}
              aria-label={`Cash flow, ${overviewRanges[range]}. Use arrow keys to read each period.`}>
              <div className="fo-chart-scale" aria-hidden="true"><span>{compact.format(max / 100)}</span><span>{compact.format(max / 200)}</span><span>$0</span></div>
              <div className="fo-chart-plot">
                <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  {[0, height / 2, height].map((value) => <line key={value} className="fo-grid-line" x1="0" x2={width} y1={value} y2={value} />)}
                  <path className="fo-area" data-series="income" d={area('income')} />
                  <path className="fo-area" data-series="expenses" d={area('expenses')} />
                  <path className="fo-line" data-series="income" d={line('income')} />
                  <path className="fo-line" data-series="expenses" d={line('expenses')} />
                  {active !== null && <line className="fo-guide" x1={x(active)} x2={x(active)} y1="0" y2={height} />}
                  {buckets.map((_, index) => <rect key={index} x={x(index) - width / buckets.length / 2} width={width / buckets.length} y="0" height={height} fill="transparent" onMouseEnter={() => setActive(index)} />)}
                </svg>
                {point && <div className="fo-tooltip" style={{ left: `${x(active!) / width * 100}%` }} role="status">
                  <strong>{point.start === point.end ? dateLabel(point.start) : `${dateLabel(point.start)} – ${dateLabel(point.end)}`}</strong>
                  <span data-series="income">Income {usd(point.income)}</span><span data-series="expenses">Expenses {usd(point.expenses)}</span>
                </div>}
              </div>
              <div className="fo-chart-axis" aria-hidden="true">{ticks.map(({ index, minor }) => <span key={buckets[index].start} data-minor={minor || undefined} style={{ left: `${x(index) / width * 100}%` }}>{buckets[index].label}</span>)}</div>
              <table className="sr-only"><caption>Cash flow by period</caption><thead><tr><th scope="col">Period</th><th scope="col">Income</th><th scope="col">Expenses</th></tr></thead>
                <tbody>{buckets.map((bucket) => <tr key={bucket.start}><th scope="row">{bucket.label}</th><td>{usd(bucket.income)}</td><td>{usd(bucket.expenses)}</td></tr>)}</tbody></table>
            </div>}
    {notes.length > 0 && <ul className="fo-notes">{notes.map((note) => <li key={String(note)}>{note}</li>)}</ul>}
  </section>;
}

function RecentTransactions({ feed, sourceLabel }: { feed: Feed; sourceLabel: string }) {
  const [detail, setDetail] = useState<Movement>();
  const rows = useMemo(() => feed.state === 'ready' ? [...feed.rows].sort(newestFirst).slice(0, 6) : [], [feed]);
  const row = (item: Movement) => {
    const Icon = item.refund ? RotateCcw : item.cents === null ? CircleDollarSign : item.cents > 0 ? ArrowDownLeft : ArrowUpRight;
    const direction = item.refund ? 'refund' : item.cents === null ? undefined : item.cents > 0 ? 'in' : 'out';
    const content = <>
      <span className="fo-txn-icon" data-direction={direction}><Icon aria-hidden="true" /></span>
      <span className="fo-txn-main"><strong>{item.title}</strong><small>{item.refund ? 'Refund · ' : ''}{item.category} · {dateLabel(item.date)}</small></span>
      <span className="fo-txn-side">
        <strong data-direction={direction}>{signed(item.cents)}</strong>
        {item.status === 'pending' ? <span className="fo-badge" data-tone="warn">Pending</span>
          : item.status === 'failed' ? <span className="fo-badge" data-tone="bad">Failed</span>
            : <small>{item.refund ? 'Refunded' : 'Completed'}</small>}
      </span>
    </>;
    return <li key={item.id}>{item.href
      ? <FinanceLink href={item.href} className="fo-txn">{content}</FinanceLink>
      : <button type="button" className="fo-txn" onClick={() => setDetail(item)}>{content}</button>}</li>;
  };
  return <section className="fo-panel fo-txns" aria-labelledby="fo-txns-title">
    <header className="fo-section-head">
      <h2 id="fo-txns-title" className="fo-section-title">Recent transactions</h2>
      <FinanceLink href="/finance/activity" className="fo-link">View all <ArrowRight aria-hidden="true" /></FinanceLink>
    </header>
    <p className="fo-source">{sourceLabel}</p>
    {feed.state === 'error' ? <LoadError message={feed.message} onRetry={feed.retry} />
      : feed.state === 'loading' ? <ul className="fo-txn-list" aria-busy="true">{[0, 1, 2, 3].map((index) => <li key={index}><span className="fo-txn is-loading" /></li>)}</ul>
        : feed.state === 'blocked' ? <p className="fo-txn-empty">Your account can’t open the records transactions come from.</p>
          : rows.length ? <ul className="fo-txn-list">{rows.map(row)}</ul>
            : <p className="fo-txn-empty"><Landmark aria-hidden="true" /><span><strong>No transactions yet</strong>Money in and out will be listed here.</span></p>}
    {detail && <FinanceDialog title={detail.title} onClose={() => setDetail(undefined)}>
      <dl className="fo-facts">{([
        ['Amount', signed(detail.cents)], ['Type', detail.refund ? `Refund · ${detail.category}` : detail.category], ['Date', dateLabel(detail.date, fullDate)],
        ['Status', detail.status === 'completed' ? 'Completed' : detail.status === 'pending' ? 'Pending' : 'Failed or voided'], ['Source', 'Stripe Treasury'], ['Reference', detail.id],
      ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <footer><a className="fo-button" href={`${STRIPE}/treasury`} target="_blank" rel="noreferrer">Open in Stripe <ArrowUpRight aria-hidden="true" /></a>
        <button type="button" className="fo-button fo-primary" onClick={() => setDetail(undefined)}>Done</button></footer>
    </FinanceDialog>}
  </section>;
}

function Funding({ sources, paths }: { sources: Sources; paths: string[] }) {
  const showGrants = paths.includes(grantPath);
  const donationsHref = paths.includes(giftPath) ? '/finance/donations' : null;
  if (!showGrants && !donationsHref) return null;
  const totals = fundingTotals(sources);
  const amount = (ready: boolean, total: { cents: number; count: number; unknown: number }) => !ready ? '—' : total.unknown ? '—' : usd(total.cents);
  const note = (ready: boolean, state: unknown, total: { count: number; unknown: number }, noun: string) => state === 'loading' ? 'Loading…'
    : !ready ? 'Records unavailable' : total.unknown ? `${total.unknown} ${total.unknown === 1 ? 'receipt is' : 'receipts are'} missing an amount`
      : `${total.count} ${total.count === 1 ? noun : `${noun}s`} received`;
  const grantsReady = Array.isArray(sources.payments) && Array.isArray(sources.grants);
  const giftsReady = Array.isArray(sources.gifts);
  return <section className="fo-funding" aria-labelledby="fo-funding-title">
    <header className="fo-section-head">
      <h2 id="fo-funding-title" className="fo-section-title">Funding</h2>
      <p>Money actually received, all time. Awards and pledges count once the money arrives.</p>
    </header>
    <ul>
      {showGrants && <li><FinanceLink href={grantPath} className="fo-funding-link">
        <span className="fo-funding-icon"><HandCoins aria-hidden="true" /></span>
        <span><small>Received from grants</small><strong>{amount(grantsReady, totals.grants)}</strong>
          <small>{note(grantsReady, sources.payments, totals.grants, 'payment')}{totals.activeGrants !== null ? ` · ${totals.activeGrants} active ${totals.activeGrants === 1 ? 'grant' : 'grants'}` : ''}</small></span>
        <ArrowRight aria-hidden="true" className="fo-funding-go" /><span className="sr-only">Open grants</span>
      </FinanceLink></li>}
      {donationsHref && <li><FinanceLink href={donationsHref} className="fo-funding-link">
        <span className="fo-funding-icon"><Heart aria-hidden="true" /></span>
        <span><small>Cash donations received</small><strong>{amount(giftsReady, totals.gifts)}</strong>
          <small>{note(giftsReady, sources.gifts, totals.gifts, 'gift')}</small></span>
        <ArrowRight aria-hidden="true" className="fo-funding-go" /><span className="sr-only">Open donations</span>
      </FinanceLink></li>}
    </ul>
  </section>;
}
