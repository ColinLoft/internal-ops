// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  from: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}));

vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: (() => {
    const users = [
      { id: 'user-1', name: 'Morgan Lee', avatar: '' },
      { id: 'user-2', name: 'Taylor Kim', avatar: '' },
    ];
    return () => ({
      currentUser: { id: 'user-1', name: 'Morgan Lee', email: 'morgan@flown.org', avatar: '', role: 'Member', systemRole: 'member' },
      users,
    });
  })(),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: mock.from,
    channel: mock.channel,
    removeChannel: mock.removeChannel,
  },
}));

import { ChatPage } from './ChatPage';

const channelRow = {
  id: 'chan-one',
  name: 'field-notes',
  description: 'Field observations',
  type: 'standard',
  is_private: false,
  created_by: 'user-1',
  posting_roles: ['admin', 'member'],
  category: 'General',
};
const messageRow = {
  id: 'msg-one',
  conversation_id: 'chan-one',
  sender_id: 'user-2',
  sender_name: 'Taylor Kim',
  sender_avatar: null,
  sender_role: 'Member',
  text: 'Weather station setup is ready.',
  timestamp: '10:15 AM',
  created_at: '2026-12-14T18:15:00Z',
  seen_by: [],
  reactions: [],
  parent_id: null,
  deleted_at: null,
};

let container: HTMLDivElement;
let root: Root;

const thenableQuery = (result: { data: unknown[]; error: null }) => {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'order', 'limit', 'eq', 'is', 'gte', 'not', 'or']) {
    query[method] = vi.fn(() => query);
  }
  query.then = (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query;
};

describe('ChatPage', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/chat?c=chan-one');
    mock.from.mockImplementation((table: string) => {
      const results: Record<string, unknown[]> = {
        channels: [channelRow],
        channel_members: [{ channel_id: 'chan-one', user_id: 'user-1' }],
        conversations: [],
        conversation_participants: [],
        messages: [messageRow],
      };
      return thenableQuery({ data: results[table] || [], error: null });
    });
    mock.channel.mockReturnValue({
      on() { return this; },
      subscribe() { return this; },
    });
    mock.removeChannel.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('loads the selected channel and its messages from the workspace database', async () => {
    await act(async () => {
      root.render(<ChatPage />);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain('field-notes');
    expect(container.textContent).toContain('Field observations');
    expect(container.textContent).toContain('Weather station setup is ready.');
    expect(container.textContent).toContain('Taylor Kim');
    expect(container.querySelector('[aria-label="field-notes"]')?.className.split(' ')[0]).toBe('flex');
  });
});
