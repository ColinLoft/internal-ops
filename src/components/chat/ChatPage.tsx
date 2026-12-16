import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Download, FileText, Hash, Info, LockKeyhole, MessageCircle, MessageSquarePlus, Mic, Paperclip, Plus, Send, Users, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import type { Attachment, Channel, Conversation, Message } from '../../types/chat';
import { toggleVoiceInputFor } from '../../lib/voiceRequest';
import { CHAT_ATTACHMENT_BUCKET, CHAT_FILE_LIMIT, downloadChatAttachment, uploadChatAttachment } from './chatAttachments';
import './chat.css';

const messageColumns = 'id,conversation_id,sender_id,sender_name,sender_avatar,sender_role,text,timestamp,created_at,seen_by,reactions,parent_id,deleted_at,attachments';
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
const emptyFiles: File[] = [];
const messageDay = (message?: Message) => message?.createdAt ? new Date(message.createdAt).toDateString() : '';
const mobileLayout = '(max-width: 767px)';
const onLayoutChange = (callback: () => void) => {
  const query = window.matchMedia?.(mobileLayout);
  query?.addEventListener('change', callback);
  return () => query?.removeEventListener('change', callback);
};
const isMobileLayout = () => window.matchMedia?.(mobileLayout).matches ?? false;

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
  attachments?: Attachment[] | null;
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
  attachments: !row.deleted_at && Array.isArray(row.attachments) ? row.attachments : [],
});

const categoryFromRow = (value: string | null | undefined): Channel['category'] =>
  value === 'Projects' || value === 'Departments' || value === 'Outreach' ? value : 'General';

