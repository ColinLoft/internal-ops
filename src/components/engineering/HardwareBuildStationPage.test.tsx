// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type MockWrite = { table: string; action: string; payload: Record<string, unknown>; id?: string };
const mock = vi.hoisted(() => ({
  stations: [] as Record<string, unknown>[],
  airframes: [] as Record<string, unknown>[],
  buildLogs: [] as Record<string, unknown>[],
  writes: [] as MockWrite[],
  uploads: [] as { path: string; contentType: string }[],
  removals: [] as string[][],
  insertErrors: {} as Record<string, string>,
  removeError: '',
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
      let filters: [string, string][] = [];
      let payload: Record<string, unknown> | null = null;
      let updateId: string | undefined;
      const builder = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        eq: (field: string, value: string) => {
          filters = [...filters, [field, value]];
          if (action === 'update') updateId = value;
          return builder;
        },
        insert: (values: Record<string, unknown>) => {
          action = 'insert';
          payload = values;
          mock.writes.push({ table, action, payload: values });
          return builder;
        },
        update: (values: Record<string, unknown>) => {
          action = 'update';
          payload = values;
          return builder;
        },
        then: (resolve: (value: { data: Record<string, unknown>[]; error: { message: string } | null }) => unknown, reject?: (reason: unknown) => unknown) => {
          const target = table === 'hardware_stations' ? mock.stations
            : table === 'hardware_inventory_items' ? mock.airframes
              : mock.buildLogs;
          let data = target.filter((row) => filters.every(([key, value]) => String(row[key]) === value));
          const errorMessage = action === 'insert' ? mock.insertErrors[table] : '';
          if (action === 'insert' && payload && !errorMessage) {
            const row = { id: `${table}-${target.length + 1}`, ...payload };
            target.push(row);
            data = [row];
          }
          if (action === 'update' && payload) {
            mock.writes.push({ table, action, payload, id: updateId });
            const row = target.find((candidate) => candidate.id === updateId);
            if (row) Object.assign(row, payload);
          }
          return Promise.resolve({ data, error: errorMessage ? { message: errorMessage } : null }).then(resolve, reject);
        },
      };
      return builder;
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((path) => ({ path, signedUrl: `https://signed.example/${path}` })),
          error: null,
        }),
        upload: async (path: string, _file: File, options: { contentType: string }) => {
          mock.uploads.push({ path, contentType: options.contentType });
          return { error: null };
        },
        remove: async (paths: string[]) => {
          mock.removals.push(paths);
          return { error: mock.removeError ? { message: mock.removeError } : null };
        },
      }),
    },
  },
}));

import { HardwareBuildStationPage } from './HardwareBuildStationPage';

