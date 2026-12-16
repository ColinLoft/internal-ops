// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  from: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
  insert: vi.fn(),
  upload: vi.fn(),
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
    storage: { from: () => ({ upload: mock.upload }) },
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
        channels: [channelRow, { ...channelRow, id: 'chan-two', name: 'shop' }],
        channel_members: [{ channel_id: 'chan-one', user_id: 'user-1' }],
        conversations: [],
        conversation_participants: [],
        messages: [messageRow],
      };
      const query = thenableQuery({ data: results[table] || [], error: null });
      return table === 'messages' ? { ...query, insert: mock.insert } : query;
    });
    mock.channel.mockReturnValue({
      on() { return this; },
      subscribe() { return this; },
    });
    mock.removeChannel.mockResolvedValue(undefined);
    mock.upload.mockResolvedValue({ error: null });
    mock.insert.mockImplementation((row) => ({ select: () => ({ single: async () => ({ data: row, error: null }) }) }));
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
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe('field-notes');
  });

  it('keeps multiline drafts separate by channel and sends only the selected draft', async () => {
    await act(async () => root.render(<ChatPage />));
    const composer = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Write a message"]')!;
    const type = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(composer(), value);
      composer().dispatchEvent(new Event('input', { bubbles: true }));
    };
    const select = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('.chat-row')).find((button) => button.textContent === name)!.click();
    await act(async () => type('  First line\nSecond line  '));
    await act(async () => select('shop'));
    expect(composer().value).toBe('');
    await act(async () => type('Not for field-notes'));
    await act(async () => select('field-notes'));
    expect(composer().value).toBe('  First line\nSecond line  ');

    await act(async () => {
      composer().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    });
    expect(mock.insert).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click());
    expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({ conversation_id: 'chan-one', text: 'First line\nSecond line' }));
    expect(composer().value).toBe('');
    await act(async () => select('shop'));
    expect(composer().value).toBe('Not for field-notes');
  });

  it('keeps a failed attachment for retry and sends it to private storage without requiring text', async () => {
    await act(async () => root.render(<ChatPage />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['station notes'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { value: [file] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    const send = () => container.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click();
    mock.upload.mockResolvedValueOnce({ error: { message: 'Connection lost' } });
    await act(async () => send());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Connection lost');
    expect(container.querySelector('[aria-label="Remove notes.txt"]')).not.toBeNull();
    expect(mock.insert).not.toHaveBeenCalled();

    await act(async () => send());
    const message = mock.insert.mock.calls[0][0];
    expect(message).toMatchObject({ text: '', conversation_id: 'chan-one', attachments: [{ name: file.name, url: '', storageBucket: 'message-attachments' }] });
    expect(mock.upload).toHaveBeenLastCalledWith(expect.stringMatching(`^user-1/chan-one/${message.id}/.+-notes\\.txt$`), file, { contentType: 'text/plain' });
    expect(container.querySelector('[aria-label="Remove notes.txt"]')).toBeNull();
    expect(container.querySelector('[aria-label="Attachments"]')?.textContent).toContain('notes.txt');
  });
});
