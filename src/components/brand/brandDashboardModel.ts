import { PLATFORM, latestMetrics, type Account, type Campaign, type Delivery, type Media, type Metric, type Platform, type Post } from './brandModel';

/* Everything the Brand dashboard shows is computed here from the synced tables. A figure no platform reported is
   `null` (shown as "Not available"), never 0. */

export type RangeKey = '7' | '30' | '90' | 'year' | 'custom';
export const RANGE_LABEL: Record<RangeKey, string> = { '7': 'Last 7 days', '30': 'Last 30 days', '90': 'Last 90 days', year: 'This year', custom: 'Custom range' };
export type Range = { start: number; end: number; previous: { start: number; end: number }; comparison: string };

const DAY = 86400000;
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const parseDay = (value: string) => { const [y, m, d] = value.split('-').map(Number); return y && m && d ? new Date(y, m - 1, d).getTime() : NaN; };

export function rangeFor(key: RangeKey, custom: { from: string; to: string } = { from: '', to: '' }, now = new Date()): Range | null {
  let start: number, end = now.getTime();
  if (key === 'year') start = new Date(now.getFullYear(), 0, 1).getTime();
  else if (key === 'custom') {
    start = parseDay(custom.from);
    end = parseDay(custom.to) + DAY - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  } else start = midnight(now) - (Number(key) - 1) * DAY;
  const span = end - start;
  return { start, end, previous: { start: start - span - 1, end: start - 1 },
    comparison: key === '7' || key === '30' || key === '90' ? `vs previous ${key} days` : 'vs previous period' };
}

const within = (value: string | null | undefined, from: number, to: number) => { const time = value ? Date.parse(value) : NaN; return time >= from && time <= to; };
const published = (rows: Delivery[], from: number, to: number) => rows.filter((row) => row.status === 'published' && within(row.completed_at, from, to));
const REACH_KEYS = ['reach', 'impressions', 'views'] as const;
const ENGAGEMENT_KEYS = ['likes', 'comments', 'shares', 'saves'] as const;

function postTotals(rows: Delivery[], postMetrics: Map<string, Metric>) {
  let reach = 0, reachPosts = 0, engagement = 0, engagementPosts = 0, pairedReach = 0, pairedEngagement = 0;
  for (const row of rows) {
    const values = postMetrics.get(row.id)?.values;
    if (!values) continue;
    const seen = REACH_KEYS.map((key) => values[key]).find((value) => typeof value === 'number');
    const interactions = ENGAGEMENT_KEYS.filter((key) => typeof values[key] === 'number');
    const total = interactions.reduce((sum, key) => sum + values[key], 0);
    if (seen !== undefined) { reach += seen; reachPosts += 1; }
    if (interactions.length) { engagement += total; engagementPosts += 1; }
    if (seen !== undefined && interactions.length) { pairedReach += seen; pairedEngagement += total; }
  }
  return {
    reach: reachPosts ? reach : null, reachPosts,
    engagement: engagementPosts ? engagement : null, engagementPosts,
    rate: pairedReach > 0 ? pairedEngagement / pairedReach : null,
  };
}

const audienceKey = (account: Account) => (account.provider === 'youtube' ? 'subscribers' : 'followers');

/** Net follower change per account between the last reading at or before the range start (or the first inside it) and the last reading in it. */
function audience(accounts: Account[], metrics: Metric[], from: number, to: number) {
  let growth = 0, measured = 0, total = 0, counted = 0;
  for (const account of accounts.filter((row) => row.status === 'connected')) {
    const key = audienceKey(account);
    const readings = metrics.filter((row) => row.account_id === account.id && row.delivery_id === null && typeof row.values[key] === 'number')
      .map((row) => ({ at: Date.parse(row.observed_at), value: row.values[key] })).filter((row) => row.at <= to).sort((a, b) => a.at - b.at);
    if (!readings.length) continue;
    const last = readings[readings.length - 1];
    total += last.value; counted += 1;
    const before = readings.filter((row) => row.at <= from);
    const base = before.length ? before[before.length - 1] : readings.find((row) => row.at >= from);
    if (base && base !== last && last.at >= from) { growth += last.value - base.value; measured += 1; }
  }
  return { growth: measured ? growth : null, measured, total: counted ? total : null, counted };
}

export function performance(range: Range, deliveries: Delivery[], metrics: Metric[], accounts: Account[]) {
  const postMetrics = latestMetrics(metrics, true);
  const current = published(deliveries, range.start, range.end), previous = published(deliveries, range.previous.start, range.previous.end);
  const now = postTotals(current, postMetrics), before = postTotals(previous, postMetrics);
  return {
    published: current.length, publishedBefore: previous.length,
    ...now, reachBefore: before.reach, engagementBefore: before.engagement,
    ...audience(accounts, metrics, range.start, range.end),
  };
}

