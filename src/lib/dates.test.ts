import { describe, expect, it } from 'vitest';
import { dateWithRelative, shortDate } from './dates';

describe('dates', () => {
  const now = new Date('2026-12-11T21:00:00');
  it('uses one short style with the year only when it differs', () => {
    expect(shortDate('2026-11-16', now)).toBe('Nov 16');
    expect(shortDate('2025-11-16T08:00:00Z', now)).toBe('Nov 16, 2025');
    expect(shortDate(null, now)).toBe('');
  });
  it('adds relative text', () => {
    expect(dateWithRelative('2026-11-16', now)).toBe('Nov 16 · 25 days ago');
    expect(dateWithRelative('2026-12-12', now)).toBe('Dec 12 · tomorrow');
    expect(dateWithRelative('2026-12-18', now)).toBe('Dec 18 · in 7 days');
  });
});
