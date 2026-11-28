import { describe, expect, it } from 'vitest';
import { taskCalendarEntries } from './taskEvents';

describe('taskCalendarEntries', () => {
  it('omits task deadlines with invalid or out-of-range dates', () => {
    const entries = taskCalendarEntries([
      { id: 'valid', title: 'Valid task', due_date: '2026-12-30', notes: null, assigned_ids: [], assignee_id: null },
      { id: 'invalid-year', title: 'Invalid year', due_date: '23131-12-30', notes: null, assigned_ids: [], assignee_id: null },
      { id: 'invalid-day', title: 'Invalid day', due_date: '2026-02-30', notes: null, assigned_ids: [], assignee_id: null },
    ]);

    expect(entries.map((entry) => entry.id)).toEqual(['task:valid']);
  });
});
