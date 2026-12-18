import { describe, expect, it } from 'vitest';
import { describeAudit, mergeActivity, relativeTime, taskEvents } from './makeActivity';
import { NAV, PAGES, VIEWS, pretty, toneOf } from './makeModel';
import { statusPatch } from './MakeTasks';

describe('make activity', () => {
  const row = (extra: Record<string, unknown>) => ({ id: 1, occurred_at: '2026-12-01T10:00:00Z', actor_id: 'u1', record_id: 'r1', label: 'WO-0040', ...extra });

  it('describes status changes only from what the stored rows prove', () => {
    expect(describeAudit(row({ source: 'make_work_orders', action: 'update', before_row: { status: 'open' }, after_row: { status: 'blocked' } })))
      .toMatchObject({ verb: 'moved', subject: 'work order WO-0040', detail: 'to Blocked', tone: 'bad', href: '/make/work-orders/r1' });
    expect(describeAudit(row({ source: 'make_inspections', action: 'update', before_row: { status: 'scheduled' }, after_row: { status: 'failed' } })))
      .toMatchObject({ verb: 'completed', detail: 'Failed', tone: 'bad' });
    expect(describeAudit(row({ source: 'make_design_revisions', action: 'update', before_row: { state: 'draft' }, after_row: { state: 'submitted' } })))
      .toMatchObject({ verb: 'submitted', detail: 'for approval' });
    expect(describeAudit(row({ source: 'make_work_orders', action: 'update', before_row: { status: 'open', notes: 'a' }, after_row: { status: 'open', notes: 'b' } })).verb).toBe('updated');
  });

  it('never links deleted records and words inserts by source', () => {
    expect(describeAudit(row({ source: 'make_ncrs', action: 'delete' }))).toMatchObject({ verb: 'deleted', href: null });
    expect(describeAudit(row({ source: 'make_ncrs', action: 'insert', after_row: {} }))).toMatchObject({ verb: 'opened', tone: 'bad' });
    expect(describeAudit(row({ source: 'make_test_results', action: 'insert', after_row: { outcome: 'pass' } }))).toMatchObject({ subject: 'test result', tone: 'good' });
  });

  it('merges newest first and drops undated events', () => {
    const tasks = taskEvents([{ id: 't1', title: 'Fit check', completed_at: '2026-12-02T00:00:00Z' }, { id: 't2', title: 'Open', completed_at: null }]);
    expect(tasks).toHaveLength(1);
    const merged = mergeActivity([describeAudit(row({ source: 'make_ncrs', action: 'delete' }))], tasks, [{ ...tasks[0], key: 'x', at: '' }]);
    expect(merged.map(event => event.key)).toEqual(['tt1', 'a1']);
    expect(relativeTime('2026-12-01T10:00:00Z', Date.parse('2026-12-01T10:00:20Z'))).toBe('just now');
  });
});

describe('make model', () => {
  it('treats "open" as bad only for nonconformance reports', () => {
    expect(toneOf('open', 'ncrs')).not.toBe(toneOf('open', 'work-orders'));
    expect(toneOf('open', 'work-orders')).toBe('info');
    expect(pretty('in_progress')).toBe('In progress');
  });

  it('keeps removed pages unrouted and field links out of the page index', () => {
    for (const key of ['electrical', 'standards', 'software', 'releases', 'changes']) expect(VIEWS[key]).toBeUndefined();
    expect(VIEWS.prototypes?.whereIn).toBeDefined();
    expect(VIEWS['field-work-orders']?.whereIn).toBeDefined();
    const external = NAV.flatMap(group => group.items).filter(item => item.external).map(item => item.key);
    expect(external.length).toBeGreaterThan(0);
    expect(PAGES.some(([key]) => external.includes(key))).toBe(false);
  });
});

describe('task status patch', () => {
  it('stamps completion and clears it when reopened', () => {
    expect(statusPatch('completed')).toMatchObject({ status: 'completed', progress: 100 });
    expect(statusPatch('completed').completed_at).toEqual(expect.any(String));
    const reopened = statusPatch('in_progress');
    expect(reopened.completed_at).toBeNull();
    expect(reopened).not.toHaveProperty('progress');
  });
});
