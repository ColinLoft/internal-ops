import { describe, expect, it } from 'vitest';
import { complianceCalendarEntries } from './complianceEvents';

describe('compliance calendar entries', () => {
  it('combines live grant-report deadlines with compliance records and derives overdue state', () => {
    const entries = complianceCalendarEntries([
      { id: 'renewal-1', title: 'Insurance renewal', deadline_type: 'renewal', due_date: '2026-11-25', notes: '', status: 'open' },
      { id: 'event-1', title: 'Completed event filing', deadline_type: 'event', due_date: '2026-11-28', notes: 'Filed', status: 'completed' },
    ], [
      { id: 'report-1', grant_id: 'grant-1', title: 'Quarterly report', due_date: '2026-11-26', status: 'upcoming' },
      { id: 'report-2', grant_id: 'grant-2', title: 'Missing due date', due_date: null, status: 'upcoming' },
    ], '2026-11-27');

    expect(entries).toHaveLength(3);
    expect(entries.map((entry) => [entry.title, entry.deadlineType, entry.deadlineStatus, entry.isAllDay])).toEqual([
      ['Insurance renewal', 'renewal', 'overdue', true],
      ['Completed event filing', 'event', 'completed', true],
      ['Quarterly report', 'grant_report', 'overdue', true],
    ]);
    expect(entries[2]).toMatchObject({ grantReportId: 'report-1', grantId: 'grant-1' });
  });
});
