import { describe, expect, it } from 'vitest';
import { displayedQuantity, optionalHttpUrl, stockLevel } from './inventoryModel';

describe('inventory values', () => {
  it('keeps uncounted stock unknown instead of reporting zero', () => {
    expect(displayedQuantity([])).toBeNull();
    expect(stockLevel(null, 2)).toBe('unknown');
  });

  it('distinguishes a counted zero from low stock', () => {
    expect(displayedQuantity([{ quantity_change: 3 }, { quantity_change: -3 }])).toBe(0);
    expect(stockLevel(0, 2)).toBe('out');
    expect(stockLevel(1, 2)).toBe('low');
    expect(stockLevel(3, 2)).toBe('in_stock');
  });

  it('does not imply a reorder threshold when none is known', () => {
    expect(stockLevel(1, null)).toBe('in_stock');
  });

  it('only accepts safe web links for datasheets and supplier records', () => {
    expect(optionalHttpUrl('https://example.org/datasheet', 'Datasheet')).toBe('https://example.org/datasheet');
    expect(optionalHttpUrl('  ', 'Datasheet')).toBeNull();
    expect(() => optionalHttpUrl('javascript:alert(1)', 'Datasheet')).toThrow('HTTP or HTTPS');
  });
});
