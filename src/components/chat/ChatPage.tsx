import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Hash, LockKeyhole, MessageSquarePlus, Plus, Send, Users, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import type { Channel, Conversation, Message } from '../../types/chat';

type ChannelRow = {
  id: string;
  name: string;
  description?: string | null;
  type?: string | null;
  is_private?: boolean | null;
  created_by?: string | null;
  posting_roles?: string[] | null;
  category?: string | null;
  image_url?: string | null;
};
type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar?: string | null;
  sender_role?: string | null;
  text: string;
  timestamp?: string | null;
  created_at?: string | null;
  seen_by?: string[] | null;
  reactions?: Message['reactions'] | null;
  parent_id?: string | null;
  deleted_at?: string | null;
};

const messageFromRow = (row: MessageRow): Message => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderId: row.sender_id,
  senderName: row.sender_name,
  senderAvatar: row.sender_avatar || '',
  senderRole: row.sender_role || undefined,
  text: row.deleted_at ? 'Message deleted' : row.text,
  timestamp: row.timestamp || (row.created_at ? new Date(row.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''),
  createdAt: row.created_at || undefined,
  seenBy: row.seen_by || [],
  reactions: row.reactions || [],
  parentId: row.parent_id || undefined,
  isDeleted: Boolean(row.deleted_at),
});

const categoryFromRow = (value: string | null | undefined): Channel['category'] =>
  value === 'Projects' || value === 'Departments' || value === 'Outreach' ? value : 'General';