let container: HTMLDivElement;
let root: Root;
const renderPage = async (section: 'builds' | 'stations') => {
  await act(async () => root.render(<HardwareBuildStationPage section={section} />));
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
const setFile = async (selector: string, file: File) => {
  const input = container.querySelector<HTMLInputElement>(selector);
  expect(input).not.toBeNull();
  await act(async () => {
    Object.defineProperty(input!, 'files', { configurable: true, value: [file] });
    input!.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const submit = async () => {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
};
const station = (id: string, stationCode: string, status: string) => ({
  id, station_code: stationCode, location: 'North ridge', latitude: 47.123456, longitude: -121.123456,
  status, installed_on: '2026-10-12', notes: 'Solar check complete', created_by: 'staff-1',
  updated_by: null, created_at: '2026-10-12T12:00:00Z', updated_at: '2026-10-12T12:00:00Z',
});

describe('hardware build log and station registry', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.stations = [];
    mock.airframes = [];
    mock.buildLogs = [];
    mock.writes = [];
    mock.uploads = [];
    mock.removals = [];
    mock.insertErrors = {};
    mock.removeError = '';
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    container?.remove();
    vi.unstubAllGlobals();
  });

  it('registers a station with paired coordinates and can update its status', async () => {
    await renderPage('stations');
    await click('Register first station');
    await setValue('input[name="station_code"]', 'SC-014');
    await setValue('input[name="location"]', 'North ridge');
    await setValue('input[name="latitude"]', '47.123456');
    await setValue('input[name="longitude"]', '-121.123456');
    await setValue('select[name="status"]', 'deployed');
    await setValue('input[name="installed_on"]', '2026-10-12');
    await setValue('textarea[name="notes"]', 'Solar check complete');
    await submit();
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'hardware_stations',
      action: 'insert',
      payload: expect.objectContaining({ station_code: 'SC-014', latitude: 47.123456, longitude: -121.123456, status: 'deployed' }),
    }));

    await click('Edit');
    await setValue('select[name="status"]', 'maintenance');
    await submit();
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'hardware_stations', action: 'update', id: 'hardware_stations-1',
      payload: expect.objectContaining({ status: 'maintenance' }),
    }));
    expect(container.querySelector('[data-status-tone="warning"]')?.textContent).toBe('Maintenance');
  });

  it('filters stations by their status and displays their coordinates', async () => {
    mock.stations = [station('station-1', 'SC-014', 'deployed'), station('station-2', 'SC-015', 'offline')];
    await renderPage('stations');
    expect(container.querySelector('table[aria-label="Sense-C station registry"]')?.textContent).toContain('47.12346, -121.12346');
    await setValue('select[name="station_status_filter"]', 'offline');
    const table = container.querySelector('table[aria-label="Sense-C station registry"]')!;
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(table.textContent).toContain('SC-015');
    expect(table.textContent).not.toContain('SC-014');
  });

  it('opens Drive links for a station record', async () => {
    mock.stations = [station('station-1', 'SC-014', 'deployed')];
    await renderPage('stations');
    await click('Drive links');
    expect(container.textContent).toContain('Links for SC-014');
    expect(container.querySelector('input[aria-label="Google Drive or document URL"]')).not.toBeNull();
  });

  it('uploads a photo to storage before appending its dated aircraft build entry', async () => {
    mock.airframes = [{ id: 'airframe-1', name: 'Aircraft 07', category: 'airframe' }];
    await renderPage('builds');
    await click('Add build entry');
    await setValue('select[name="asset_id"]', 'airframe-1');
    await setValue('input[name="entry_date"]', '2026-11-28');
    await setValue('textarea[name="notes"]', 'Installed the thermal camera mount.');
    await setFile('input[name="photo"]', new File(['image'], 'mount.jpg', { type: 'image/jpeg' }));
    await submit();

    expect(mock.uploads).toHaveLength(1);
    expect(mock.uploads[0].path).toMatch(/^staff-1\/airframe\/airframe-1\/[0-9a-f-]+\.jpg$/);
    expect(mock.uploads[0].contentType).toBe('image/jpeg');
    expect(mock.writes).toContainEqual(expect.objectContaining({
      table: 'hardware_build_logs',
      action: 'insert',
      payload: expect.objectContaining({
        airframe_id: 'airframe-1',
        station_id: null,
        entry_date: '2026-11-28',
        notes: 'Installed the thermal camera mount.',
        photo_path: mock.uploads[0].path,
      }),
    }));
    expect(container.querySelector('table[aria-label="Hardware build log"]')?.textContent).toContain('Aircraft 07');
    expect(container.querySelector('img')?.getAttribute('src')).toBe(`https://signed.example/${mock.uploads[0].path}`);
  });

  it('shows a build timeline for one selected serial', async () => {
    mock.airframes = [
      { id: 'airframe-1', name: 'Aircraft 07', category: 'airframe' },
      { id: 'airframe-2', name: 'Aircraft 08', category: 'airframe' },
    ];
    mock.buildLogs = [
      { id: 'entry-1', airframe_id: 'airframe-1', station_id: null, entry_date: '2026-11-27', notes: 'Wing inspection', photo_path: 'staff-1/airframe/airframe-1/wing.jpg' },
      { id: 'entry-2', airframe_id: 'airframe-2', station_id: null, entry_date: '2026-11-28', notes: 'Motor swap', photo_path: 'staff-1/airframe/airframe-2/motor.jpg' },
    ];
    await renderPage('builds');
    await setValue('select[name="build_asset_filter"]', 'airframe:airframe-2');

    const table = container.querySelector('table[aria-label="Hardware build log"]')!;
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(table.textContent).toContain('Aircraft 08');
    expect(table.textContent).not.toContain('Aircraft 07');
  });

  it('opens Drive links for the selected build-log entry', async () => {
    mock.airframes = [{ id: 'airframe-1', name: 'Aircraft 07', category: 'airframe' }];
    mock.buildLogs = [
      { id: 'entry-1', airframe_id: 'airframe-1', station_id: null, entry_date: '2026-11-27', notes: 'Wing inspection', photo_path: 'staff-1/airframe/airframe-1/wing.jpg' },
    ];
    await renderPage('builds');
    await click('Drive links');
    expect(container.textContent).toContain('Links for Aircraft 07 · 2026-11-27');
    expect(container.querySelector('input[aria-label="Google Drive or document URL"]')).not.toBeNull();
  });

  it('removes an uploaded photo when saving its log entry fails', async () => {
    mock.stations = [station('station-1', 'SC-014', 'built')];
    mock.insertErrors.hardware_build_logs = 'Database unavailable';
    mock.removeError = 'Storage cleanup failed';
    await renderPage('builds');
    await click('Add build entry');
    await setValue('select[name="asset_type"]', 'station');
    await setValue('select[name="asset_id"]', 'station-1');
    await setValue('textarea[name="notes"]', 'Bench test complete.');
    await setFile('input[name="photo"]', new File(['image'], 'bench.png', { type: 'image/png' }));
    await submit();

    expect(mock.removals).toHaveLength(1);
    expect(mock.removals[0][0]).toMatch(/^staff-1\/station\/station-1\/[0-9a-f-]+\.png$/);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Storage cleanup failed');
  });
});
