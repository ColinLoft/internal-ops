import { describe, expect, it } from 'vitest';
import { grantGaps, grantsWithGaps } from './grantGaps';
import type { Grant } from './grantShared';

const grant = (values: Partial<Grant>) => ({ id: 'g', name: 'Grant', stage: 'awarded', grant_type: 'money', amount_awarded: null, amount_requested: null, in_kind_awarded: null, in_kind_requested: null, next_action: null, next_follow_up_at: null, ...values }) as Grant;

describe('grant gaps', () => {
  it('asks for the awarded amount on an award and treats a recorded zero as known', () => {
    expect(grantGaps(grant({}))).toEqual(['cash', 'next_action', 'next_date']);
    expect(grantGaps(grant({ amount_awarded: 0, next_action: 'Thank them', next_follow_up_at: '2026-12-20' }))).toEqual([]);
  });

  it('asks for in-kind, not cash, on a product grant and nothing on a closed one', () => {
    expect(grantGaps(grant({ grant_type: 'product', next_action: 'x', next_follow_up_at: '2026-12-20' }))).toEqual(['in_kind']);
    expect(grantGaps(grant({ stage: 'closed_out' }))).toEqual([]);
  });

  it('puts the emptiest grants first', () => {
    const rows = grantsWithGaps([grant({ id: 'a', name: 'A', next_action: 'x' }), grant({ id: 'b', name: 'B' })]);
    expect(rows.map((row) => row.grant.id)).toEqual(['b', 'a']);
  });
});