export type Bucket = { start: number; end: number; label: string; published: number; scheduled: number; failed: number; future: boolean; today: boolean };
const dayLabel = (time: number) => new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Daily (or weekly, for 90 days) published and scheduled deliveries, with the next week of scheduled posts. */
export function activitySeries(deliveries: Delivery[], days: 7 | 30 | 90, now = new Date()): Bucket[] {
  const today = midnight(now);
  const weekly = days === 90;
  const step = weekly ? 7 * DAY : DAY;
  const first = weekly ? today - ((new Date(today).getDay() + 6) % 7) * DAY - 12 * step : today - (days - 1) * DAY;
  const count = weekly ? 14 : days + 7;
  const buckets: Bucket[] = Array.from({ length: count }, (_, index) => {
    const start = new Date(first); start.setDate(start.getDate() + index * (weekly ? 7 : 1));
    const from = start.getTime(), end = new Date(start); end.setDate(end.getDate() + (weekly ? 7 : 1));
    return { start: from, end: end.getTime() - 1, label: weekly ? `Week of ${dayLabel(from)}` : dayLabel(from), published: 0, scheduled: 0, failed: 0,
      future: from > today, today: today >= from && today <= end.getTime() - 1 };
  });
  const place = (value: string | null, field: 'published' | 'scheduled' | 'failed') => {
    const time = value ? Date.parse(value) : NaN;
    const bucket = buckets.find((row) => time >= row.start && time <= row.end);
    if (bucket) bucket[field] += 1;
  };
  for (const row of deliveries) {
    if (row.status === 'published') place(row.completed_at, 'published');
    else if (row.status === 'queued' || row.status === 'sending') place(row.scheduled_at, 'scheduled');
    else if (row.status === 'failed') place(row.completed_at ?? row.scheduled_at, 'failed');
  }
  return buckets;
}

export type Upcoming = { key: string; postId: string; title: string; when: string; hasTime: boolean; status: 'Scheduled' | 'Sending' | 'Draft'; providers: Platform[]; mediaId: string | null };

export function upcomingPosts(posts: Post[], deliveries: Delivery[], accounts: Account[], now = new Date(), limit = 5): Upcoming[] {
  const provider = (id: string) => accounts.find((row) => row.id === id)?.provider;
  const groups = new Map<string, Upcoming>();
  for (const row of deliveries.filter((item) => item.status === 'queued' || item.status === 'sending')) {
    const post = posts.find((item) => item.id === row.post_id);
    const key = `${row.post_id}:${row.scheduled_at}`;
    const entry = groups.get(key) ?? { key, postId: row.post_id, title: post?.title || row.title || 'Untitled post', when: row.scheduled_at, hasTime: true,
      status: 'Scheduled' as const, providers: [], mediaId: post?.media_id ?? row.media_id ?? null };
    if (row.status === 'sending') entry.status = 'Sending';
    const platform = provider(row.account_id);
    if (platform && !entry.providers.includes(platform)) entry.providers.push(platform);
    groups.set(key, entry);
  }
  const today = midnight(now);
  const active = new Set(deliveries.filter((row) => row.status !== 'cancelled').map((row) => row.post_id));
  const drafts: Upcoming[] = posts.filter((post) => post.state === 'draft' && post.planned_date && parseDay(post.planned_date) >= today && !active.has(post.id))
    .map((post) => ({ key: post.id, postId: post.id, title: post.title || 'Untitled post', when: post.planned_date!, hasTime: false, status: 'Draft',
      providers: Object.keys(post.targets ?? {}).map(provider).filter((value): value is Platform => !!value), mediaId: post.media_id }));
  const at = (row: Upcoming) => (row.hasTime ? Date.parse(row.when) : parseDay(row.when));
  return [...groups.values(), ...drafts].sort((a, b) => at(a) - at(b)).slice(0, limit);
}

export type CampaignSummary = { campaign: Campaign; published: number; planned: number; progress: number | null; providers: Platform[]; imageId: string | null };

export function campaignSummaries(campaigns: Campaign[], posts: Post[], deliveries: Delivery[], accounts: Account[], media: Media[]): CampaignSummary[] {
  return campaigns.filter((row) => row.status === 'active').map((campaign) => {
    const ids = new Set(posts.filter((post) => post.campaign_id === campaign.id).map((post) => post.id));
    const rows = deliveries.filter((row) => ids.has(row.post_id) && row.status !== 'cancelled');
    const done = rows.filter((row) => row.status === 'published').length;
    const providers = [...new Set(rows.map((row) => accounts.find((account) => account.id === row.account_id)?.provider).filter((value): value is Platform => !!value))];
    const image = media.find((row) => row.campaign_id === campaign.id && row.mime.startsWith('image/'))
      ?? media.find((row) => row.mime.startsWith('image/') && posts.some((post) => ids.has(post.id) && post.media_id === row.id));
    return { campaign, published: done, planned: rows.length, progress: rows.length ? done / rows.length : null, providers, imageId: image?.id ?? null };
  });
}

