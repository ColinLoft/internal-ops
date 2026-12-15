import { describe, expect, it } from 'vitest';
import { nextOccurrence, occurrenceDates, parseEmails, wallClock, zonedTimeToUtc } from './meetings';

describe('meetings', () => {
  it('converts a wall-clock time in another zone, across daylight saving', () => {
    expect(zonedTimeToUtc('2026-12-14', '15:00', 'America/Los_Angeles').toISOString()).toBe('2026-12-14T23:00:00.000Z');
    expect(zonedTimeToUtc('2026-07-01', '15:00', 'America/Los_Angeles').toISOString()).toBe('2026-07-01T22:00:00.000Z');
    expect(wallClock(new Date('2026-12-14T23:00:00Z'), 'Europe/London')).toEqual({ date: '2026-12-14', time: '23:00' });
  });

  it('lists occurrence dates for each repeat rule', () => {
    expect(occurrenceDates('2026-12-14', 'none', 5)).toEqual(['2026-12-14']);
    expect(occurrenceDates('2026-12-18', 'weekdays', 3)).toEqual(['2026-12-18', '2026-12-21', '2026-12-22']);
    expect(occurrenceDates('2026-12-14', 'weekly', 3)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
  });

  it('finds the occurrence in progress or next, and null once over', () => {
    const meeting = { startsAt: '2026-12-14T23:00:00Z', timeZone: 'America/Los_Angeles', recurrence: 'daily' as const, occurrences: 2, durationMinutes: 30 };
    expect(nextOccurrence(meeting, new Date('2026-12-14T23:10:00Z'))?.start.toISOString()).toBe('2026-12-14T23:00:00.000Z');
    expect(nextOccurrence(meeting, new Date('2026-12-14T23:30:00Z'))?.start.toISOString()).toBe('2026-12-15T23:00:00.000Z');
    expect(nextOccurrence(meeting, new Date('2026-12-16T00:00:00Z'))).toBeNull();
  });

  it('separates valid and invalid invitee emails', () => {
    expect(parseEmails('a@flown.org, B@x.io; nope a@flown.org')).toEqual({ valid: ['a@flown.org', 'b@x.io'], invalid: ['nope'] });
  });
});
