import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, CalendarDays, CircleAlert, CircleCheck, Eye, FileText, Film, Heart, Megaphone, PenLine,
  Plus, Send, Settings2, Sparkles, TriangleAlert, Unplug, UserPlus, type LucideIcon,
} from 'lucide-react';
import { BrandLink, mediaUrl, startConnection, type List } from './brandData';
import { PlatformMark } from './brandIcons';
import { PLATFORM, brandHref, type Account, type Campaign, type Configuration, type Delivery, type Media, type Metric, type Platform, type Post } from './brandModel';
import {
  RANGE_LABEL, accountFacts, activitySeries, campaignSummaries, performance, rangeFor, recentActivity, relativeTime, upcomingPosts,
  type ActivityKind, type Bucket, type RangeKey,
} from './brandDashboardModel';
import './brandDashboard.css';

type Props = {
  accounts: List<Account>; campaigns: List<Campaign>; posts: List<Post>; deliveries: List<Delivery>; media: List<Media>; metrics: List<Metric>;
  configuration?: Configuration; configError: string; admin: boolean;
};

const RANGE_KEY = 'flown.brand.dashboard.range';
const PLATFORM_USE: Record<Platform, string> = { x: 'Posts and links', youtube: 'Videos', linkedin: 'Company page updates', instagram: 'Feed images' };
const RANGES = Object.keys(RANGE_LABEL) as RangeKey[];
const number = (value: number) => value.toLocaleString();
const compact = (value: number) => Intl.NumberFormat(undefined, { notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value);

export function BrandDashboard(props: Props) {
  const { accounts, campaigns, posts, deliveries, media, metrics } = props;
  const [rangeKey, setRangeKey] = useState<RangeKey>(() => {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(RANGE_KEY);
    return RANGES.includes(saved as RangeKey) && saved !== 'custom' ? saved as RangeKey : '30';
  });
  const [custom, setCustom] = useState({ from: '', to: '' });
  const chooseRange = (key: RangeKey) => { setRangeKey(key); if (key !== 'custom') try { localStorage.setItem(RANGE_KEY, key); } catch { /* storage is optional */ } };
  const range = useMemo(() => rangeFor(rangeKey, custom), [rangeKey, custom]);

  return <div className="brd">
    <header className="brd-head">
      <div><h1>Dashboard</h1><p>Your social publishing, audience activity, and brand performance at a glance.</p></div>
      <div className="brd-head-actions">
        <label className="brd-range"><CalendarDays aria-hidden /><span className="brd-sr">Date range</span>
          <select value={rangeKey} onChange={(event) => chooseRange(event.target.value as RangeKey)}>{RANGES.map((key) => <option key={key} value={key}>{RANGE_LABEL[key]}</option>)}</select></label>
        {rangeKey === 'custom' && <div className="brd-custom">
          <label><span className="brd-sr">From</span><input type="date" value={custom.from} max={custom.to || undefined} onChange={(event) => setCustom((value) => ({ ...value, from: event.target.value }))} /></label>
          <span aria-hidden>–</span>
          <label><span className="brd-sr">To</span><input type="date" value={custom.to} min={custom.from || undefined} onChange={(event) => setCustom((value) => ({ ...value, to: event.target.value }))} /></label>
        </div>}
        <BrandLink primary className="brd-create" href={brandHref('publishing', 'new')}><Plus aria-hidden />Create post</BrandLink>
      </div>
    </header>

    <ConnectedAccounts {...props} />
    <Performance range={range} accounts={accounts} deliveries={deliveries} metrics={metrics} />

    <div className="brd-split">
      <PublishingActivity deliveries={deliveries} />
      <UpcomingPosts posts={posts} deliveries={deliveries} accounts={accounts} media={media} />
    </div>
    <div className="brd-split">
      <ActiveCampaigns campaigns={campaigns} posts={posts} deliveries={deliveries} accounts={accounts} media={media} />
      <RecentActivity posts={posts} deliveries={deliveries} campaigns={campaigns} accounts={accounts} />
    </div>
  </div>;
}

function SectionHead({ id, title, description, children }: { id: string; title: string; description?: string; children?: ReactNode }) {
  return <header className="brd-section-head"><div><h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div>{children}</header>;
}

function Quiet({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="brd-quiet"><span className="brd-quiet-icon"><Icon aria-hidden /></span><div><strong>{title}</strong><p>{children}</p>{action}</div></div>;
}

const Skeleton = ({ lines = 3 }: { lines?: number }) => <div className="brd-skeleton" aria-hidden>{Array.from({ length: lines }, (_, index) => <span key={index} />)}</div>;
const LoadError = ({ message }: { message: string }) => <p className="brd-load-error" role="alert"><CircleAlert aria-hidden />{message}</p>;

/* Connected accounts ------------------------------------------------------------------------------------------- */

function ConnectedAccounts({ accounts, deliveries, metrics, configuration, configError, admin }: Props) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const facts = useMemo(() => accountFacts(accounts.rows, deliveries.rows, metrics.rows), [accounts.rows, deliveries.rows, metrics.rows]);
  const connect = async (platform: Platform) => {
    setBusy(platform); setError('');
    try { await startConnection(platform); } catch (failure) { setError(failure instanceof Error ? failure.message : 'The connection could not be started.'); setBusy(''); }
  };
  return <section className="brd-section" aria-labelledby="brd-accounts">
    <SectionHead id="brd-accounts" title="Connected accounts" description="Manage your connected social platforms and publishing channels.">
      <BrandLink className="brd-more" href={brandHref('accounts')}>Manage accounts<ArrowRight aria-hidden /></BrandLink>
    </SectionHead>
    {error && <LoadError message={error} />}
    {accounts.error ? <LoadError message={`Accounts could not be loaded: ${accounts.error}`} />
      : <div className="brd-accounts">{facts.map((fact) => accounts.loading
        ? <div key={fact.platform} className="brd-account" data-state="loading"><Skeleton lines={3} /></div>
        : <AccountCard key={fact.platform} fact={fact} configuration={configuration} configError={configError} admin={admin} busy={busy === fact.platform} onConnect={() => void connect(fact.platform)} />)}</div>}
  </section>;
}

function AccountCard({ fact, configuration, configError, admin, busy, onConnect }: {
  fact: ReturnType<typeof accountFacts>[number]; configuration?: Configuration; configError: string; admin: boolean; busy: boolean; onConnect: () => void;
}) {
  const { platform, account, others, published, synced } = fact;
  const state = !account ? 'off' : account.status === 'expired' ? 'expired' : 'on';
  const name = PLATFORM[platform];
  const configured = configuration?.providers[platform];
  let action: ReactNode = null, help = '';
  if (state !== 'on') {
    if (configError) help = 'Connection status is unavailable.';
    else if (!configuration) help = 'Checking setup…';
    else if (!configured) help = 'The developer app isn’t set up yet.';
    else if (!admin) help = 'A workspace admin connects accounts.';
    if (configuration && !configured && admin) action = <BrandLink className="brd-button" href={brandHref('integrations')}>Set up</BrandLink>;
    else if (configured && admin) action = <button type="button" className={state === 'expired' ? 'brd-button brd-button-primary' : 'brd-button'} disabled={busy} onClick={onConnect}>{busy ? 'Opening…' : state === 'expired' ? 'Reconnect' : 'Connect'}</button>;
    else if (!configError && configuration) action = <BrandLink className="brd-button" href={brandHref('accounts')}>View</BrandLink>;
  }
  return <article className="brd-account" data-state={state} aria-label={`${name}: ${state === 'on' ? 'connected' : state === 'expired' ? 'access expired' : 'not connected'}`}>
    <div className="brd-account-top">
      <span className="brd-mark" data-platform={platform}><PlatformMark platform={platform} size={20} /></span>
      <div className="brd-account-id"><strong>{name}</strong><small>{account ? account.handle || account.name : PLATFORM_USE[platform]}</small></div>
      {state === 'on' && <BrandLink className="brd-icon-link" href={brandHref('accounts')} label={`Manage ${name} account`}><Settings2 aria-hidden /></BrandLink>}
    </div>
    {state === 'off' ? <p className="brd-account-help">{help || `Publish to ${name} from Brand.`}</p>
      : <dl className="brd-account-facts">
        <div><dt>Published via Brand</dt><dd>{published === null ? '—' : number(published)}</dd></div>
        <div><dt>Last synced</dt><dd>{synced ? relativeTime(synced) : 'Not yet'}</dd></div>
      </dl>}
    <footer className="brd-account-foot">
      <span className="brd-status" data-tone={state === 'on' ? 'good' : state === 'expired' ? 'warn' : undefined}><i aria-hidden />
        {state === 'on' ? `Connected${others ? ` · +${others} more` : ''}` : state === 'expired' ? 'Access expired' : 'Not connected'}</span>
      {state === 'expired' && help && <small>{help}</small>}
      {action}
    </footer>
  </article>;
}

/* Performance ------------------------------------------------------------------------------------------------- */

function Performance({ range, accounts, deliveries, metrics }: { range: ReturnType<typeof rangeFor>; accounts: List<Account>; deliveries: List<Delivery>; metrics: List<Metric> }) {
  const loading = accounts.loading || deliveries.loading || metrics.loading;
  const failed = accounts.error || deliveries.error || metrics.error;
  const stats = useMemo(() => range ? performance(range, deliveries.rows, metrics.rows, accounts.rows) : null, [range, deliveries.rows, metrics.rows, accounts.rows]);
  const spark = useMemo(() => range ? dailyPublished(deliveries.rows, range.start, range.end) : [], [range, deliveries.rows]);
  const noAccounts = !accounts.rows.some((row) => row.status === 'connected');
  let body: ReactNode;
  if (loading) body = <div className="brd-metrics">{[0, 1, 2, 3].map((key) => <div key={key} className="brd-metric"><Skeleton lines={3} /></div>)}</div>;
  else if (failed) body = <LoadError message={`Performance data could not be loaded: ${failed}`} />;
  else if (!range || !stats) body = <p className="brd-note">Choose a start and end date to see performance for a custom range.</p>;
  else if (noAccounts && !stats.published) body = <div className="brd-card brd-notice"><Quiet icon={Sparkles} title="Analytics start when an account is connected">
    Published posts, reach, engagement and audience growth are read from each platform after it’s connected and synced.</Quiet>
    <BrandLink className="brd-button" href={brandHref('accounts')}>Connect an account</BrandLink></div>;
  else {
    const publishedDelta = stats.published - stats.publishedBefore;
    body = <div className="brd-metrics">
      <Metric icon={Send} label="Total published" value={number(stats.published)}
        trend={stats.published || stats.publishedBefore ? { delta: publishedDelta, text: `${publishedDelta > 0 ? '+' : ''}${publishedDelta}` } : undefined}
        note={stats.published || stats.publishedBefore ? range.comparison : 'Nothing published in this period'} spark={spark} />
      <Metric icon={Eye} label="Total reach" value={stats.reach === null ? null : compact(stats.reach)} trend={percentTrend(stats.reach, stats.reachBefore)}
        note={stats.reach === null ? stats.published ? 'Platforms haven’t reported views or impressions for these posts' : 'No published posts to measure'
          : `Views and impressions · ${stats.reachPosts} of ${stats.published} posts reporting`} />
      <Metric icon={Heart} label="Engagement" value={stats.engagement === null ? null : compact(stats.engagement)} trend={percentTrend(stats.engagement, stats.engagementBefore)}
        note={stats.engagement === null ? stats.published ? 'No likes, comments or shares reported yet' : 'No published posts to measure'
          : stats.rate !== null ? `${(stats.rate * 100).toFixed(1)}% of reach · likes, comments, shares` : 'Likes, comments and shares'} />
      <Metric icon={UserPlus} label="Audience growth" value={stats.growth === null ? null : `${stats.growth > 0 ? '+' : ''}${number(stats.growth)}`}
        tone={stats.growth === null || stats.growth === 0 ? undefined : stats.growth > 0 ? 'good' : 'bad'}
        note={stats.growth !== null ? `${number(stats.total ?? 0)} followers now across ${stats.measured} ${stats.measured === 1 ? 'account' : 'accounts'}`
          : stats.total !== null ? `${number(stats.total)} followers now · two syncs in range are needed to measure growth` : 'No follower counts synced yet'} />
    </div>;
  }
  return <section className="brd-section" aria-labelledby="brd-performance">
    <SectionHead id="brd-performance" title="Performance overview" description="Track how your content is performing across connected platforms." />
    {body}
  </section>;
}

function percentTrend(now: number | null, before: number | null) {
  if (now === null || before === null || before <= 0) return undefined;
  const change = (now - before) / before;
  return { delta: change, text: `${change > 0 ? '+' : ''}${Math.round(change * 100)}%` };
}

function dailyPublished(rows: Delivery[], start: number, end: number) {
  const days = Math.max(1, Math.ceil((end - start) / 86400000));
  const width = days > 90 ? 7 : 1;
  const points = Array.from({ length: Math.ceil(days / width) }, () => 0);
  for (const row of rows) {
    const time = row.status === 'published' && row.completed_at ? Date.parse(row.completed_at) : NaN;
    if (time >= start && time <= end) points[Math.min(points.length - 1, Math.floor((time - start) / 86400000 / width))] += 1;
  }
  return points;
}

function Metric({ icon: Icon, label, value, note, trend, tone, spark }: {
  icon: LucideIcon; label: string; value: string | null; note: string; trend?: { delta: number; text: string }; tone?: 'good' | 'bad'; spark?: number[];
}) {
  const direction = trend ? trend.delta > 0 ? 'up' : trend.delta < 0 ? 'down' : 'flat' : undefined;
  return <div className="brd-metric">
    <span className="brd-metric-label"><Icon aria-hidden />{label}</span>
    <div className="brd-metric-value">
      {value === null ? <strong className="brd-unavailable">Not available</strong> : <strong data-tone={tone}>{value}</strong>}
      {trend && <span className="brd-trend" data-direction={direction}>{direction === 'up' ? <ArrowUpRight aria-hidden /> : direction === 'down' ? <ArrowDownRight aria-hidden /> : null}{trend.text}</span>}
    </div>
    <small>{note}</small>
    {spark && spark.some(Boolean) && <Sparkline points={spark} />}
  </div>;
}

function Sparkline({ points }: { points: number[] }) {
  const max = Math.max(...points, 1);
  const step = points.length > 1 ? 100 / (points.length - 1) : 100;
  const line = points.map((value, index) => `${(index * step).toFixed(2)},${(26 - (value / max) * 22).toFixed(2)}`).join(' ');
  return <svg className="brd-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden><polyline points={line} vectorEffect="non-scaling-stroke" /></svg>;
}

/* Publishing activity ----------------------------------------------------------------------------------------- */

const CHART_DAYS = [7, 30, 90] as const;
const shortDay = (time: number) => new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function PublishingActivity({ deliveries }: { deliveries: List<Delivery> }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [active, setActive] = useState<number | null>(null);
  const buckets = useMemo(() => activitySeries(deliveries.rows, days), [deliveries.rows, days]);
  const totals = buckets.reduce((sum, row) => ({ published: sum.published + row.published, scheduled: sum.scheduled + row.scheduled, failed: sum.failed + row.failed }), { published: 0, scheduled: 0, failed: 0 });
  const peak = Math.max(...buckets.map((row) => Math.max(row.published, row.scheduled)), 0);
  const max = peak <= 4 ? Math.max(peak, 2) : Math.ceil(peak / 4) * 4;
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, index) => index) : [0, max / 4, max / 2, (max * 3) / 4, max];
  const every = Math.ceil(buckets.length / 6);
  const todayIndex = buckets.findIndex((row) => row.today);
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    setActive((value) => Math.max(0, Math.min(buckets.length - 1, (value ?? buckets.findIndex((row) => row.today)) + (event.key === 'ArrowRight' ? 1 : -1))));
  };
  const empty = !totals.published && !totals.scheduled && !totals.failed;
  const scope = days === 90 ? 'the last 13 weeks and this week' : `the last ${days} days and next 7`;
  return <section className="brd-card brd-chart-card" aria-labelledby="brd-activity">
    <SectionHead id="brd-activity" title="Publishing activity" description="An overview of your publishing activity over time.">
      <div className="brd-segmented" role="group" aria-label="Chart period">{CHART_DAYS.map((value) => <button key={value} type="button" aria-pressed={days === value} onClick={() => { setDays(value); setActive(null); }}>{value}d</button>)}</div>
    </SectionHead>
    {deliveries.loading ? <div className="brd-chart-skeleton" aria-hidden /> : deliveries.error ? <LoadError message={`Publishing activity could not be loaded: ${deliveries.error}`} />
      : empty ? <Quiet icon={CalendarClock} title="No publishing activity yet" action={<BrandLink className="brd-button" href={brandHref('publishing', 'new')}><Plus aria-hidden />Create post</BrandLink>}>
        Published and scheduled posts from {scope} appear here.</Quiet>
      : <>
        <div className="brd-legend"><span data-series="published"><i aria-hidden />Published <b>{totals.published}</b></span><span data-series="scheduled"><i aria-hidden />Scheduled <b>{totals.scheduled}</b></span>
          {totals.failed > 0 && <span data-series="failed"><i aria-hidden />Failed <b>{totals.failed}</b></span>}</div>
        <div className="brd-chart" tabIndex={0} role="img" onKeyDown={keys} onBlur={() => setActive(null)}
          aria-label={`${totals.published} published and ${totals.scheduled} scheduled over ${scope}. Use the arrow keys to read each ${days === 90 ? 'week' : 'day'}.`}>
          <div className="brd-chart-y" aria-hidden>{ticks.map((tick) => <span key={tick} style={{ bottom: `${(tick / max) * 100}%` }}>{tick}</span>)}</div>
          <div className="brd-chart-plot" onMouseLeave={() => setActive(null)}>
            {ticks.map((tick) => <i key={tick} className="brd-grid" style={{ bottom: `${(tick / max) * 100}%` }} aria-hidden />)}
            <div className="brd-cols">{buckets.map((row, index) => <div key={row.start} className="brd-col" data-future={row.future || undefined} data-today={row.today || undefined}
              data-active={active === index || undefined} onMouseEnter={() => setActive(index)}>
              <span className="brd-bar" data-series="published" style={{ height: `${(row.published / max) * 100}%` }} />
              <span className="brd-bar" data-series="scheduled" style={{ height: `${(row.scheduled / max) * 100}%` }} />
            </div>)}</div>
            {active !== null && buckets[active] && <Tooltip row={buckets[active]} left={((active + 0.5) / buckets.length) * 100} />}
          </div>
          <div className="brd-chart-x" aria-hidden>{buckets.map((row, index) => row.today || (index % every === 0 && Math.abs(index - todayIndex) >= Math.ceil(every / 2) + 1)
            ? <span key={row.start} data-today={row.today || undefined} style={{ left: `${((index + 0.5) / buckets.length) * 100}%` }}>{row.today ? days === 90 ? 'This week' : 'Today' : shortDay(row.start)}</span> : null)}</div>
        </div>
      </>}
  </section>;
}