export type ActivityKind = 'created' | 'scheduled' | 'published' | 'failed' | 'campaign' | 'disconnected' | 'expired';
export type Activity = { key: string; kind: ActivityKind; text: string; detail: string; at: string; href: string };

const names = (list: Platform[]) => list.map((key) => PLATFORM[key]).join(', ');

/** Recent events read from record timestamps. Brand has no separate activity log, so only facts a record proves are shown. */
export function recentActivity(posts: Post[], deliveries: Delivery[], campaigns: Campaign[], accounts: Account[], limit = 8): Activity[] {
  const title = (id: string) => posts.find((row) => row.id === id)?.title || 'Untitled post';
  const provider = (id: string) => accounts.find((row) => row.id === id)?.provider;
  const events: Activity[] = posts.filter((row) => row.state !== 'archived').map((row) => ({ key: `p${row.id}`, kind: 'created', at: row.created_at,
    text: `${row.state === 'idea' ? 'Idea added' : 'Draft created'}: ${row.title || 'Untitled post'}`, detail: '', href: `/brand/publishing/${row.id}` }));
  const grouped = new Map<string, { kind: ActivityKind; postId: string; at: string; providers: Platform[] }>();
  for (const row of deliveries) {
    const facts: [ActivityKind, string | null][] = [['scheduled', row.status === 'cancelled' ? null : row.approved_at ?? null]];
    if (row.status === 'published') facts.push(['published', row.completed_at]);
    if (row.status === 'failed') facts.push(['failed', row.completed_at]);
    for (const [kind, at] of facts) {
      if (!at) continue;
      const key = `${kind}:${row.post_id}:${at.slice(0, 16)}`;
      const entry = grouped.get(key) ?? { kind, postId: row.post_id, at, providers: [] };
      const platform = provider(row.account_id);
      if (platform && !entry.providers.includes(platform)) entry.providers.push(platform);
      grouped.set(key, entry);
    }
  }
  const verb: Partial<Record<ActivityKind, string>> = { scheduled: 'Approved and scheduled', published: 'Published', failed: 'Failed to publish' };
  for (const [key, row] of grouped) events.push({ key, kind: row.kind, at: row.at, text: `${verb[row.kind]}: ${title(row.postId)}`,
    detail: row.providers.length ? `${row.kind === 'failed' ? 'On' : 'To'} ${names(row.providers)}` : '', href: `/brand/publishing/${row.postId}` });
  for (const row of campaigns) events.push({ key: `c${row.id}`, kind: 'campaign', at: row.created_at ?? '',
    text: `Campaign created: ${row.name}`, detail: '', href: '/brand/campaigns' });
  // An account's updated_at also moves when its token refreshes, so only disconnections and expiries (which stop those updates) are dated from it.
  for (const row of accounts.filter((item) => item.status !== 'connected')) {
    const at = row.updated_at;
    if (at) events.push({ key: `a${row.id}`, kind: row.status === 'expired' ? 'expired' : 'disconnected', at,
      text: `${PLATFORM[row.provider]} ${row.status === 'expired' ? 'access expired' : 'account disconnected'}`, detail: row.handle ?? row.name, href: '/brand/accounts' });
  }
  return events.filter((row) => row.at && !Number.isNaN(Date.parse(row.at))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Per-platform account facts for the connection cards. */
export function accountFacts(accounts: Account[], deliveries: Delivery[], metrics: Metric[]) {
  return (Object.keys(PLATFORM) as Platform[]).map((platform) => {
    const rows = accounts.filter((row) => row.provider === platform);
    const account = rows.find((row) => row.status === 'connected') ?? rows.find((row) => row.status === 'expired') ?? null;
    const ids = new Set(rows.map((row) => row.id));
    const synced = metrics.filter((row) => ids.has(row.account_id)).map((row) => row.observed_at).sort().pop() ?? null;
    return { platform, account, others: Math.max(0, rows.filter((row) => row.status === 'connected').length - 1),
      published: account ? deliveries.filter((row) => ids.has(row.account_id) && row.status === 'published').length : null, synced };
  });
}

export function relativeTime(value: string, now = Date.now()) {
  const diff = now - Date.parse(value);
  const minutes = Math.round(diff / 60000);
  if (Math.abs(minutes) < 1) return 'just now';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return format.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return format.format(-hours, 'hour');
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 7) return format.format(-days, 'day');
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
