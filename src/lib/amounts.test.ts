import { describe, expect, it } from 'vitest';
import { formatMoney, knownNumber, sumKnownAmounts } from './amounts';

describe('known amounts', () => {
  it('keeps unknown, blank and invalid amounts distinct from verified zero', () => {
    for (const value of [null, undefined, '', ' ', 'not known', NaN, Infinity]) {
      expect(knownNumber(value)).toBeNull();
      expect(formatMoney(value)).toBe('Unknown');
    }
    expect(formatMoney(0)).toContain('$0.00');
    expect(knownNumber('0')).toBe(0);
  });

  it('does not turn incomplete totals into known amounts', () => {
    expect(sumKnownAmounts([125, null, '25'])).toEqual({ total: null, knownTotal: 150, knownCount: 2, unknownCount: 1 });
    expect(sumKnownAmounts([null, undefined])).toEqual({ total: null, knownTotal: 0, knownCount: 0, unknownCount: 2 });
    expect(sumKnownAmounts([])).toEqual({ total: 0, knownTotal: 0, knownCount: 0, unknownCount: 0 });
  });
});
