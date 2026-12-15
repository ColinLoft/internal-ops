import type { NotificationItem } from '../../types';

const groups = ['Today', 'Yesterday', 'This week', null, 'Date unavailable'] as const;
const fullTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const relativeTime = new Intl.RelativeTimeFormat(undefined, { style: 'short' });

export const notificationCategory = ({ type }: NotificationItem) =>
  type === 'message' || type === 'mention' || type === 'call' ? 'messages' : 'system';

export const isOverdueFollowUp = ({ type, title }: NotificationItem) =>
  type === 'system' && /^overdue follow[- ]up\b/i.test(title.trimStart());

export function notificationFeed(notifications: NotificationItem[], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const week = new Date(today);
  week.setDate(today.getDate() - (today.getDay() + 6) % 7);
  const buckets = groups.map((label) => ({ label, entries: [] as {
    item: NotificationItem; date?: Date; timestamp: string; fullTimestamp?: string;
  }[] }));
  const ordered = notifications.map((item) => ({
    item,
    time: item.createdAt ? Date.parse(item.createdAt) : NaN,
  })).sort((a, b) => (Number.isNaN(b.time) ? -Infinity : b.time) - (Number.isNaN(a.time) ? -Infinity : a.time));

  for (const { item, time } of ordered.slice(0, 20)) {
    if (Number.isNaN(time)) {
      buckets[4].entries.push({ item, timestamp: item.timestamp });
      continue;
    }
    const index = time >= +today ? 0 : time >= +yesterday ? 1 : time >= +week ? 2 : 3;
    const date = new Date(time);
    const fullTimestamp = fullTime.format(date);
    const minutes = Math.floor((+now - time) / 60_000);
    const timestamp = minutes < 0 || minutes >= 1440 ? fullTimestamp
      : minutes === 0 ? 'Just now'
      : minutes < 60 ? relativeTime.format(-minutes, 'minute')
      : relativeTime.format(-Math.floor(minutes / 60), 'hour');
    buckets[index].entries.push({ item, date, timestamp, fullTimestamp });
  }
  return buckets.filter(({ entries }) => entries.length > 0);
}
