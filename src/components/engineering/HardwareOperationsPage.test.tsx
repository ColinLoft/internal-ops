// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type MockWrite = { table: string; action: string; payload: Record<string, unknown>; id?: string };
const mock = vi.hoisted(() => ({
  inventory: [] as Record<string, unknown>[],
  flights: [] as Record<string, unknown>[],
  writes: [] as MockWrite[],
}));

vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentUser: { id: 'staff-1' } }),
}));
vi.mock('../../lib/useAppAccess', () => ({
  useAppAccess: () => ({ level: 2, loaded: true, error: '', retry: vi.fn() }),
}));
vi.mock('../../hooks/useLiveRefresh', () => ({
  useLiveRefresh: (load: () => Promise<void>) => {
    React.useEffect(() => { void load(); }, [load]);
  },
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      let action = 'select';
      let filter: [string, string] | null = null;
      let payload: Record<string, unknown> | null = null;
      let updateId: string | undefined;
      const builder = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        eq: (field: string, value: string) => {
          filter = [field, value];
          if (action === 'update') updateId = value;
          return builder;
        },
        insert: (values: Record<string, unknown>) => {
          action = 'insert';
          payload = values;
          mock.writes.push({ table, action, payload: values });
          const rows = table === 'hardware_inventory_items' ? mock.inventory : mock.flights;
          rows.push({ id: `new-${rows.length + 1}`, ...values });
          return builder;
        },
        update: (values: Record<string, unknown>) => {
          action = 'update';
          payload = values;
          return builder;
        },
        then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) => {
          if (action === 'update' && payload) {
            mock.writes.push({ table, action, payload, id: updateId });
            const rows = table === 'hardware_inventory_items' ? mock.inventory : mock.flights;
            const target = rows.find((row) => row.id === updateId);
            if (target) Object.assign(target, payload);
          }
          const source = table === 'hardware_inventory_items' ? mock.inventory : mock.flights;
          const data = filter ? source.filter((row) => row[filter![0]] === filter![1]) : source;
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  },
}));

import { HardwareOperationsPage } from './HardwareOperationsPage';

let container: HTMLDivElement;
let root: Root;
const renderPage = async (section: string) => {
  await act(async () => root.render(<HardwareOperationsPage section={section} />));
  await act(async () => { await Promise.resolve(); });
};
const click = async (label: string) => {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
};
const setValue = async (selector: string, value: string) => {
  const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector);
  expect(element).not.toBeNull();
  await act(async () => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element!.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};
const setChecked = async (selector: string, checked: boolean) => {
  const element = container.querySelector<HTMLInputElement>(selector);
  expect(element).not.toBeNull();
  if (element!.checked !== checked) await act(async () => { element!.click(); });
};
const submit = async () => {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
};
const airframe = (id: string, name: string) => ({
  id, name, category: 'airframe', quantity: 1, unit: 'each', location: 'Workshop',
  allocation_type: null, allocation_label: null, notes: '', created_by: 'staff-1',
  updated_by: null, created_at: '2026-11-28T12:00:00Z', updated_at: '2026-11-28T12:00:00Z',
});

describe('hardware operations', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.inventory = [];
    mock.flights = [];
    mock.writes = [];
    window.history.replaceState({}, '', '/engineering/hardware/inventory');
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('creates inventory items with fractional quantity and filters the list', async () => {
    await renderPage('inventory');
    await click('Add item');
    await setValue('input[name="name"]', 'PETG filament');
    await setValue('select[name="category"]', 'filament');
    await setValue('input[name="quantity"]', '2.5');
    await setValue('input[name="unit"]', 'kg');
    await setValue('input[name="location"]', 'Shelf 2');
    await submit();
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'hardware_inventory_items',
      action: 'insert',
      payload: expect.objectContaining({ name: 'PETG filament', category: 'filament', quantity: 2.5, unit: 'kg', location: 'Shelf 2' }),
    }));

    await setValue('input[name="inventory_search"]', 'unavailable');
    expect(container.textContent).toContain('No matching items');
  });

  it('updates an inventory quantity without deleting the item', async () => {
    mock.inventory = [airframe('airframe-1', 'Scout')];
    await renderPage('inventory');
    await click('Edit');
    await setValue('input[name="quantity"]', '3');
    await submit();
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'hardware_inventory_items',
      action: 'update',
      id: 'airframe-1',
      payload: expect.objectContaining({ quantity: 3 }),
    }));
    expect(mock.inventory).toHaveLength(1);
  });

  it('shows a global flight log, filters by airframe, and highlights incidents', async () => {
    mock.inventory = [airframe('airframe-1', 'Scout'), airframe('airframe-2', 'Mapper')];
    mock.flights = [
      { id: 'flight-1', airframe_id: 'airframe-1', flight_date: '2026-11-28', pilot: 'A. Pilot', location: 'Field', duration_minutes: 25, purpose: 'Range test', outcome: 'Nominal', incident_flag: false },
      { id: 'flight-2', airframe_id: 'airframe-2', flight_date: '2026-11-27', pilot: 'B. Pilot', location: 'Shop', duration_minutes: 35, purpose: 'Payload test', outcome: 'Propeller damage', incident_flag: true },
    ];
    await renderPage('flights');
    const table = container.querySelector('table[aria-label="Flight and test log"]')!;
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect([...table.querySelectorAll('tbody tr')].find((row) => row.textContent?.includes('Mapper'))?.className).toContain('bg-rose-500/10');
    await setValue('select[name="airframe_filter"]', 'airframe-1');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(table.textContent).toContain('Scout');
  });

  it('logs a flight against an airframe with an incident flag', async () => {
    mock.inventory = [airframe('airframe-1', 'Scout')];
    await renderPage('flights');
    await click('Log a flight');
    await setValue('select[name="airframe_id"]', 'airframe-1');
    await setValue('input[name="pilot"]', 'A. Pilot');
    await setValue('input[name="location"]', 'Test range');
    await setValue('input[name="duration_minutes"]', '35');
    await setValue('textarea[name="purpose"]', 'Payload test');
    await setValue('textarea[name="outcome"]', 'Returned with a damaged propeller');
    await setChecked('input[name="incident_flag"]', true);
    await submit();
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'hardware_flight_logs',
      action: 'insert',
      payload: expect.objectContaining({
        airframe_id: 'airframe-1', pilot: 'A. Pilot', duration_minutes: 35, incident_flag: true,
      }),
    }));
  });

  it('opens the flight form from the command-bar route and clears only its action flag', async () => {
    window.history.replaceState({}, '', '/engineering/hardware/flights?newFlight=1&source=command');
    await renderPage('flights');
    expect(container.querySelector('[role="dialog"][aria-label="Log a flight"]')).not.toBeNull();
    expect(window.location.search).toBe('?source=command');
  });
});
