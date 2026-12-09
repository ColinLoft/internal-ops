export function knownNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function sumKnownAmounts(values: unknown[]) {
  const numbers = values.map(knownNumber);
  const unknownCount = numbers.filter((number) => number === null).length;
  const knownTotal = numbers.reduce<number>((sum, number) => sum + (number ?? 0), 0);
  return { knownTotal, knownCount: numbers.length - unknownCount, unknownCount, total: unknownCount ? null : knownTotal };
}

export function formatMoney(value: unknown, currency = 'USD', maximumFractionDigits = 2): string {
  const amount = knownNumber(value);
  return amount === null ? 'Unknown' : new Intl.NumberFormat(undefined, {
    style: 'currency', currency, maximumFractionDigits,
  }).format(amount);
}