export const ChatPage: React.FC = () => {
  const { currentUser, users } = useWorkspace();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedKind, setSelectedKind] = useState<'channel' | 'conversation'>('channel');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sendError, setSendError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [newKind, setNewKind] = useState<'channel' | 'message' | null>(null);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrivate, setNewPrivate] = useState(false);
  const [newPersonId, setNewPersonId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [mobileShowingConversation, setMobileShowingConversation] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedChannel = channels.find((channel) => channel.id === selectedId);
  const selectedConversation = conversations.find((conversation) => conversation.id === selectedId);
  const selectedTitle = selectedKind === 'channel'
    ? selectedChannel?.name || 'Choose a channel'
    : selectedConversation?.name || 'Choose a conversation';

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [channelResult, membershipResult, conversationResult, participantResult, messageResult] = await Promise.all([
      supabase.from('channels').select('*').order('created_at', { ascending: true }),
      supabase.from('channel_members').select('channel_id,user_id'),
      supabase.from('conversations').select('id,type,name').order('created_at', { ascending: false }),
      supabase.from('conversation_participants').select('conversation_id,user_id'),
      supabase.from('messages').select('id,conversation_id,sender_id,sender_name,sender_avatar,sender_role,text,timestamp,created_at,seen_by,reactions,parent_id,deleted_at').is('parent_id', null).order('created_at', { ascending: false }).limit(200),
    ]);
    const firstError = channelResult.error || membershipResult.error || conversationResult.error || participantResult.error || messageResult.error;
    if (firstError) {
      setLoadError(`Chat could not be loaded: ${firstError.message}`);
      setLoading(false);
      return;
    }

    const memberships = new Map<string, string[]>();
    (membershipResult.data || []).forEach((row) => {
      memberships.set(row.channel_id, [...(memberships.get(row.channel_id) || []), row.user_id]);
    });
    const loadedChannels: Channel[] = ((channelResult.data || []) as ChannelRow[])
      .filter((row) => !row.is_private || memberships.get(row.id)?.includes(currentUser.id) || row.created_by === currentUser.id || currentUser.systemRole === 'admin')
      .map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description || '',
        type: row.type === 'announcement' ? 'announcement' : 'standard',
        isPrivate: Boolean(row.is_private),
        createdBy: row.created_by || undefined,
        members: memberships.get(row.id) || [],
        postingRoles: Array.isArray(row.posting_roles) ? row.posting_roles as Channel['postingRoles'] : ['admin', 'member'],
        unreadCount: 0,
        category: categoryFromRow(row.category),
        imageUrl: row.image_url || undefined,
      }));
    const loadedMessages = ((messageResult.data || []) as MessageRow[]).map(messageFromRow);
    const lastByConversation = new Map<string, Message>();
    loadedMessages.forEach((message) => {
      if (!lastByConversation.has(message.conversationId)) lastByConversation.set(message.conversationId, message);
    });
    const participantRows = participantResult.data || [];
    const participants = new Map<string, string[]>();
    participantRows.forEach((row) => {
      participants.set(row.conversation_id, [...(participants.get(row.conversation_id) || []), row.user_id]);
    });
    const loadedConversations: Conversation[] = (conversationResult.data || [])
      .filter((row) => participants.has(row.id))
      .map((row) => {
        const memberIds = participants.get(row.id) || [];
        const group = row.type === 'group' || memberIds.length > 2;
        const peer = users.find((user) => memberIds.includes(user.id) && user.id !== currentUser.id);
        const last = lastByConversation.get(row.id);
        return {
          id: row.id,
          type: group ? 'group' : 'direct',
          name: group ? row.name || 'Group chat' : peer?.name || 'Direct message',
          avatar: group ? undefined : peer?.avatar,
          participants: memberIds,
          unreadCount: 0,
          lastMessage: last ? { text: last.text, timestamp: last.timestamp, senderId: last.senderId } : undefined,
        };
      });

    setChannels(loadedChannels);
    setConversations(loadedConversations);
    const requested = new URLSearchParams(window.location.search).get('c');
    const requestedChannel = loadedChannels.find((channel) => channel.id === requested);
    const requestedConversation = loadedConversations.find((conversation) => conversation.id === requested);
    setMobileShowingConversation(Boolean(requestedChannel || requestedConversation));
    const nextKind = requestedChannel || (!requestedConversation && loadedChannels.length) ? 'channel' : 'conversation';
    const nextId = requestedChannel?.id || requestedConversation?.id || loadedChannels[0]?.id || loadedConversations[0]?.id || '';
    setSelectedKind(nextKind);
    setSelectedId(nextId);
    setMessages([]);
    setLoading(false);
  }, [currentUser.id, currentUser.systemRole, users]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase.from('messages')
        .select('id,conversation_id,sender_id,sender_name,sender_avatar,sender_role,text,timestamp,created_at,seen_by,reactions,parent_id,deleted_at')
        .eq('conversation_id', selectedId)
        .is('parent_id', null)
        .order('created_at', { ascending: true })
        .limit(100);
      if (error) {
        if (active) setLoadError(`Messages could not be loaded: ${error.message}`);
        return;
      }
      if (active) {
        setMessages(((data || []) as MessageRow[]).map(messageFromRow));
        setLoadError('');
      }
    };
    void refresh();
    const subscription = supabase.channel(`chat:${selectedId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${selectedId}` }, () => void refresh())
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(subscription);
    };
  }, [selectedId]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  const selectTarget = (id: string, kind: 'channel' | 'conversation') => {
    setSelectedId(id);
    setSelectedKind(kind);
    setMobileShowingConversation(true);
    const url = new URL(window.location.href);
    url.searchParams.set('c', id);
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  };

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !selectedId || sending) return;
    const targetId = selectedId;
    const targetKind = selectedKind;
    setSending(true);
    setSendError('');
    const { data, error } = await supabase.from('messages').insert({
      id: `msg-${crypto.randomUUID()}`,
      conversation_id: targetId,
      sender_id: currentUser.id,
      sender_name: currentUser.name,
      sender_avatar: currentUser.avatar || null,
      sender_role: currentUser.role || null,
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      seen_by: [currentUser.id],
      reactions: [],
      is_call_record: false,
    }).select('id,conversation_id,sender_id,sender_name,sender_avatar,sender_role,text,timestamp,created_at,seen_by,reactions,parent_id,deleted_at').single();
    setSending(false);
    if (error) {
      setSendError(`Message could not be sent: ${error.message}`);
      return;
    }
    if (data) {
      const saved = messageFromRow(data as MessageRow);
      if (selectedId === targetId) {
        setMessages((current) => current.some((message) => message.id === saved.id) ? current : [...current, saved]);
      }
      if (targetKind === 'conversation') {
        setConversations((current) => current.map((conversation) => conversation.id === targetId
          ? { ...conversation, lastMessage: { text: saved.text, timestamp: saved.timestamp, senderId: saved.senderId } }
          : conversation));
      }
    }
    setDraft((current) => current === text ? '' : current);
  };

  const beginCreate = (kind: 'channel' | 'message') => {
    setShowNewMenu(false);
    setCreateError('');
    setNewName('');
    setNewDescription('');
    setNewPrivate(false);
    setNewPersonId('');
    setNewKind(kind);
  };

  const create = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newKind || creating) return;
    setCreating(true);
    setCreateError('');
    if (newKind === 'channel') {
      const name = newName.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-_]/g, '');
      const { data, error } = await supabase.from('channels').insert({
        id: `chan-${crypto.randomUUID()}`,
        name,
        description: newDescription.trim(),
        type: 'standard',
        is_private: newPrivate,
        posting_roles: ['admin', 'member'],
        category: 'General',
        created_by: currentUser.id,
      }).select('id').single();
      if (error) {
        setCreateError(`Channel could not be created: ${error.message}`);
        setCreating(false);
        return;
      }
      const { error: memberError } = await supabase.from('channel_members').upsert(
        [{ channel_id: data.id, user_id: currentUser.id }],
        { onConflict: 'channel_id,user_id' },
      );
      if (memberError) {
        setCreateError(`Channel created, but membership could not be saved: ${memberError.message}`);
        setCreating(false);
        return;
      }
      setNewKind(null);
      setCreating(false);
      await load();
      selectTarget(data.id, 'channel');
      return;
    }

    const existing = conversations.find((conversation) => conversation.type === 'direct' && conversation.participants.includes(newPersonId));
    if (existing) {
      setNewKind(null);
      setCreating(false);
      selectTarget(existing.id, 'conversation');
      return;
    }
    const conversationId = `conv-${crypto.randomUUID()}`;
    const { data, error } = await supabase.from('conversations').insert({
      id: conversationId,
      type: 'direct',
      name: null,
      created_by: currentUser.id,
    }).select('id').single();
    if (error) {
      setCreateError(`Conversation could not be created: ${error.message}`);
      setCreating(false);
      return;
    }
    const { error: ownerError } = await supabase.from('conversation_participants').insert({
      conversation_id: data.id,
      user_id: currentUser.id,
    });
    if (ownerError) {
      setCreateError(`Conversation created, but you could not be added: ${ownerError.message}`);
      setCreating(false);
      return;
    }
    const { error: participantError } = await supabase.from('conversation_participants').insert({
      conversation_id: data.id,
      user_id: newPersonId,
    });
    if (participantError) {
      setCreateError(`Conversation created, but the teammate could not be added: ${participantError.message}`);
      setCreating(false);
      return;
    }
    setNewKind(null);
    setCreating(false);
    await load();
    selectTarget(data.id, 'conversation');
  };

  const privateChannels = useMemo(() => channels.filter((channel) => channel.isPrivate), [channels]);
  const publicChannels = useMemo(() => channels.filter((channel) => !channel.isPrivate), [channels]);
  const otherUsers = users.filter((user) => user.id !== currentUser.id);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-strong)]">
      <aside className={`${mobileShowingConversation ? 'hidden' : 'flex'} w-full shrink-0 flex-col border-r border-[var(--line)] sm:w-64 md:flex md:w-72`}>
        <header className="flex h-[73px] items-center justify-between border-b border-[var(--line)] px-4">
          <div>
            <h1 className="text-base font-semibold">Chat</h1>
            <p className="text-xs text-[var(--text-muted)]">Channels and direct messages</p>
          </div>
          <div className="relative">
            <button type="button" aria-label="New chat" aria-expanded={showNewMenu} onClick={() => setShowNewMenu((open) => !open)} className="flex h-9 w-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-strong)]"><Plus className="h-4 w-4" /></button>
            {showNewMenu && (
              <div className="absolute right-0 top-full z-30 mt-1 w-48 rounded-md border border-[var(--line)] bg-[var(--surface-raised)] p-1">
                <button type="button" onClick={() => beginCreate('message')} className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-[var(--surface-hover)]"><MessageSquarePlus className="h-4 w-4" /> New message</button>
                {currentUser.systemRole === 'admin' && <button type="button" onClick={() => beginCreate('channel')} className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-[var(--surface-hover)]"><Hash className="h-4 w-4" /> New channel</button>}
              </div>
            )}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {loading && <p role="status" className="px-2 py-4 text-sm text-[var(--text-muted)]">Loading chat…</p>}
          {loadError && <p role="alert" className="px-2 py-3 text-sm text-red-300">{loadError}</p>}
          {!loading && !loadError && <>
            <section aria-label="Channels">
              <h2 className="px-2 pb-1 pt-2 text-xs font-medium text-[var(--text-muted)]">Channels</h2>
              <div className="space-y-0.5">
                {publicChannels.map((channel) => (
                  <button key={channel.id} type="button" onClick={() => selectTarget(channel.id, 'channel')} aria-current={selectedKind === 'channel' && channel.id === selectedId ? 'page' : undefined} className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm ${selectedKind === 'channel' && channel.id === selectedId ? 'bg-[var(--surface-hover)] text-[var(--text-strong)]' : 'text-[var(--text-body)] hover:bg-[var(--surface-raised)]'}`}>
                    <Hash className="h-4 w-4 shrink-0 text-[var(--text-muted)]" /><span className="truncate">{channel.name}</span>
                  </button>
                ))}
                {privateChannels.map((channel) => (
                  <button key={channel.id} type="button" onClick={() => selectTarget(channel.id, 'channel')} aria-current={selectedKind === 'channel' && channel.id === selectedId ? 'page' : undefined} className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm ${selectedKind === 'channel' && channel.id === selectedId ? 'bg-[var(--surface-hover)] text-[var(--text-strong)]' : 'text-[var(--text-body)] hover:bg-[var(--surface-raised)]'}`}>
                    <LockKeyhole className="h-4 w-4 shrink-0 text-[var(--text-muted)]" /><span className="truncate">{channel.name}</span>
                  </button>
                ))}
                {!channels.length && <p className="px-2 py-2 text-xs text-[var(--text-muted)]">No channels are available.</p>}
              </div>
            </section>
            <section aria-label="Direct messages" className="mt-5">
              <h2 className="px-2 pb-1 pt-2 text-xs font-medium text-[var(--text-muted)]">Direct messages</h2>
              <div className="space-y-0.5">
                {conversations.map((conversation) => {
                  const unread = selectedKind === 'conversation' && conversation.id === selectedId;
                  return <button key={conversation.id} type="button" onClick={() => selectTarget(conversation.id, 'conversation')} aria-current={unread ? 'page' : undefined} className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm ${unread ? 'bg-[var(--surface-hover)] text-[var(--text-strong)]' : 'text-[var(--text-body)] hover:bg-[var(--surface-raised)]'}`}>
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-tint)] text-[10px]">{conversation.name.slice(0, 1).toUpperCase()}</span><span className="truncate">{conversation.name}</span>
                  </button>;
                })}
                {!conversations.length && <p className="px-2 py-2 text-xs text-[var(--text-muted)]">No direct messages yet.</p>}
              </div>
            </section>
          </>}
        </div>
      </aside>

      <section className={`${mobileShowingConversation ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`} aria-label={selectedTitle}>
        <header className="flex min-h-[73px] items-center gap-3 border-b border-[var(--line)] px-4 sm:px-6">
          <button type="button" aria-label="Back to chat list" onClick={() => setMobileShowingConversation(false)} className="rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] md:hidden"><ArrowLeft className="h-4 w-4" /></button>
          {selectedKind === 'channel' ? <Hash className="h-4 w-4 text-[var(--text-muted)]" /> : <Users className="h-4 w-4 text-[var(--text-muted)]" />}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{selectedTitle}</h2>
            <p className="truncate text-xs text-[var(--text-muted)]">{selectedKind === 'channel' ? selectedChannel?.description : selectedConversation?.participants.map((id) => users.find((user) => user.id === id)?.name).filter(Boolean).join(', ')}</p>
          </div>
        </header>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {loadError && <p role="alert" className="mb-3 text-sm text-red-300">{loadError}</p>}
          {!selectedId && !loading && <p className="py-12 text-center text-sm text-[var(--text-muted)]">Choose a channel or start a direct message.</p>}
          {selectedId && messages.length === 0 && !loading && !loadError && <p className="py-12 text-center text-sm text-[var(--text-muted)]">No messages yet. Start the conversation.</p>}
          <div className="mx-auto max-w-3xl space-y-4">
            {messages.map((message) => {
              const own = message.senderId === currentUser.id;
              return <article key={message.id} className="flex gap-3">
                {message.senderAvatar ? <img src={message.senderAvatar} alt="" className="mt-0.5 h-8 w-8 shrink-0 rounded-full object-cover" /> : <span aria-hidden className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-tint)] text-xs">{message.senderName.slice(0, 1).toUpperCase()}</span>}
                <div className="min-w-0">
                  <p className="text-sm font-medium">{own ? 'You' : message.senderName} <time className="ml-1 text-xs font-normal text-[var(--text-muted)]">{message.timestamp}</time></p>
                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[var(--text-body)]">{message.text}</p>
                </div>
              </article>;
            })}
          </div>
        </div>
        <form onSubmit={(event) => void send(event)} className="border-t border-[var(--line)] p-3 sm:px-6">
          {sendError && <p role="alert" className="mx-auto mb-2 max-w-3xl text-sm text-red-300">{sendError}</p>}
          <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-md border border-[var(--line-control)] bg-[var(--surface-raised)] p-2">
            <textarea aria-label="Write a message" rows={1} maxLength={10000} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={`Message ${selectedKind === 'channel' ? `#${selectedTitle}` : selectedTitle}`} disabled={!selectedId} className="max-h-40 min-h-10 flex-1 resize-y bg-transparent px-2 py-2 text-sm outline-none placeholder:text-[var(--text-muted)] disabled:opacity-50" />
            <button type="submit" disabled={!draft.trim() || !selectedId || sending} aria-label="Send message" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50"><Send className="h-4 w-4" /></button>
          </div>
        </form>
      </section>

      {newKind && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
        <div className="w-full max-w-md rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] p-5">
          <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{newKind === 'channel' ? 'Create a channel' : 'New direct message'}</h2><button type="button" title="Close" aria-label="Close" onClick={() => setNewKind(null)} className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"><X className="h-4 w-4" /></button></div>
          <form onSubmit={(event) => void create(event)} className="space-y-4">
            {newKind === 'channel' ? <>
              <label className="block text-sm"><span className="mb-1.5 block text-[var(--text-body)]">Channel name</span><input required maxLength={80} value={newName} onChange={(event) => setNewName(event.target.value)} className="min-h-10 w-full rounded-md border border-[var(--line-control)] bg-[var(--surface-canvas)] px-3 text-sm outline-none focus:border-blue-400" /></label>
              <label className="block text-sm"><span className="mb-1.5 block text-[var(--text-body)]">Description</span><textarea rows={3} maxLength={500} value={newDescription} onChange={(event) => setNewDescription(event.target.value)} className="w-full rounded-md border border-[var(--line-control)] bg-[var(--surface-canvas)] px-3 py-2 text-sm outline-none focus:border-blue-400" /></label>
              <label className="flex items-center gap-2 text-sm text-[var(--text-body)]"><input type="checkbox" checked={newPrivate} onChange={(event) => setNewPrivate(event.target.checked)} /> Private channel</label>
            </> : <label className="block text-sm"><span className="mb-1.5 block text-[var(--text-body)]">Choose a teammate</span><select required value={newPersonId} onChange={(event) => setNewPersonId(event.target.value)} className="min-h-10 w-full rounded-md border border-[var(--line-control)] bg-[var(--surface-canvas)] px-3 text-sm"><option value="">Select a person</option>{otherUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>}
            {createError && <p role="alert" className="text-sm text-red-300">{createError}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setNewKind(null)} className="min-h-10 rounded-md px-4 text-sm text-[var(--text-body)] hover:bg-[var(--surface-hover)]">Cancel</button><button type="submit" disabled={creating} className="min-h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{creating ? 'Creating…' : newKind === 'channel' ? 'Create channel' : 'Start chat'}</button></div>
          </form>
        </div>
      </div>}
    </main>
  );
};
