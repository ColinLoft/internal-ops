import { describe, expect, it } from 'vitest';
import type { Account, Campaign, Delivery, Metric, Post } from './brandModel';
import { accountFacts, activitySeries, campaignSummaries, performance, rangeFor, recentActivity, upcomingPosts } from './brandDashboardModel';

const now = new Date(2026, 11, 16, 12);
const iso = (days: number, hour = 10) => new Date(2026, 11, 16 + days, hour).toISOString();
const account = (id: string, provider: Account['provider'], status: Account['status'] = 'connected'): Account => ({ id, provider, name: `${provider} account`, handle: `@flown_${provider}`, status, expires_at: null });
const delivery = (id: string, values: Partial<Delivery>): Delivery => ({ id, post_id: 'p1', account_id: 'a1', scheduled_at: iso(0), completed_at: null, status: 'queued', external_url: null, failure: null, result: null, ...values });
const post = (id: string, values: Partial<Post> = {}): Post => ({ id, title: `Post ${id}`, caption: '', topic: null, state: 'draft', campaign_id: null, media_id: null, targets: {}, planned_date: null, created_at: iso(-1), ...values });
const metric = (id: number, values: Partial<Metric>): Metric => ({ id, account_id: 'a1', delivery_id: null, observed_at: iso(0), values: {}, ...values });

describe('dashboard ranges', () => {
  it('covers whole days and compares with the same span just before', () => {
    const range = rangeFor('7', undefined, now)!;
    expect(new Date(range.start)).toEqual(new Date(2026, 11, 10));
    expect(range.previous.end).toBe(range.start - 1);
    expect(range.comparison).toBe('vs previous 7 days');
    expect(rangeFor('custom', { from: '2026-12-10', to: '2026-12-01' }, now)).toBeNull();
  });
});

describe('performance', () => {
  const accounts = [account('a1', 'x')];
  const range = rangeFor('30', undefined, now)!;

  it('keeps unreported reach, engagement and growth unknown rather than zero', () => {
    const stats = performance(range, [delivery('d1', { status: 'published', completed_at: iso(-2) })], [], accounts);
    expect(stats.published).toBe(1);
    expect(stats.reach).toBeNull();
    expect(stats.engagement).toBeNull();
    expect(stats.growth).toBeNull();
    expect(stats.total).toBeNull();
  });

  it('adds platform-reported figures and measures growth between two readings', () => {
    const rows = [delivery('d1', { status: 'published', completed_at: iso(-2) }), delivery('d2', { status: 'published', completed_at: iso(-40) })];
    const metrics = [
      metric(1, { delivery_id: 'd1', values: { impressions: 900, likes: 30, comments: 6, shares: 4 } }),
      metric(2, { observed_at: iso(-45), values: { followers: 1000 } }),
      metric(3, { observed_at: iso(-1), values: { followers: 1060 } }),
    ];
    const stats = performance(range, rows, metrics, accounts);
    expect(stats).toMatchObject({ published: 1, publishedBefore: 1, reach: 900, reachPosts: 1, engagement: 40, growth: 60, total: 1060, measured: 1 });
    expect(stats.rate).toBeCloseTo(40 / 900);
  });
});

describe('activity, upcoming posts and campaigns', () => {
  const accounts = [account('a1', 'x'), account('a2', 'linkedin')];

  it('buckets published and scheduled deliveries by day, including the week ahead', () => {
    const buckets = activitySeries([
      delivery('d1', { status: 'published', completed_at: iso(-1) }),
      delivery('d2', { status: 'queued', scheduled_at: iso(3) }),
      delivery('d3', { status: 'cancelled', scheduled_at: iso(3) }),
    ], 7, now);
    expect(buckets).toHaveLength(14);
    expect(buckets.find((row) => row.today)?.future).toBe(false);
    expect(buckets.reduce((sum, row) => sum + row.published, 0)).toBe(1);
    expect(buckets.filter((row) => row.scheduled).map((row) => row.future)).toEqual([true]);
  });

  it('groups a post scheduled to several accounts and adds future drafts without a schedule', () => {
    const rows = upcomingPosts(
      [post('p1', { title: 'Station update' }), post('p2', { title: 'Engineering notes', planned_date: '2026-12-19' }), post('p3', { planned_date: '2026-12-01' })],
      [delivery('d1', { scheduled_at: iso(2) }), delivery('d2', { account_id: 'a2', scheduled_at: iso(2) })], accounts, now);
    expect(rows.map((row) => [row.title, row.status, row.providers])).toEqual([['Station update', 'Scheduled', ['x', 'linkedin']], ['Engineering notes', 'Draft', []]]);
  });

  it('reports campaign progress only when posts are scheduled', () => {
    const campaigns: Campaign[] = [{ id: 'c1', name: 'Launch', objective: null, description: null, starts_on: null, ends_on: null, notes: null, status: 'active' },
      { id: 'c2', name: 'Quiet', objective: null, description: null, starts_on: null, ends_on: null, notes: null, status: 'active' },
      { id: 'c3', name: 'Done', objective: null, description: null, starts_on: null, ends_on: null, notes: null, status: 'complete' }];
    const summaries = campaignSummaries(campaigns, [post('p1', { campaign_id: 'c1' })],
      [delivery('d1', { status: 'published' }), delivery('d2', { account_id: 'a2' }), delivery('d3', { account_id: 'a2', status: 'cancelled' })], accounts, []);
    expect(summaries.map((row) => [row.campaign.name, row.published, row.planned, row.progress, row.providers])).toEqual([['Launch', 1, 2, 0.5, ['x', 'linkedin']], ['Quiet', 0, 0, null, []]]);
  });

  it('builds recent activity only from recorded timestamps', () => {
    const events = recentActivity([post('p1', { created_at: iso(-3) })],
      [delivery('d1', { approved_at: iso(-2), status: 'published', completed_at: iso(-1) }), delivery('d2', { account_id: 'a2', approved_at: iso(-2), status: 'published', completed_at: iso(-1, 11) })],
      [], [...accounts, { ...account('a3', 'youtube', 'disconnected'), updated_at: iso(0, 9) }, { ...account('a4', 'instagram'), updated_at: iso(0, 11) }]);
    expect(events.map((row) => row.text)).toEqual(['youtube account disconnected'.replace('youtube', 'YouTube'), 'Published: Post p1', 'Published: Post p1', 'Approved and scheduled: Post p1', 'Draft created: Post p1']);
    expect(events[3].detail).toBe('To X, LinkedIn');
  });

  it('summarises each platform without inventing counts for unconnected ones', () => {
    const facts = accountFacts([account('a1', 'x')], [delivery('d1', { status: 'published' })], [metric(1, { observed_at: iso(-1) })]);
    expect(facts.find((row) => row.platform === 'x')).toMatchObject({ published: 1, synced: iso(-1) });
    expect(facts.find((row) => row.platform === 'youtube')).toMatchObject({ account: null, published: null, synced: null });
  });
});