function Tooltip({ row, left }: { row: Bucket; left: number }) {
  return <div className="brd-tip" style={{ left: `clamp(70px, ${left}%, calc(100% - 70px))` }} role="status">
    <strong>{row.label}</strong>
    <span data-series="published"><i aria-hidden />Published<b>{row.published}</b></span>
    <span data-series="scheduled"><i aria-hidden />Scheduled<b>{row.scheduled}</b></span>
    {row.failed > 0 && <span data-series="failed"><i aria-hidden />Failed<b>{row.failed}</b></span>}
  </div>;
}

/* Upcoming posts ---------------------------------------------------------------------------------------------- */

const urlCache = new Map<string, Promise<string>>();
function Thumb({ media, fallback: Fallback = FileText }: { media?: Media; fallback?: LucideIcon }) {
  const [url, setUrl] = useState('');
  const image = media?.mime.startsWith('image/') ? media : undefined;
  useEffect(() => {
    if (!image) return;
    let active = true;
    if (!urlCache.has(image.storage_path)) urlCache.set(image.storage_path, mediaUrl(image.storage_path));
    urlCache.get(image.storage_path)!.then((value) => { if (active) setUrl(value); }, () => urlCache.delete(image.storage_path));
    return () => { active = false; };
  }, [image]);
  const Icon = media?.mime.startsWith('video/') ? Film : Fallback;
  return <span className="brd-thumb">{url ? <img src={url} alt="" /> : <Icon aria-hidden />}</span>;
}

