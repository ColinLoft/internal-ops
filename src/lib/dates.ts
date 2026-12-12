const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** One date style everywhere: "Nov 16", with the year only when it is not this year. */
export const shortDate = (value: string | null | undefined, now = new Date()) => {
  if (!value) return '';
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
};

export const relativeDays = (value: string, now = new Date()) => {
  const days = Math.round((new Date(`${value.slice(0, 10)}T12:00:00`).getTime() - new Date(`${localDay(now)}T12:00:00`).getTime()) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days < 0 ? `${-days} days ago` : `in ${days} days`;
};

/** "Nov 16 · 25 days ago" */
export const dateWithRelative = (value: string | null | undefined, now = new Date()) => (value ? `${shortDate(value, now)} · ${relativeDays(value, now)}` : '');
