import { describe, expect, it } from 'vitest';
import { activeCustomStatus, readCustomStatus, statusExpiry } from './customStatus';

describe('custom status', () => {
  const now = new Date(2026, 11, 16, 10, 30); // Wednesday

  it('computes clear-after times', () => {
    expect(statusExpiry('never', now)).toBeNull();
    expect(new Date(statusExpiry('hour', now)!).getTime() - now.getTime()).toBe(3_600_000);
    const today = new Date(statusExpiry('today', now)!);
    expect([today.getDate(), today.getHours()]).toEqual([16, 23]);
    const week = new Date(statusExpiry('week', now)!);
    expect([week.getDay(), week.getDate()]).toEqual([0, 20]);
  });

  it('hides expired statuses and ignores malformed ones', () => {
    expect(activeCustomStatus({ text: 'Field test', expiresAt: new Date(now.getTime() - 1).toISOString() }, now)).toBeNull();
    expect(activeCustomStatus({ text: 'Field test', expiresAt: null }, now)?.text).toBe('Field test');
    expect(readCustomStatus({ text: '   ' })).toBeNull();
    expect(readCustomStatus('busy')).toBeNull();
  });
});