const whenText = (value: string, hasTime: boolean) => {
  const date = hasTime ? new Date(value) : new Date(`${value}T12:00:00`);
  const day = date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return hasTime ? `${day} · ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : `${day} · No time set`;
};

function UpcomingPosts({ posts, deliveries, accounts, media }: { posts: List<Post>; deliveries: List<Delivery>; accounts: List<Account>; media: List<Media> }) {
  const rows = useMemo(() => upcomingPosts(posts.rows, deliveries.rows, accounts.rows), [posts.rows, deliveries.rows, accounts.rows]);
  const loading = posts.loading || deliveries.loading;
  const failed = posts.error || deliveries.error;
  return <section className="brd-card" aria-labelledby="brd-upcoming">
    <SectionHead id="brd-upcoming" title="Upcoming posts" description="See what’s scheduled to publish next.">
      <BrandLink className="brd-more" href={brandHref('calendar')}>View publishing calendar<ArrowRight aria-hidden /></BrandLink>
    </SectionHead>
    {loading ? <Skeleton lines={4} /> : failed ? <LoadError message={`Upcoming posts could not be loaded: ${failed}`} />
      : !rows.length ? <Quiet icon={CalendarClock} title="No upcoming posts" action={<BrandLink className="brd-button" href={brandHref('publishing', 'new')}><Plus aria-hidden />Create post</BrandLink>}>
        Create and schedule your next social media update.</Quiet>
      : <ul className="brd-list">{rows.map((row) => <li key={row.key}><BrandLink className="brd-upcoming" href={brandHref('publishing', row.postId)}>
        <Thumb media={media.rows.find((item) => item.id === row.mediaId)} />
        <span className="brd-row-main"><strong>{row.title}</strong><small>{whenText(row.when, row.hasTime)}</small></span>
        <span className="brd-row-end">
          <span className="brd-marks">{row.providers.map((platform) => <span key={platform} className="brd-mark-sm" title={PLATFORM[platform]}><PlatformMark platform={platform} size={13} /></span>)}</span>
          <span className="brd-pill" data-status={row.status.toLowerCase()}>{row.status}</span>
        </span>
      </BrandLink></li>)}</ul>}
  </section>;
}

/* Campaigns --------------------------------------------------------------------------------------------------- */

const dateRange = (from: string | null, to: string | null) => {
  const format = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (from && to) return `${format(from)} – ${format(to)}`;
  if (from) return `From ${format(from)} · no end date`;
  if (to) return `Until ${format(to)}`;
  return 'No dates set';
};

function ActiveCampaigns({ campaigns, posts, deliveries, accounts, media }: { campaigns: List<Campaign>; posts: List<Post>; deliveries: List<Delivery>; accounts: List<Account>; media: List<Media> }) {
  const rows = useMemo(() => campaignSummaries(campaigns.rows, posts.rows, deliveries.rows, accounts.rows, media.rows), [campaigns.rows, posts.rows, deliveries.rows, accounts.rows, media.rows]);
  const shown = rows.slice(0, 4);
  return <section className="brd-card" aria-labelledby="brd-campaigns">
    <SectionHead id="brd-campaigns" title="Active campaigns" description={rows.length ? `${rows.length} running now` : undefined}>
      <div className="brd-head-links">
        <BrandLink className="brd-more" href={brandHref('campaigns')}>View all campaigns<ArrowRight aria-hidden /></BrandLink>
        {rows.length > 0 && <BrandLink className="brd-button brd-button-sm" href={`${brandHref('campaigns')}?new`}><Plus aria-hidden />Create campaign</BrandLink>}
      </div>
    </SectionHead>
    {campaigns.loading ? <Skeleton lines={4} /> : campaigns.error ? <LoadError message={`Campaigns could not be loaded: ${campaigns.error}`} />
      : !rows.length ? <Quiet icon={Megaphone} title="No active campaigns" action={<BrandLink className="brd-button" href={`${brandHref('campaigns')}?new`}><Plus aria-hidden />Create campaign</BrandLink>}>
        Create a campaign to organize and coordinate your social publishing.</Quiet>
      : <ul className="brd-campaigns">{shown.map(({ campaign, published, planned, progress, providers, imageId }) => <li key={campaign.id}>
        <BrandLink className="brd-campaign" href={brandHref('campaigns')}>
          <div className="brd-campaign-top">
            <Thumb media={media.rows.find((item) => item.id === imageId)} fallback={Megaphone} />
            <span className="brd-row-main"><strong>{campaign.name}</strong><small>{dateRange(campaign.starts_on, campaign.ends_on)}</small></span>
            <span className="brd-pill" data-status="active">Active</span>
          </div>
          {campaign.objective && <p className="brd-campaign-objective">{campaign.objective}</p>}
          <div className="brd-campaign-progress">
            <span>{planned ? `${published} of ${planned} published` : 'No posts scheduled yet'}</span>
            <span className="brd-marks">{providers.map((platform) => <span key={platform} className="brd-mark-sm" title={PLATFORM[platform]}><PlatformMark platform={platform} size={13} /></span>)}</span>
          </div>
          {progress !== null && <span className="brd-progress" role="progressbar" aria-label={`${campaign.name} publishing progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><i style={{ width: `${progress * 100}%` }} /></span>}
        </BrandLink>
      </li>)}</ul>}
    {rows.length > shown.length && <BrandLink className="brd-more brd-more-foot" href={brandHref('campaigns')}>{rows.length - shown.length} more active<ArrowRight aria-hidden /></BrandLink>}
  </section>;
}

