import { describe, expect, it } from 'vitest';
import type { NotificationItem } from '../../types';
import { isOverdueFollowUp, notificationFeed } from './notificationFeed';

const item = (id: string, date?: Date): NotificationItem => ({
  id, createdAt: date?.toISOString(), title: id, description: '',
  type: 'task', timestamp: '', isRead: false, linkTab: 'programs',
});

describe('notification feed', () => {
  const now = new Date(2026, 11, 17, 12);

  it('sorts by time and groups by local calendar day without guessing missing dates', () => {
    const groups = notificationFeed([
      item('older', new Date(2026, 11, 13, 23, 59)),
      item('morning', new Date(2026, 11, 17, 8)),
      item('unknown'),
      item('yesterday', new Date(2026, 11, 16, 23, 55)),
      item('week', new Date(2026, 11, 14)),
      item('newest', new Date(2026, 11, 17, 11, 58)),
    ], now);

    expect(groups.map(({ label, entries }) => [label, entries.map(({ item }) => item.id)])).toEqual([
      ['Today', ['newest', 'morning']], ['Yesterday', ['yesterday']], ['This week', ['week']],
      [null, ['older']], ['Date unavailable', ['unknown']],
    ]);
    expect(groups[0].entries[0].timestamp).not.toBe(groups[0].entries[0].fullTimestamp);
    expect(groups[3].entries[0].timestamp).toBe(groups[3].entries[0].fullTimestamp);
  });

  it('only treats explicitly overdue system follow-ups as alerts', () => {
    const followUp = { ...item('reminder'), title: 'Overdue follow-up: grant application' };
    expect(isOverdueFollowUp({ ...followUp, type: 'system' })).toBe(true);
    expect(isOverdueFollowUp({ ...followUp, type: 'message' })).toBe(false);
    expect(isOverdueFollowUp({ ...followUp, type: 'system', title: 'Follow-up due tomorrow' })).toBe(false);
  });

  it('keeps older loaded items accessible in the popup', () => {
    const notifications = Array.from({ length: 25 }, (_, index) => item(String(index), new Date(2026, 11, 17, 8, index)));
    const entries = notificationFeed(notifications, now).flatMap(({ entries }) => entries);
    expect(entries).toHaveLength(25);
    expect(entries[entries.length - 1]?.item.id).toBe('0');
  });
});
