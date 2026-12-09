export type StockLevel = 'unknown' | 'out' | 'low' | 'in_stock';

export function stockLevel(quantity: number | null, reorderLevel: number | null): StockLevel {
  if (quantity === null) return 'unknown';
  if (quantity <= 0) return 'out';
  if (reorderLevel !== null && quantity <= reorderLevel) return 'low';
  return 'in_stock';
}

export function displayedQuantity(movements: { quantity_change: number }[]): number | null {
  if (movements.length === 0) return null;
  return movements.reduce((total, movement) => total + Number(movement.quantity_change), 0);
}

export function optionalHttpUrl(raw: string, field: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error();
    return url.toString();
  } catch {
    throw new Error(`${field} must be an HTTP or HTTPS URL.`);
  }
}