/* Recent activity --------------------------------------------------------------------------------------------- */

const ACTIVITY_ICON: Record<ActivityKind, LucideIcon> = { created: PenLine, scheduled: CalendarClock, published: CircleCheck, failed: TriangleAlert, campaign: Megaphone, disconnected: Unplug, expired: Unplug };
const ACTIVITY_TONE: Partial<Record<ActivityKind, string>> = { published: 'good', failed: 'bad', expired: 'warn', disconnected: 'warn', scheduled: 'info' };

function RecentActivity({ posts, deliveries, campaigns, accounts }: { posts: List<Post>; deliveries: List<Delivery>; campaigns: List<Campaign>; accounts: List<Account> }) {
  const rows = useMemo(() => recentActivity(posts.rows, deliveries.rows, campaigns.rows, accounts.rows, 7), [posts.rows, deliveries.rows, campaigns.rows, accounts.rows]);
  const loading = posts.loading || deliveries.loading || campaigns.loading;
  const failed = posts.error || deliveries.error || campaigns.error;
  return <section className="brd-card" aria-labelledby="brd-recent">
    <SectionHead id="brd-recent" title="Recent activity" />
    {loading ? <Skeleton lines={5} /> : failed ? <LoadError message={`Activity could not be loaded: ${failed}`} />
      : !rows.length ? <Quiet icon={Sparkles} title="No activity yet">Drafts, schedules, publishes and campaigns appear here as your team works.</Quiet>
      : <ol className="brd-timeline">{rows.map((row) => {
        const Icon = ACTIVITY_ICON[row.kind];
        return <li key={row.key}><BrandLink className="brd-event" href={row.href}>
          <span className="brd-event-icon" data-tone={ACTIVITY_TONE[row.kind]}><Icon aria-hidden /></span>
          <span className="brd-row-main"><strong>{row.text}</strong>{row.detail && <small>{row.detail}</small>}</span>
          <time dateTime={row.at} title={new Date(row.at).toLocaleString()}>{relativeTime(row.at)}</time>
        </BrandLink></li>;
      })}</ol>}
  </section>;
}