function ChatAvatar({ name, src }: { name: string; src?: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return src ? <img className="chat-avatar" src={src} alt="" /> : <span className="chat-avatar" aria-hidden="true">{initials}</span>;
}

export const ChatPage: React.FC = () => {
  const { currentUser, users } = useWorkspace();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadedTarget, setLoadedTarget] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [selectedKind, setSelectedKind] = useState<'channel' | 'conversation'>('channel');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sendError, setSendError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pendingFiles, setPendingFiles] = useState<Record<string, File[]>>({});
  const draft = drafts[selectedId] ?? '';
  const files = pendingFiles[selectedId] ?? emptyFiles;
  const [fileError, setFileError] = useState('');
  const [sending, setSending] = useState(false);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [newKind, setNewKind] = useState<'channel' | 'message' | null>(null);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrivate, setNewPrivate] = useState(false);
  const [newPersonId, setNewPersonId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [mobileShowingConversation, setMobileShowingConversation] = useState(false);
  const mobile = useSyncExternalStore(onLayoutChange, isMobileLayout);
  const listRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const detailsRef = useRef<HTMLButtonElement>(null);
  const newChatRef = useRef<HTMLButtonElement>(null);
  const targetRef = useRef('');

  const selectedChannel = channels.find((channel) => channel.id === selectedId);
  const selectedConversation = conversations.find((conversation) => conversation.id === selectedId);
  const selectedTitle = selectedKind === 'channel'
    ? selectedChannel?.name || 'Choose a channel'
    : selectedConversation?.name || 'Choose a conversation';
  const title = selectedId ? selectedTitle : 'Chat';
  const SidebarTitle = mobile && !mobileShowingConversation ? 'h1' : 'p';
  const TargetIcon = !selectedId ? MessageCircle : selectedKind === 'conversation' ? Users : selectedChannel?.isPrivate ? LockKeyhole : Hash;
  const people = (selectedKind === 'channel' ? selectedChannel?.members : selectedConversation?.participants)?.map((id) => users.find((user) => user.id === id)?.name).filter(Boolean) ?? [];
  const description = selectedChannel?.description || (selectedKind === 'conversation' ? selectedConversation?.type === 'group' ? 'Group message' : 'Direct message' : selectedChannel?.isPrivate ? 'Private channel' : 'Channel');
  const visibleMessages = loadedTarget === selectedId ? messages : [];

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [channelResult, membershipResult, conversationResult, participantResult, messageResult] = await Promise.all([
      supabase.from('channels').select('*').order('created_at', { ascending: true }),
      supabase.from('channel_members').select('channel_id,user_id'),
      supabase.from('conversations').select('id,type,name').order('created_at', { ascending: false }),
      supabase.from('conversation_participants').select('conversation_id,user_id'),
      supabase.from('messages').select(messageColumns).is('parent_id', null).order('created_at', { ascending: false }).limit(200),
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
    if (targetRef.current !== nextId) {
      setMessages([]);
      setLoadedTarget('');
    }
    targetRef.current = nextId;
    setSelectedId(nextId);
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
        .select(messageColumns)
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
        setLoadedTarget(selectedId);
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
  }, [messages, mobileShowingConversation]);

  const selectTarget = (id: string, kind: 'channel' | 'conversation') => {
    setShowNewMenu(false);
    if (id !== targetRef.current) {
      setFileError('');
      setSendError('');
      setDownloadError('');
      setShowDetails(false);
      setLoadedTarget('');
    }
    targetRef.current = id;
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
    if ((!text && !files.length) || !selectedId || sending) return;
    const targetId = selectedId;
    const targetKind = selectedKind;
    const messageId = `msg-${crypto.randomUUID()}`;
    const attachments: Attachment[] = [];
    setSending(true);
    setSendError('');
    try {
      for (const file of files) attachments.push(await uploadChatAttachment(file, currentUser.id, targetId, messageId));
    } catch (error) {
      const paths = attachments.flatMap(({ storagePath }) => storagePath ? [storagePath] : []);
      if (paths.length) {
        const cleanup = await supabase.storage.from(CHAT_ATTACHMENT_BUCKET).remove(paths);
        if (cleanup.error) console.warn('Could not remove incomplete chat attachments:', cleanup.error.message);
      }
      if (targetRef.current === targetId) setSendError(error instanceof Error ? error.message : 'Could not upload the attachments.');
      setSending(false);
      return;
    }
    const { data, error } = await supabase.from('messages').insert({
      id: messageId,
      conversation_id: targetId,
      sender_id: currentUser.id,
      sender_name: currentUser.name,
      sender_avatar: currentUser.avatar || null,
      sender_role: currentUser.role || null,
      text,
      attachments,
      timestamp: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      seen_by: [currentUser.id],
      reactions: [],
      is_call_record: false,
    }).select(messageColumns).single();
    if (error) {
      if (attachments.length && /^(22|23|42)/.test(error.code)) {
        const paths = attachments.flatMap(({ storagePath }) => storagePath ? [storagePath] : []);
        const cleanup = await supabase.storage.from(CHAT_ATTACHMENT_BUCKET).remove(paths);
        if (cleanup.error) console.warn('Could not remove rejected chat attachments:', cleanup.error.message);
      }
      if (targetRef.current === targetId) setSendError(`Message could not be sent: ${error.message}`);
      setSending(false);
      return;
    }
    setSending(false);
    if (data) {
      const saved = messageFromRow(data as MessageRow);
      if (targetRef.current === targetId) {
        setMessages((current) => current.some((message) => message.id === saved.id) ? current : [...current, saved]);
      }
      if (targetKind === 'conversation') {
        setConversations((current) => current.map((conversation) => conversation.id === targetId
          ? { ...conversation, lastMessage: { text: saved.text, timestamp: saved.timestamp, senderId: saved.senderId } }
          : conversation));
      }
    }
    setDrafts((current) => current[targetId] === draft ? { ...current, [targetId]: '' } : current);
    setPendingFiles((current) => ({ ...current, [targetId]: (current[targetId] ?? []).filter((file) => !files.includes(file)) }));
  };

  const pickFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    const oversized = picked.filter((file) => file.size > CHAT_FILE_LIMIT);
    setFileError(oversized.length ? `Files must be 20 MB or smaller: ${oversized.map((file) => file.name).join(', ')}` : '');
    setPendingFiles((current) => ({ ...current, [selectedId]: [...(current[selectedId] ?? []), ...picked.filter((file) => file.size <= CHAT_FILE_LIMIT)] }));
  };

  const download = async (attachment: Attachment) => {
    const target = selectedId;
    setDownloadError('');
    try {
      await downloadChatAttachment(attachment);
    } catch (error) {
      if (targetRef.current === target) setDownloadError(`Could not download "${attachment.name}": ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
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

  const otherUsers = users.filter((user) => user.id !== currentUser.id);

  return (
    <main className="flown-chat flex min-h-0 min-w-0 flex-1 gap-2 overflow-hidden">
      <aside className={`chat-sidebar ${mobileShowingConversation ? 'hidden' : 'flex'} w-full shrink-0 flex-col md:flex md:w-56 lg:w-64`}>
        <header className="chat-header flex shrink-0 items-center justify-between px-4">
          <SidebarTitle className="text-lg font-semibold tracking-tight">Chat</SidebarTitle>
          <div className="relative" onKeyDown={(event) => { if (showNewMenu && event.key === 'Escape') { event.stopPropagation(); setShowNewMenu(false); newChatRef.current?.focus(); } }}>
            <button ref={newChatRef} type="button" aria-label="New chat" title="New chat" aria-expanded={showNewMenu} onClick={() => setShowNewMenu((open) => !open)} className="chat-control"><Plus /></button>
            {showNewMenu && (
              <div className="chat-float absolute right-0 top-full z-30 mt-1 w-48 rounded-lg p-1">
                <button type="button" onClick={() => beginCreate('message')} className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-[var(--surface-hover)]"><MessageSquarePlus className="h-4 w-4" /> New message</button>
                {currentUser.systemRole === 'admin' && <button type="button" onClick={() => beginCreate('channel')} className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-[var(--surface-hover)]"><Hash className="h-4 w-4" /> New channel</button>}
              </div>
            )}
          </div>
        </header>
        <nav aria-label="Channels and direct messages" className="chat-scroll min-h-0 flex-1 overflow-y-auto p-2.5 pt-4">
          {loading && <p role="status" className="px-2 py-4 text-sm text-[var(--text-muted)]">Loading chat…</p>}
          {loadError && <p role="alert" className="px-2 py-3 text-sm text-[var(--chat-error)]">{loadError}</p>}
          {!loading && !loadError && <>
            <section aria-label="Channels">
              <h2 className="px-2.5 pb-2 text-xs font-semibold text-[var(--chat-muted)]">Channels</h2>
              <div className="space-y-0.5">
                {[...channels.filter((channel) => !channel.isPrivate), ...channels.filter((channel) => channel.isPrivate)].map((channel) => (
                  <button key={channel.id} type="button" onClick={() => selectTarget(channel.id, 'channel')} aria-current={selectedKind === 'channel' && channel.id === selectedId ? 'page' : undefined} className="chat-row">
                    {channel.isPrivate ? <LockKeyhole aria-hidden="true" /> : <Hash aria-hidden="true" />}<span className="truncate">{channel.name}</span>
                  </button>
                ))}
                {!channels.length && <p className="px-2 py-2 text-xs text-[var(--text-muted)]">No channels are available.</p>}
              </div>
            </section>
            <section aria-label="Direct messages" className="mt-6">
              <h2 className="px-2.5 pb-2 text-xs font-semibold text-[var(--chat-muted)]">Direct messages</h2>
              <div className="space-y-0.5">
                {conversations.map((conversation) => (
                  <button key={conversation.id} type="button" onClick={() => selectTarget(conversation.id, 'conversation')} aria-current={selectedKind === 'conversation' && conversation.id === selectedId ? 'page' : undefined} className="chat-row">
                    <ChatAvatar name={conversation.name} src={conversation.avatar} /><span className="truncate">{conversation.name}</span>
                  </button>
                ))}
                {!conversations.length && <p className="px-2 py-2 text-xs text-[var(--text-muted)]">No direct messages yet.</p>}
              </div>
            </section>
          </>}
        </nav>
      </aside>

      <section className={`${mobileShowingConversation ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`} aria-label={title}>
        <header className="chat-header chat-gutter relative flex shrink-0 items-center gap-2.5" onKeyDown={(event) => { if (showDetails && event.key === 'Escape') { event.stopPropagation(); setShowDetails(false); detailsRef.current?.focus(); } }}>
          <button type="button" aria-label="Back to chat list" onClick={() => { setMobileShowingConversation(false); setShowDetails(false); }} className="chat-control md:!hidden"><ArrowLeft /></button>
          {selectedConversation?.type === 'direct' ? <ChatAvatar name={selectedTitle} src={selectedConversation.avatar} /> : <TargetIcon aria-hidden="true" className="size-5 shrink-0 text-[var(--chat-muted)]" />}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
            {selectedId && <p className="truncate text-xs text-[var(--chat-muted)]">{description}</p>}
          </div>
          {selectedId && <button ref={detailsRef} type="button" className="chat-control" aria-label="Conversation details" title="Conversation details" aria-expanded={showDetails} onClick={() => setShowDetails((open) => !open)}><Info /></button>}
          {showDetails && <div className="chat-float absolute right-3 top-full z-20 mt-2 w-64 max-w-[calc(100%-24px)] rounded-lg p-4 text-sm">
            <h3 className="break-words font-semibold">{title}</h3>
            <p className="mt-1 break-words text-[var(--chat-muted)]">{description}</p>
            {people.length > 0 && <><h4 className="mt-3 font-semibold">Members</h4><ul className="mt-1 max-h-36 space-y-1 overflow-y-auto break-words text-[var(--chat-muted)]">{people.map((name, index) => <li key={index}>{name}</li>)}</ul></>}
          </div>}
        </header>
        <div ref={listRef} className="chat-scroll chat-gutter min-h-0 flex-1 overflow-y-auto">
          <div className="flex min-h-full flex-col gap-4 py-5">
            {loadError && <p role="alert" className="text-sm text-[var(--chat-error)]">{loadError}</p>}
            {downloadError && <p role="alert" className="text-sm text-[var(--chat-error)]">{downloadError}</p>}
            {!loadError && (loading || (selectedId && loadedTarget !== selectedId))
              ? <p role="status" className="text-sm text-[var(--chat-muted)]">Loading messages…</p>
              : !loadError && visibleMessages.length === 0 && <div className="max-w-md pb-3">
                <h3 className="text-xl font-semibold tracking-tight">{selectedId ? 'No messages yet' : 'Choose a conversation'}</h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--chat-muted)]">{selectedId ? 'Send a message to start the conversation.' : 'Open a channel or start a direct message.'}</p>
              </div>}
            {visibleMessages.map((message, index) => {
              const day = messageDay(message);
              return <React.Fragment key={message.id}>
                {day && day !== 'Invalid Date' && day !== messageDay(visibleMessages[index - 1]) && <div className="flex items-center gap-3 text-xs font-medium text-[var(--chat-muted)]"><span>{dateLabel.format(new Date(day))}</span><span aria-hidden="true" className="h-px flex-1 bg-[var(--chat-line)]" /></div>}
                <article className="flex gap-3">
                  <ChatAvatar name={message.senderName} src={message.senderAvatar} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold"><span className="break-words">{message.senderId === currentUser.id ? 'You' : message.senderName}</span><time dateTime={message.createdAt} className="text-xs font-normal text-[var(--chat-muted)]">{message.timestamp}</time></p>
                    {message.text && <p className={`max-w-[75ch] whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere] ${message.isDeleted ? 'italic text-[var(--chat-muted)]' : 'text-[var(--text-body)]'}`}>{message.text}</p>}
                    {!!message.attachments?.length && <ul aria-label="Attachments" className="mt-1.5 flex flex-wrap gap-1.5">{message.attachments.map((attachment) => <li className="min-w-0 max-w-full" key={attachment.id}>
                      <button type="button" onClick={() => void download(attachment)} className="flex min-h-9 max-w-full items-center gap-2 rounded-md border border-[var(--chat-line)] px-2.5 text-left text-xs hover:bg-[var(--chat-hover)]"><FileText aria-hidden="true" className="size-4 shrink-0 text-[var(--chat-muted)]" /><span className="truncate">{attachment.name}</span><Download aria-hidden="true" className="size-3.5 shrink-0 text-[var(--chat-muted)]" /></button>
                    </li>)}</ul>}
                  </div>
                </article>
              </React.Fragment>;
            })}
          </div>
        </div>
        {selectedId && <form key={selectedId} onSubmit={(event) => void send(event)} className="chat-gutter shrink-0 pb-4 pt-1">
          {(sendError || fileError) && <p role="alert" className="mb-2 text-sm text-[var(--chat-error)]">{sendError || fileError}</p>}
          <div className="chat-composer">
            <textarea ref={composerRef} aria-label="Write a message" rows={2} maxLength={10000} value={draft} onChange={(event) => { const value = event.target.value; setDrafts((current) => ({ ...current, [selectedId]: value })); }} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={`Message ${selectedKind === 'channel' ? `#${selectedTitle}` : selectedTitle}`} className="block w-full resize-none bg-transparent px-3.5 py-3 text-base leading-6 outline-none placeholder:text-[var(--chat-muted)] md:text-sm" />
            {!!files.length && <ul aria-label="Files to attach" className="chat-scroll mx-2.5 mb-1 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">{files.map((file, index) => <li key={index} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-[var(--chat-line)] pl-2 text-xs">
              <FileText aria-hidden="true" className="size-4 shrink-0 text-[var(--chat-muted)]" /><span className="truncate">{file.name}</span><button type="button" aria-label={`Remove ${file.name}`} disabled={sending} onClick={() => setPendingFiles((current) => ({ ...current, [selectedId]: (current[selectedId] ?? []).filter((_, position) => position !== index) }))} className="chat-control"><X /></button>
            </li>)}</ul>}
            <div className="flex items-center gap-1 px-2 pb-2">
              <input ref={fileRef} type="file" multiple hidden onChange={pickFiles} />
              <button type="button" disabled={sending} title="Attach files (up to 20 MB each)" aria-label="Attach files (up to 20 MB each)" onClick={() => fileRef.current?.click()} className="chat-control"><Paperclip /></button>
              <button type="button" title="Dictate message" aria-label="Dictate message" onPointerDown={(event) => event.preventDefault()} onClick={() => { if (composerRef.current) toggleVoiceInputFor(composerRef.current); }} className="chat-control"><Mic /></button>
              <div className="flex-1" />
              <button type="submit" disabled={(!draft.trim() && !files.length) || sending} aria-label="Send message" className="chat-send flex min-h-9 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-semibold"><Send aria-hidden="true" className="size-4" />{sending ? 'Sending…' : 'Send'}</button>
            </div>
          </div>
        </form>}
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
