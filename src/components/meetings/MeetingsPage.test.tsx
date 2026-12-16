// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeetingsPage } from './MeetingsPage';

const db = vi.hoisted(() => ({ inserts: [] as Record<string, unknown>[] }));

vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentUser: { id: 'me', name: 'Colin Loftus' }, users: [], deleteCalendarEvent: vi.fn(), createCalendarEvent: vi.fn() }),
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    from: () => {
      let inserted: Record<string, unknown> | null = null;
      const q: Record<string, unknown> = {};
      Object.assign(q, {
        select: () => q,
        order: () => q,
        insert: (values: Record<string, unknown>) => { inserted = values; db.inserts.push(values); return q; },
        single: () => Promise.resolve({ data: { join_code: inserted?.join_code }, error: null }),
        then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
      });
      return q;
    },
  },
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  db.inserts = [];
  window.history.replaceState({}, '', '/meetings');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('MeetingsPage', () => {
  it('puts Start now beside Schedule meeting and opens an instant meeting room', async () => {
    await act(async () => { root.render(<MeetingsPage />); });
    const head = container.querySelector('.flown-meetings-head');
    const buttons = [...(head?.querySelectorAll('button') ?? [])].map((button) => button.textContent?.trim());
    expect(buttons).toEqual(['Start now', 'Schedule meeting']);

    const start = [...(head?.querySelectorAll('button') ?? [])].find((button) => button.textContent?.includes('Start now'));
    await act(async () => { start?.click(); });

    expect(db.inserts[0]).toMatchObject({ topic: "Colin's meeting", host_id: 'me', instant: true, waiting_room: true, duration_minutes: 60 });
    expect(window.location.pathname).toBe(`/join/${db.inserts[0].join_code as string}`);
  });
});
