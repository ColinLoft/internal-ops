// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataTable } from './DataTable';

type Row = { id: string; name: string; count: number };
const columns = [
  { id: 'name', label: 'Name', cell: (row: Row) => row.name, sortValue: (row: Row) => row.name },
  { id: 'count', label: 'Count', cell: (row: Row) => row.count, sortValue: (row: Row) => row.count, defaultHidden: true },
];
const rows: Row[] = [{ id: '2', name: 'Bravo', count: 2 }, { id: '1', name: 'Alpha', count: 1 }];

describe('DataTable', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('sorts rows and exposes the active sort accessibly', async () => {
    await act(async () => root.render(<DataTable rows={rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Test rows" initialSort={{ id: 'name', direction: 'asc' }} />));
    const body = container.querySelector('tbody')!;
    expect(body.textContent?.indexOf('Alpha')).toBeLessThan(body.textContent?.indexOf('Bravo') ?? 0);
    expect(container.querySelector('th[aria-sort="ascending"]')?.textContent).toContain('Name');

    await act(async () => container.querySelector<HTMLButtonElement>('th button')!.click());
    expect(body.textContent?.indexOf('Bravo')).toBeLessThan(body.textContent?.indexOf('Alpha') ?? 0);
    expect(container.querySelector('th[aria-sort="descending"]')?.textContent).toContain('Name');
  });

  it('allows optional columns to be shown without hiding the final visible column', async () => {
    await act(async () => root.render(<DataTable rows={rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Test rows" />));
    expect(container.querySelectorAll('thead th')).toHaveLength(1);
    const details = container.querySelector('details')!;
    await act(async () => details.querySelector('summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const countToggle = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((input) => input.parentElement?.textContent?.includes('Count'))!;
    await act(async () => countToggle.click());
    expect(container.querySelectorAll('thead th')).toHaveLength(2);
    const nameToggle = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((input) => input.parentElement?.textContent?.includes('Name'))!;
    expect(nameToggle.disabled).toBe(false);
    await act(async () => nameToggle.click());
    expect(container.querySelectorAll('thead th')).toHaveLength(1);
    expect([...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((input) => input.parentElement?.textContent?.includes('Count'))?.disabled).toBe(true);
  });
});
