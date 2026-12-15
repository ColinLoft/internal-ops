import type { CustomStatus } from '../types';

export const STATUS_CLEAR_OPTIONS = [
  { id: 'never', label: "Don't clear" },
  { id: 'hour', label: '1 hour' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
] as const;

export type StatusClearOption = typeof STATUS_CLEAR_OPTIONS[number]['id'];

export function readCustomStatus(value: unknown): CustomStatus | null {
  if (!value || typeof value !== 'object') return null;
  const { text, expiresAt } = value as Record<string, unknown>;
  if (typeof text !== 'string' || !text.trim()) return null;
  return { text: text.trim().slice(0, 100), expiresAt: typeof expiresAt === 'string' ? expiresAt : null };
}

/** The status to show right now, or null when none is set or it has expired. */
export function activeCustomStatus(status: CustomStatus | null | undefined, now = new Date()): CustomStatus | null {
  if (!status?.text) return null;
  if (status.expiresAt && new Date(status.expiresAt).getTime() <= now.getTime()) return null;
  return status;
}

export function statusExpiry(option: StatusClearOption, now = new Date()): string | null {
  if (option === 'never') return null;
  if (option === 'hour') return new Date(now.getTime() + 3_600_000).toISOString();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  // "This week" runs to the end of Sunday.
  if (option === 'week') end.setDate(end.getDate() + ((7 - end.getDay()) % 7));
  return end.toISOString();
}
