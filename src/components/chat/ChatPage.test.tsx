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
  rpc: vi.fn(),
  update: vi.fn(),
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
    rpc: mock.rpc,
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
  for (const method of ['select', 'order', 'limit', 'eq', 'is', 'in', 'gte', 'not', 'or', 'range', 'filter', 'abortSignal']) {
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
    localStorage.clear();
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
      if (table !== 'messages') return query;
      return Object.assign(query, { insert: mock.insert, update: mock.update });
    });
    mock.channel.mockReturnValue({
      on() { return this; },
      subscribe() { return this; },
    });
    mock.removeChannel.mockResolvedValue(undefined);
    mock.upload.mockResolvedValue({ error: null });
    mock.rpc.mockImplementation(async (name: string) => ({
      data: name === 'chat_unread_counts' ? [{ conversation_id: 'chan-two', unread_count: 3 }] : [], error: null,
    }));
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
    const current = container.querySelector('[aria-current="page"]');
    expect(current?.querySelector('.chat-row-name')?.textContent).toBe('field-notes');
    expect(current?.querySelector('.chat-row-detail')?.textContent).toBe(messageRow.text);
    expect(current?.querySelector('time')?.dateTime).toBe(messageRow.created_at);
    expect(container.querySelector('[aria-label="3 unread"]')?.textContent).toBe('3');
  });

  it('filters conversation names and latest messages without changing the selected channel or collapse preferences', async () => {
    await act(async () => root.render(<ChatPage />));
    const field = container.querySelector<HTMLInputElement>('[aria-label="Search messages and people"]')!;
    const setFilter = (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const names = () => [...container.querySelectorAll('.chat-row-name')].map((node) => node.textContent);
    const group = container.querySelector<HTMLDetailsElement>('.chat-nav-group:last-child')!;
    await act(async () => { group.open = false; group.dispatchEvent(new Event('toggle')); });
    await setFilter('#SHOP');
    expect(names()).toEqual(['shop']);
    expect(container.querySelector('h1')?.textContent).toBe('field-notes');
    await setFilter('weather station');
    expect(names()).toEqual(['field-notes']);
    await setFilter('nothing matches');
    expect(container.textContent).toContain('No conversations match.');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Clear conversation filter"]')!.click());
    expect(container.querySelector<HTMLDetailsElement>('.chat-nav-group:last-child')?.open).toBe(false);
  });

  it('marks the unread boundary and links only web URLs in message text', async () => {
    const original = mock.from.getMockImplementation()!;
    mock.from.mockImplementation((table: string) => table === 'messages'
      ? thenableQuery({ data: [{ ...messageRow, text: 'Read https://example.test/log/_field_. `https://example.test/code`' }], error: null })
      : original(table));
    await act(async () => root.render(<ChatPage />));
    const article = container.querySelector('#chat-msg-one')!;
    expect(article.previousElementSibling?.textContent).toBe('New messages');
    expect(article.querySelectorAll('a')).toHaveLength(1);
    expect(article.querySelector('a')?.getAttribute('href')).toBe('https://example.test/log/_field_');
    expect(article.querySelector('code')?.textContent).toBe('https://example.test/code');
  });

  it('shows a retry for failed unread counts and recovers in place without changing the channel', async () => {
    let unreadResult: { data: unknown[] | null; error: { message: string } | null } = {
      data: null, error: { message: 'Could not find the function public.chat_unread_counts' },
    };
    mock.rpc.mockImplementation(async (name: string) => name === 'chat_unread_counts' ? unreadResult : { data: [], error: null });
    await act(async () => root.render(<ChatPage />));
    const retry = container.querySelector<HTMLButtonElement>('[aria-label="Unread counts unavailable. Refresh"]');
    expect(retry?.title).toContain('chat_unread_counts');
    expect(container.querySelector('.chat-unread')).toBeNull();

    unreadResult = { data: [{ conversation_id: 'chan-two', unread_count: 2 }], error: null };
    await act(async () => retry!.click());
    expect(container.querySelector('[aria-label="Unread counts unavailable. Refresh"]')).toBeNull();
    expect(container.querySelector('[aria-label="2 unread"]')?.textContent).toBe('2');
    expect(container.querySelector('[aria-current="page"] .chat-row-name')?.textContent).toBe('field-notes');
    expect(new URLSearchParams(location.search).get('c')).toBe('chan-one');
    expect(container.textContent).toContain(messageRow.text);
  });

  it('treats zero unread as a normal state rather than a failure', async () => {
    mock.rpc.mockImplementation(async () => ({ data: [], error: null }));
    await act(async () => root.render(<ChatPage />));
    expect(mock.rpc).toHaveBeenCalledWith('chat_unread_counts');
    expect(container.querySelector('[aria-label="Unread counts unavailable. Refresh"]')).toBeNull();
    expect(container.querySelector('.chat-unread')).toBeNull();
  });

  it('searches in the selected conversation and treats regex punctuation literally', async () => {
    const query = thenableQuery({ data: [{ ...messageRow, text: 'Calibration (rev. 2)' }], error: null });
    const from = mock.from.getMockImplementation()!;
    mock.from.mockImplementation((table: string) => table === 'messages' ? query : from(table));
    await act(async () => root.render(<ChatPage />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search conversation"]')!.click());
    const field = container.querySelector<HTMLInputElement>('[aria-label="Search messages"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '(rev. 2)');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => field.form!.requestSubmit());
    expect(query.eq).toHaveBeenCalledWith('conversation_id', 'chan-one');
    expect(query.is).toHaveBeenCalledWith('deleted_at', null);
    expect(query.filter).toHaveBeenCalledWith('text', 'imatch', '\\(rev\\. 2\\)');
    expect(container.querySelector('.chat-search-result')?.textContent).toContain('Calibration (rev. 2)');
  });

  it('groups consecutive messages from the assistant under the Instinct AI profile', async () => {
    const assistant = { ...messageRow, sender_id: 'flown-ai', sender_name: 'Flown AI' };
    const followUp = { ...assistant, id: 'msg-two', created_at: '2026-12-14T18:16:00Z', text: 'The logs are ready, too.' };
    const from = mock.from.getMockImplementation()!;
    mock.from.mockImplementation((table: string) => table === 'messages'
      ? thenableQuery({ data: [followUp, assistant], error: null })
      : from(table));
    await act(async () => root.render(<ChatPage />));
    expect(container.querySelector('#chat-msg-one .chat-byline')?.textContent).toContain('Instinct AI');
    expect(container.querySelectorAll('.chat-avatar-ai svg')).toHaveLength(1);
    expect(container.querySelector('#chat-msg-two.chat-message-grouped')?.textContent).toContain(followUp.text);
  });

  it('persists favorites and moves channels within their sidebar group', async () => {
    await act(async () => root.render(<ChatPage />));
    const options = (name: string) => container.querySelector<HTMLButtonElement>(`[aria-label="More options for ${name}"]`)!.click();
    const choose = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.chat-popover button')].find((button) => button.textContent === label)!.click();
    await act(async () => options('shop'));
    await act(async () => choose('Move up'));
    expect([...container.querySelectorAll('.chat-row')].map((row) => row.querySelector('.truncate')?.textContent)).toEqual(['shop', 'field-notes']);
    await act(async () => options('shop'));
    await act(async () => choose('Add to favorites'));
    expect(container.querySelector('.chat-nav-group.mb-3')?.textContent).toContain('Favorites');
    expect(container.querySelector('.chat-nav-group.mb-3')?.textContent).toContain('shop');
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<ChatPage />));
    expect(container.querySelector('.chat-nav-group.mb-3')?.textContent).toContain('shop');
  });

  it('pins a direct conversation to the avatar strip across reloads', async () => {
    const from = mock.from.getMockImplementation()!;
    mock.from.mockImplementation((table: string) => table === 'conversations'
      ? thenableQuery({ data: [{ id: 'direct-one', type: 'direct' }], error: null })
      : table === 'conversation_participants' ? thenableQuery({ data: [
        { conversation_id: 'direct-one', user_id: 'user-1' }, { conversation_id: 'direct-one', user_id: 'user-2' },
      ], error: null }) : from(table));
    await act(async () => root.render(<ChatPage />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="More options for Taylor Kim"]')!.click());
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.chat-popover button')].find((button) => button.textContent === 'Pin chat')!.click());
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<ChatPage />));
    const pin = container.querySelector<HTMLButtonElement>('[aria-label="Pinned chats"] [aria-label="Open pinned chat with Taylor Kim"]')!;
    await act(async () => pin.click());
    expect(new URLSearchParams(location.search).get('c')).toBe('direct-one');
    expect(pin.getAttribute('aria-pressed')).toBe('true');
  });

  it('saves only message IDs for personal pins and lets the user remove them', async () => {
    await act(async () => root.render(<ChatPage />));
    await act(async () => container.querySelector<HTMLButtonElement>('#chat-msg-one [aria-label="More message actions"]')!.click());
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.chat-popover button')].find((button) => button.textContent === 'Pin message')!.click());
    expect(container.querySelector('#chat-msg-one')?.textContent).toContain('Pinned by you');
    const saved = localStorage.getItem('flown-chat-sidebar:user-1')!;
    expect(JSON.parse(saved).pinnedMessages).toEqual({ 'chan-one': ['msg-one'] });
    expect(saved).not.toContain(messageRow.text);
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Pinned messages"]')!.click());
    const panel = document.querySelector('[role="group"][aria-label="Pinned messages"]')!;
    expect(panel.textContent).toContain(messageRow.text);
    await act(async () => panel.querySelector<HTMLButtonElement>('[title="Unpin message"]')!.click());
    expect(container.querySelector('button[aria-label="Pinned messages"]')).toBeNull();
  });

  it('stores composer formatting with the message and renders it without interpreting HTML', async () => {
    await act(async () => root.render(<ChatPage />));
    const field = container.querySelector<HTMLTextAreaElement>('[aria-label="Write a message"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, 'Status\n\n<span>ready</span>');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      field.setSelectionRange(0, 6);
      container.querySelector<HTMLButtonElement>('[aria-label="Message tools"]')!.click();
    });
    await act(async () => document.querySelector<HTMLButtonElement>('.chat-popover [aria-label="Bold"]')!.click());
    expect(field.value).toBe('**Status**\n\n<span>ready</span>');
    await act(async () => field.form!.requestSubmit());
    expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({ text: '**Status**\n\n<span>ready</span>' }));
    expect(container.querySelector('.chat-message-text strong')?.textContent).toBe('Status');
    expect(container.querySelector('.chat-message-text p + p')?.textContent).toBe('<span>ready</span>');
  });

  it('sends replies to the selected thread without consuming the main draft', async () => {
    await act(async () => root.render(<ChatPage />));
    const type = (label: string, value: string) => {
      const field = container.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const click = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    await act(async () => type('Write a message', 'Timeline draft'));
    await act(async () => click('More message actions'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.chat-popover button')].find((button) => button.textContent === 'Reply in thread')!.click());
    expect(container.querySelector('h1')?.textContent).toBe('Thread');
    expect(container.querySelector('.chat-reply-preview')?.textContent).toContain(messageRow.text);
    await act(async () => type('Write a reply', 'Thread reply'));
    await act(async () => click('Send reply'));
    expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({ conversation_id: 'chan-one', parent_id: 'msg-one', text: 'Thread reply' }));
    await act(async () => click('Back to conversation'));
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Write a message"]')?.value).toBe('Timeline draft');
  });

  it('toggles a reaction using the existing atomic RPC', async () => {
    mock.rpc.mockImplementation(async (name: string) => ({
      data: name === 'toggle_message_reaction' ? [{ emoji: '👍', users: ['user-1'] }] : [], error: null,
    }));
    await act(async () => root.render(<ChatPage />));
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="More message actions"]')!.click());
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.chat-popover button')].find((button) => button.textContent === 'React')!.click());
    const picker = document.body.querySelector('[aria-label="Choose a reaction"]');
    expect(picker).not.toBeNull();
    await act(async () => Array.from(picker!.querySelectorAll('button')).find((button) => button.textContent === '👍')!.click());
    expect(mock.rpc).toHaveBeenCalledWith('toggle_message_reaction', { p_message_id: 'msg-one', p_emoji: '👍' });
    expect(container.querySelector('.chat-reactions button')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('edits and then soft-deletes an authored message without offering those actions on someone else’s', async () => {
    const own = { ...messageRow, id: 'msg-own', sender_id: 'user-1', sender_name: 'Morgan Lee', text: 'My original message' };
    const originalFrom = mock.from.getMockImplementation()!;
    mock.from.mockImplementation((table: string) => table === 'messages'
      ? Object.assign(thenableQuery({ data: [own, messageRow], error: null }), { update: mock.update })
      : originalFrom(table));
    mock.update.mockImplementation(({ text }) => {
      own.text = text;
      const query = thenableQuery({ data: [], error: null });
      return Object.assign(query, { single: async () => ({ data: own, error: null }) });
    });
    const originalRpc = mock.rpc.getMockImplementation()!;
    mock.rpc.mockImplementation(async (name: string, args: unknown) => {
      if (name === 'delete_own_message') Object.assign(own, { text: '', deleted_at: '2026-12-14T19:00:00Z' });
      return originalRpc(name, args);
    });
    await act(async () => root.render(<ChatPage />));
    const more = (id: string) => container.querySelector<HTMLButtonElement>(`#chat-${id} button[aria-label="More message actions"]`)!.click();
    const menu = () => document.body.querySelector('.chat-popover')!;
    const menuButton = (label: string) => [...menu().querySelectorAll('button')].find((button) => button.textContent === label);
    await act(async () => more('msg-one'));
    expect(menuButton('Edit message')).toBeUndefined();
    expect(menuButton('Delete message')).toBeUndefined();
    await act(async () => menu().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await act(async () => more('msg-own'));
    await act(async () => menuButton('Edit message')!.click());
    const editor = container.querySelector<HTMLTextAreaElement>('[aria-label="Edit message text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(editor, 'Edited content');
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.chat-edit button[type=submit]')!.click());
    expect(mock.update).toHaveBeenCalledWith({ text: 'Edited content' });
    expect(container.querySelector('#chat-msg-own')?.textContent).toContain('Edited content');
    await act(async () => more('msg-own'));
    await act(async () => menuButton('Delete message')!.click());
    const dialog = container.querySelector('[role="alertdialog"]')!;
    expect(mock.rpc).not.toHaveBeenCalledWith('delete_own_message', expect.anything());
    await act(async () => [...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Delete')!.click());
    expect(mock.rpc).toHaveBeenCalledWith('delete_own_message', { p_message_id: 'msg-own' });
    expect(container.querySelector('#chat-msg-own')?.textContent).toContain('Message deleted');
  });

  it('keeps multiline drafts separate by channel and sends only the selected draft', async () => {
    await act(async () => root.render(<ChatPage />));
    const composer = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Write a message"]')!;
    const type = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(composer(), value);
      composer().dispatchEvent(new Event('input', { bubbles: true }));
    };
    const select = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('.chat-row')).find((button) => button.querySelector('.truncate')?.textContent === name)!.click();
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
