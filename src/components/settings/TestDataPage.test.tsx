// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  sourceError: false,
  requests: [] as { resolve: (value: unknown) => void }[],
  calls: [] as [string, unknown][],
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query,
        order: () => Promise.resolve({
          data: [{ table_name: 'program_tasks' }, { table_name: 'grants' }],
          error: state.sourceError ? { message: 'Source list unavailable' } : null,
        }),
      };
      return query;
    },
    rpc: (name: string, args: unknown) => { state.calls.push([name, args]); return new Promise((resolve) => state.requests.push({ resolve })); },
  },
}));
import { TestDataPage } from './TestDataPage';

describe('admin test-data inspection', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    state.sourceError = false; state.requests = []; state.calls = [];
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
  it('keeps a source-list error visible after the records load successfully', async () => {
    state.sourceError = true;
    await act(async () => root.render(<TestDataPage />));
    await act(async () => state.requests[0].resolve({ data: [], error: null }));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Test-data sources could not be loaded.');
  });
  it('ignores an older response when the selected source changes', async () => {
    await act(async () => root.render(<TestDataPage />));
    await act(async () => {
      host.querySelector('select')!.value = 'grants';
      host.querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => state.requests[1].resolve({ data: [{ id: 'new', title: '[TEST] Grant', created_at: null }], error: null }));
    await act(async () => state.requests[0].resolve({ data: [{ id: 'old', title: '[TEST] Task', created_at: null }], error: null }));
    expect(host.textContent).toContain('[TEST] Grant');
    expect(host.textContent).not.toContain('[TEST] Task');
  });
  it('archives only unarchived reviewed records and never deletes', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => root.render(<TestDataPage />));
    await act(async () => state.requests[0].resolve({ data: [
      { id: 'a', title: '[TEST] Task A', created_at: null, archived_at: null },
      { id: 'b', title: '[TEST] Task B', created_at: null, archived_at: '2026-12-11T00:00:00Z' },
    ], error: null }));
    expect(host.textContent).toContain('Archived');
    const bulk = [...host.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Archive 1 reviewed'))!;
    await act(async () => bulk.click());
    expect(state.calls[1]).toEqual(['flown_archive_test_records', expect.objectContaining({ p_table: 'program_tasks', p_ids: ['a'] })]);
    await act(async () => state.requests[1].resolve({ data: 1, error: null }));
    expect(host.textContent).toContain('Archived 1 test record.');
  });
});
