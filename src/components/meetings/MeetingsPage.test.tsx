// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeetingsPage } from './MeetingsPage';

const db = vi.hoisted(() => ({ inserts: [] as Record<string, unknown>[], rows: [] as Record<string, unknown>[] }));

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
        then: (resolve: (value: unknown) => void) => resolve({ data: db.rows, error: null }),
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
  db.rows = [];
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
    expect([...container.querySelectorAll('button')].filter((button) => button.textContent?.trim() === 'Start now')).toHaveLength(1);
    expect(container.textContent).toContain('Nothing on the calendar');

    const start = [...(head?.querySelectorAll('button') ?? [])].find((button) => button.textContent?.includes('Start now'));
    await act(async () => { start?.click(); });

    expect(db.inserts[0]).toMatchObject({ topic: "Colin's meeting", host_id: 'me', instant: true, waiting_room: true, duration_minutes: 60 });
    expect(window.location.pathname).toBe(`/join/${db.inserts[0].join_code as string}`);
  });

  it('moves an ended meeting to Recent before its scheduled end and keeps the upcoming join action', async () => {
    const now = Date.now();
    const base = {
      host_id: 'me', invitee_ids: [], invitee_emails: ['guest@example.test'], recurrence: 'none', occurrences: 1,
      time_zone: 'UTC', duration_minutes: 60, starts_at: new Date(now - 600_000).toISOString(),
      ends_at: new Date(now + 3_000_000).toISOString(), chat_enabled: true, participant_video: true,
    };
    db.rows = [
      { ...base, id: 'ended', topic: 'Field recap', join_code: 'recap-room', live_started_at: base.starts_at, live_ended_at: new Date(now - 60_000).toISOString() },
      { ...base, id: 'upcoming', topic: 'Site review', join_code: 'site-room', starts_at: new Date(now + 1_800_000).toISOString() },
    ];
    await act(async () => { root.render(<MeetingsPage />); });
    const upcoming = container.querySelector('[aria-labelledby="meetings-upcoming-title"]');
    const recent = container.querySelector('[aria-labelledby="meetings-recent-title"]');
    expect(upcoming?.querySelector('button[aria-label="Start Site review"]')).not.toBeNull();
    expect(upcoming?.textContent).toContain('2 on invite');
    expect(recent?.textContent).toContain('Field recap');
    expect(recent?.querySelector('button[aria-label="Start Field recap"]')).toBeNull();
  });
});
