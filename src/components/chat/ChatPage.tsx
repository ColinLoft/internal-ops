import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Bold, Check, ChevronRight, Code, Hash, Info, Italic, Link, Loader2, LockKeyhole, MessageCircle, MessageSquarePlus, Mic, MoreHorizontal, Paperclip, Pin, PinOff, Plus, RefreshCw, Search, Star, Users, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import type { Attachment, Channel, Conversation, Message } from '../../types/chat';
import { toggleVoiceInputFor } from '../../lib/voiceRequest';
import { CHAT_ATTACHMENT_BUCKET, CHAT_FILE_LIMIT, downloadChatAttachment, uploadChatAttachment } from './chatAttachments';
import { useConfirm } from '../common/useConfirm';
import { ChatAvatar, ChatMessage, chatAIName, continuesGroup, isFlownAI, messageDay } from './ChatMessage';
import { ChatAttachmentPreview } from './ChatAttachmentPreview';
import { ChatConversationSearch } from './ChatConversationSearch';
import { chatFormats } from './ChatMessageText';
import { ChatPopover } from './ChatPopover';
import { useChatTyping } from './useChatTyping';
import './chat.css';

const messageColumns = 'id,conversation_id,sender_id,sender_name,sender_avatar,sender_role,text,timestamp,created_at,seen_by,reactions,parent_id,deleted_at,attachments,is_call_record,call_duration,poll';
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
const previewDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const previewText = (message: Message) => message.text.trim().replace(/\s+/g, ' ')
  || message.poll?.question || (message.attachments?.length ? message.attachments[0].name : message.isCallRecord ? 'Call' : '');
const previewTime = (message: Message) => {
  const day = messageDay(message);
  return !day || day === new Date().toDateString() ? message.timestamp : previewDate.format(new Date(day));
};
const emptyFiles: File[] = [];
const historyPageSize = 75;
const postgrestValue = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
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
  is_call_record?: boolean | null;
  call_duration?: string | null;
  poll?: Message['poll'] | null;
};

const messageFromRow = (row: MessageRow): Message => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderId: row.sender_id,
  senderName: row.sender_name || 'Staff member',
  senderAvatar: row.sender_avatar || '',
  senderRole: row.sender_role || undefined,
  text: row.deleted_at ? 'Message deleted' : row.text ?? '',
  timestamp: row.timestamp || (row.created_at ? new Date(row.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''),
  createdAt: row.created_at || undefined,
  seenBy: row.seen_by || [],
  reactions: !row.deleted_at && Array.isArray(row.reactions) ? row.reactions : [],
  parentId: row.parent_id || undefined,
  isDeleted: Boolean(row.deleted_at),
  attachments: !row.deleted_at && Array.isArray(row.attachments) ? row.attachments : [],
  isCallRecord: Boolean(row.is_call_record),
  callDuration: row.call_duration ?? undefined,
  poll: row.deleted_at ? undefined : row.poll ?? undefined,
});

const categoryFromRow = (value: string | null | undefined): Channel['category'] =>
  value === 'Projects' || value === 'Departments' || value === 'Outreach' ? value : 'General';

type SidebarPreferences = { favorites: string[]; order: string[]; pinnedChats: string[]; pinnedMessages: Record<string, string[]> };
type ChatViewProps = Pick<ReturnType<typeof useWorkspace>, 'currentUser' | 'users'>;
const readSidebarPreferences = (key: string): SidebarPreferences => {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}');
    const ids = (entries: unknown) => Array.isArray(entries) ? [...new Set(entries.filter((entry): entry is string => typeof entry === 'string'))] : [];
    const pinnedMessages = Object.fromEntries(Object.entries(value?.pinnedMessages ?? {}).map(([id, entries]) => [id, ids(entries)]));
    return { favorites: ids(value?.favorites), order: ids(value?.order), pinnedChats: ids(value?.pinnedChats), pinnedMessages };
  } catch (error) {
    console.warn('Could not load Chat sidebar preferences.', error);
    return { favorites: [], order: [], pinnedChats: [], pinnedMessages: {} };
  }
};
const presenceLabel = (person: ChatViewProps['users'][number]) => person.status === 'online' ? 'Online now'
  : person.lastSeen ? `Last seen ${person.lastSeen.includes('ago') ? '' : 'on '}${person.lastSeen}` : 'Offline';

export const ChatPage: React.FC = () => {
  const { currentUser, users } = useWorkspace();
  return <ChatWorkspace key={currentUser.id} currentUser={currentUser} users={users} />;
};

function ChatWorkspace({ currentUser, users }: ChatViewProps) {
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
  const [thread, setThread] = useState<Message>();
  const composerKey = thread?.id ?? selectedId;
  const draft = drafts[composerKey] ?? '';
  const files = pendingFiles[composerKey] ?? emptyFiles;
  const [replies, setReplies] = useState<Message[]>([]);
  const [replyCounts, setReplyCounts] = useState<Record<string, number>>({});
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState('');
  const [replyCountsError, setReplyCountsError] = useState('');
  const [unread, setUnread] = useState<Record<string, number>>();
  const [unreadError, setUnreadError] = useState('');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [recentMessages, setRecentMessages] = useState<Record<string, Message>>({});
  const [previewError, setPreviewError] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [unreadStart, setUnreadStart] = useState<{ view: string; id: string }>();
  const [historyError, setHistoryError] = useState('');
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [atLatest, setAtLatest] = useState(true);
  const [collapsed, setCollapsed] = useState({ favorites: false, channels: false, direct: false });
  const sidebarKey = `flown-chat-sidebar:${currentUser.id}`;
  const [sidebar, setSidebar] = useState(() => readSidebarPreferences(sidebarKey));
  const [sidebarError, setSidebarError] = useState('');
  const [pinsPanel, setPinsPanel] = useState<{ anchor: HTMLButtonElement; targetId: string; messages?: Message[]; error?: string }>();
  const [activeDocument, setActiveDocument] = useState(() => !document.hidden && document.hasFocus());
  const [chatMenu, setChatMenu] = useState<{ id: string; kind: 'channel' | 'conversation'; name: string; anchor: HTMLButtonElement }>();
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const { confirm, dialog } = useConfirm();
  const [fileError, setFileError] = useState('');
  const [sending, setSending] = useState(false);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [formatAnchor, setFormatAnchor] = useState<HTMLButtonElement>();
  const [showDetails, setShowDetails] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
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
  const stickToLatest = useRef(true);
  const scrollRestore = useRef<{ height: number; top: number }>();
  const timelinePosition = useRef<number>();
  const threadTrigger = useRef<HTMLElement>();
  const pendingThreadJump = useRef<string>();
  const messageGeneration = useRef(0);
  const loadedTargetRef = useRef('');
  const viewGeneration = useRef(0);
  const unreadGeneration = useRef(0);
  const threadRef = useRef<string>();
  const [change, setChange] = useState(0);
  const [readRetry, setReadRetry] = useState(0);
  const actionPending = useRef(new Set<string>());
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const detailsRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);
  const newChatRef = useRef<HTMLButtonElement>(null);
  const targetRef = useRef('');
  const usersRef = useRef(users);
  usersRef.current = users;

  const selectedChannel = channels.find((channel) => channel.id === selectedId);
  const selectedConversation = conversations.find((conversation) => conversation.id === selectedId);
  const selectedTitle = selectedKind === 'channel'
    ? selectedChannel?.name || 'Choose a channel'
    : selectedConversation?.name || 'Choose a conversation';
  const SidebarTitle = mobile && !mobileShowingConversation ? 'h1' : 'p';
  const TargetIcon = !selectedId ? MessageCircle : selectedKind === 'conversation' ? Users : selectedChannel?.isPrivate ? LockKeyhole : Hash;
  const people = (selectedChannel?.members ?? selectedConversation?.participants ?? []).flatMap((id) => users.filter((user) => user.id === id));
  const peer = selectedConversation?.type === 'direct' ? people.find((person) => person.id !== currentUser.id) : undefined;
  const conversationType = selectedChannel ? selectedChannel.isPrivate ? 'Private channel' : 'Public channel' : selectedConversation?.type === 'group' ? 'Group message' : 'Direct message';
  const peerAI = !!peer && isFlownAI(peer.name, peer.role, peer.id);
  const title = peerAI ? chatAIName : peer?.name || (selectedId ? selectedTitle : 'Chat');
  const description = selectedChannel?.description || (peer ? peerAI ? 'Flown assistant' : presenceLabel(peer) : conversationType);
  const visibleMessages = loadedTarget === selectedId ? messages : [];
  const threadParent = thread && (visibleMessages.find((message) => message.id === thread.id) ?? thread);
  const { typingIds, reportTyping } = useChatTyping(!mobile || mobileShowingConversation ? selectedId : '', currentUser.id);
  const typingPeople = users.filter((person) => typingIds.includes(person.id)
    && (!selectedConversation || selectedConversation.participants.includes(person.id))
    && (!selectedChannel?.isPrivate || selectedChannel.members.includes(person.id) || person.systemRole === 'admin'));

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [channelResult, membershipResult, conversationResult, participantResult] = await Promise.all([
      supabase.from('channels').select('*').order('created_at', { ascending: true }),
      supabase.from('channel_members').select('channel_id,user_id'),
      supabase.from('conversations').select('id,type,name').order('created_at', { ascending: false }),
      supabase.from('conversation_participants').select('conversation_id,user_id'),
    ]);
    const firstError = channelResult.error || membershipResult.error || conversationResult.error || participantResult.error;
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
        const peer = usersRef.current.find((user) => memberIds.includes(user.id) && user.id !== currentUser.id);
        return {
          id: row.id,
          type: group ? 'group' : 'direct',
          name: group ? row.name || 'Group chat' : peer?.name || 'Direct message',
          avatar: group ? undefined : peer?.avatar,
          participants: memberIds,
          unreadCount: 0,
        };
      });

    setChannels(loadedChannels);
    setConversations(loadedConversations);
    const requested = new URLSearchParams(window.location.search).get('c');
    const requestedChannel = loadedChannels.find((channel) => channel.id === requested);
    const requestedConversation = loadedConversations.find((conversation) => conversation.id === requested);
    if (!targetRef.current) setMobileShowingConversation(Boolean(requestedChannel || requestedConversation));
    const nextKind = requestedChannel || (!requestedConversation && !loadedConversations.length) ? 'channel' : 'conversation';
    const nextId = requestedChannel?.id || requestedConversation?.id || loadedConversations[0]?.id || loadedChannels[0]?.id || '';
    setSelectedKind(nextKind);
    if (targetRef.current !== nextId) {
      loadedTargetRef.current = '';
      setMessages([]);
      setLoadedTarget('');
    }
    targetRef.current = nextId;
    setSelectedId(nextId);
    setLoading(false);
  }, [currentUser.id, currentUser.systemRole]);

  useEffect(() => { void load(); }, [load]);

  const previewTargets = useMemo(() => [...channels, ...conversations].map(({ id }) => id).join('\n'), [channels, conversations]);
  useEffect(() => {
    if (!previewTargets) return;
    let active = true;
    const targets = new Set(previewTargets.split('\n'));
    void supabase.from('messages').select('id,conversation_id,sender_id,sender_name,text,timestamp,created_at,attachments,deleted_at,parent_id,is_call_record,poll')
      .in('conversation_id', [...targets]).is('parent_id', null).is('deleted_at', null)
      .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(120)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { setPreviewError(true); return; }
        const next: Record<string, Message> = {};
        for (const row of (data ?? []) as MessageRow[]) {
          if (targets.has(row.conversation_id) && !row.deleted_at && !row.parent_id && !next[row.conversation_id]) {
            next[row.conversation_id] = messageFromRow(row);
          }
        }
        setRecentMessages(next);
        setPreviewError(false);
      });
    return () => { active = false; };
  }, [previewTargets, previewRevision]);

  const refreshUnread = useCallback(async () => {
    const request = ++unreadGeneration.current;
    const { data, error } = await supabase.rpc('chat_unread_counts');
    if (request !== unreadGeneration.current) return;
    if (error) {
      setUnreadError(`Unread counts are unavailable: ${error.message}`);
      return;
    }
    const rows = (data ?? []) as { conversation_id: string; unread_count: number }[];
    setUnread(Object.fromEntries(rows.map((row) => [row.conversation_id, Number(row.unread_count)])));
    setUnreadError('');
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let previewTimer: ReturnType<typeof setTimeout>;
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { void refreshUnread(); }, 160); };
    const schedulePreviews = () => {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => setPreviewRevision((value) => value + 1), 160);
    };
    void refreshUnread();
    const subscription = supabase.channel('flown-chat-messages')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (event) => {
        schedule();
        const row = event.new as Partial<MessageRow>;
        const id = (event.old as Partial<MessageRow>).id;
        if (event.eventType === 'DELETE' || (row.conversation_id && !row.parent_id && (
          event.eventType === 'INSERT' || row.conversation_id !== targetRef.current || row.deleted_at
        ))) schedulePreviews();
        if (event.eventType === 'DELETE' && id) {
          setMessages((previous) => previous.filter((message) => message.id !== id));
          setReplies((previous) => previous.filter((message) => message.id !== id));
          setChange((value) => value + 1);
        } else if (row.conversation_id === targetRef.current) {
          if (event.eventType === 'UPDATE') {
            const message = messageFromRow(row as MessageRow);
            setMessages((previous) => previous.map((current) => current.id === message.id ? message : current));
            setReplies((previous) => previous.map((current) => current.id === message.id ? message : current));
            if (!message.isDeleted && loadedTargetRef.current === row.conversation_id) return;
          }
          setChange((value) => value + 1);
        }
      })
      .subscribe((status) => { if (status === 'SUBSCRIBED') { schedule(); schedulePreviews(); setChange((value) => value + 1); } });
    return () => { clearTimeout(timer); clearTimeout(previewTimer); unreadGeneration.current++; void supabase.removeChannel(subscription); };
  }, [refreshUnread]);

  useEffect(() => {
    if (!selectedId) return;
    const generation = ++messageGeneration.current;
    const refresh = async () => {
      const { data, error } = await supabase.from('messages').select(messageColumns)
        .eq('conversation_id', selectedId).is('parent_id', null)
        .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(historyPageSize + 1);
      if (generation !== messageGeneration.current || targetRef.current !== selectedId) return;
      if (error) { setHistoryError(`Messages could not be loaded: ${error.message}`); return; }
      const rows = ((data ?? []) as MessageRow[]).filter((row) => row.conversation_id === selectedId && !row.parent_id);
      const latest = rows.slice(0, historyPageSize).reverse().map(messageFromRow);
      const firstPage = loadedTargetRef.current !== selectedId;
      if (firstPage) setHasOlder(rows.length > historyPageSize);
      setMessages((previous) => {
        if (firstPage || !latest.length) return latest;
        const start = previous.findIndex((message) => message.id === latest[0].id);
        if (start >= 0) return [...previous.slice(0, start), ...latest];
        const ids = new Set(latest.map((message) => message.id));
        return [...previous.filter((message) => !ids.has(message.id)), ...latest];
      });
      loadedTargetRef.current = selectedId;
      setLoadedTarget(selectedId);
      setHistoryError('');
    };
    void refresh();
    return () => { messageGeneration.current++; };
  }, [selectedId, change]);

  const parentIds = visibleMessages.map((message) => message.id).join('\n');
  useEffect(() => {
    if (!parentIds) return;
    let active = true;
    void supabase.rpc('chat_thread_counts', { p_conversation_id: selectedId, p_parent_ids: parentIds.split('\n') }).then(({ data, error }) => {
      if (!active) return;
      if (error) { setReplyCountsError(`Reply counts are unavailable: ${error.message}`); return; }
      const rows = (data ?? []) as { parent_id: string; reply_count: number }[];
      setReplyCounts(Object.fromEntries(rows.map((row) => [row.parent_id, Number(row.reply_count)])));
      setReplyCountsError('');
    });
    return () => { active = false; };
  }, [selectedId, parentIds, change]);

  const threadId = thread?.id;
  useEffect(() => {
    if (!threadId) return;
    let active = true;
    const loadReplies = async () => {
      const collected: Message[] = [];
      const batchSize = 250;
      for (let offset = 0; active; offset += batchSize) {
        const { data, error } = await supabase.from('messages').select(messageColumns)
          .eq('conversation_id', selectedId).eq('parent_id', threadId)
          .order('created_at', { ascending: true, nullsFirst: false }).order('id', { ascending: true }).range(offset, offset + batchSize - 1);
        if (!active) return;
        if (error) { setThreadError(`Replies could not be loaded: ${error.message}`); setThreadLoading(false); return; }
        const rows = (data ?? []) as MessageRow[];
        collected.push(...rows.filter((row) => row.conversation_id === selectedId && row.parent_id === threadId).map(messageFromRow));
        if (rows.length < batchSize) break;
      }
      if (!active) return;
      setReplies(collected);
      setThreadError('');
      setThreadLoading(false);
    };
    void loadReplies();
    return () => { active = false; };
  }, [selectedId, threadId, change]);

  useEffect(() => {
    const update = () => setActiveDocument(!document.hidden && document.hasFocus());
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  const markRead = useCallback(async (id: string, parentId: string | null = null, messageIds: string[] | null = null) => {
    const { error } = await supabase.rpc('chat_mark_read', { p_conversation_id: id, p_parent_id: parentId, p_message_ids: messageIds });
    if (error) { setActionError(`Could not mark conversation as read: ${error.message}`); return; }
    const ids = messageIds && new Set(messageIds);
    const mark = (items: Message[]) => items.map((message) => message.conversationId === id && !message.isDeleted
      && (!ids || ids.has(message.id)) && !message.seenBy.includes(currentUser.id) ? { ...message, seenBy: [...message.seenBy, currentUser.id] } : message);
    setMessages(mark);
    setReplies(mark);
    void refreshUnread();
  }, [currentUser.id, refreshUnread]);

  const unreadVisible = (threadId ? replies : visibleMessages).filter((message) => !message.isDeleted
    && message.senderId !== currentUser.id && !message.seenBy.includes(currentUser.id)).map((message) => message.id).join('\n');
  const unreadView = threadId || selectedId;
  useLayoutEffect(() => {
    if (unreadView && unreadVisible && (!mobile || mobileShowingConversation)) {
      setUnreadStart((current) => current?.view === unreadView ? current : { view: unreadView, id: unreadVisible.split('\n')[0] });
    }
  }, [unreadView, unreadVisible, mobile, mobileShowingConversation]);
  useEffect(() => {
    if (!selectedId || !unreadVisible || !activeDocument || !atLatest || (mobile && !mobileShowingConversation) || loadedTarget !== selectedId) return;
    const timer = setTimeout(() => { void markRead(selectedId, threadId ?? null, unreadVisible.split('\n')); }, 250);
    return () => clearTimeout(timer);
  }, [selectedId, unreadVisible, activeDocument, atLatest, mobile, mobileShowingConversation, loadedTarget, threadId, markRead, readRetry]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const pendingJump = pendingThreadJump.current;
    const match = pendingJump ? document.getElementById(`chat-${pendingJump}`) : null;
    if (match && list.contains(match)) {
      pendingThreadJump.current = undefined;
      match.scrollIntoView({ block: 'nearest' });
      match.focus({ preventScroll: true });
    } else if (scrollRestore.current) {
      list.scrollTop = scrollRestore.current.top + list.scrollHeight - scrollRestore.current.height;
      scrollRestore.current = undefined;
    } else if (!threadId && timelinePosition.current !== undefined) {
      list.scrollTop = timelinePosition.current;
      timelinePosition.current = undefined;
    } else if (stickToLatest.current) list.scrollTop = list.scrollHeight;
    const latest = list.scrollHeight - list.clientHeight - list.scrollTop < 56;
    stickToLatest.current = latest;
    setAtLatest(latest);
  }, [messages, replies, mobileShowingConversation, threadId, loadedTarget, unreadStart]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stickToLatest.current && list.clientHeight) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const field = composerRef.current;
    if (!field || window.CSS?.supports('field-sizing', 'content')) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [composerKey, draft, mobileShowingConversation]);

  const jumpToLatest = () => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    stickToLatest.current = true;
    setAtLatest(true);
    setReadRetry((value) => value + 1);
  };

  const loadOlder = async () => {
    const oldest = visibleMessages[0];
    if (!oldest || loadingOlder) return;
    const id = selectedId;
    const generation = viewGeneration.current;
    setLoadingOlder(true);
    const query = supabase.from('messages').select(messageColumns).eq('conversation_id', id).is('parent_id', null);
    const older = oldest.createdAt
      ? query.or(`created_at.lt.${postgrestValue(oldest.createdAt)},and(created_at.eq.${postgrestValue(oldest.createdAt)},id.lt.${postgrestValue(oldest.id)}),created_at.is.null`)
      : query.is('created_at', null).lt('id', oldest.id);
    const { data, error } = await older
      .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(historyPageSize + 1);
    if (viewGeneration.current !== generation) return;
    setLoadingOlder(false);
    if (error) { setHistoryError(`Older messages could not be loaded: ${error.message}`); return; }
    const rows = (data ?? []) as MessageRow[];
    const list = listRef.current;
    if (list) scrollRestore.current = { top: list.scrollTop, height: list.scrollHeight };
    setMessages((current) => {
      const ids = new Set(current.map((message) => message.id));
      return [...rows.slice(0, historyPageSize).filter((row) => !ids.has(row.id)).reverse().map(messageFromRow), ...current];
    });
    setHasOlder(rows.length > historyPageSize);
    setHistoryError('');
  };

  const selectTarget = (id: string, kind: 'channel' | 'conversation') => {
    setShowNewMenu(false);
    setChatMenu(undefined);
    setPinsPanel(undefined);
    setFormatAnchor(undefined);
    if (id !== targetRef.current) {
      setUnreadStart(undefined);
      viewGeneration.current++;
      setThread(undefined);
      threadRef.current = undefined;
      loadedTargetRef.current = '';
      stickToLatest.current = true;
      timelinePosition.current = undefined;
      scrollRestore.current = undefined;
      setHasOlder(false);
      setLoadingOlder(false);
      setReplyCounts({});
      setReplyCountsError('');
      setHistoryError('');
      setActionError('');
      setNotice('');
      setFileError('');
      setSendError('');
      setDownloadError('');
      setShowDetails(false);
      setShowSearch(false);
      pendingThreadJump.current = undefined;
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

  const openThread = (message: Message, fromSearch = false, replyId?: string) => {
    viewGeneration.current++;
    setLoadingOlder(false);
    threadTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    if (!threadRef.current) timelinePosition.current = listRef.current?.scrollTop;
    threadRef.current = message.id;
    pendingThreadJump.current = replyId;
    if (listRef.current) listRef.current.scrollTop = 0;
    stickToLatest.current = false;
    setThread(message);
    setReplies([]);
    setThreadError('');
    setThreadLoading(true);
    setFileError('');
    setSendError('');
    setActionError('');
    setNotice('');
    reportTyping(false);
    requestAnimationFrame(() => {
      if (threadRef.current !== message.id) return;
      if (!fromSearch) composerRef.current?.focus({ preventScroll: true });
      else if (!replyId) document.getElementById(`chat-${message.id}`)?.focus({ preventScroll: true });
    });
  };

  const closeThread = () => {
    viewGeneration.current++;
    threadRef.current = undefined;
    pendingThreadJump.current = undefined;
    setThread(undefined);
    setReplies([]);
    setSendError('');
    setFileError('');
    setActionError('');
    setNotice('');
    reportTyping(false);
    requestAnimationFrame(() => {
      if (threadRef.current) return;
      const trigger = threadTrigger.current;
      const message = document.getElementById(trigger?.closest('article')?.id ?? '');
      const button = message && [...message.querySelectorAll('button')].find((item) =>
        item.getAttribute('aria-label') === trigger?.getAttribute('aria-label') && !!item.getClientRects().length);
      (button ?? composerRef.current)?.focus({ preventScroll: true });
      threadTrigger.current = undefined;
    });
  };

  const closeSearch = () => { setShowSearch(false); searchRef.current?.focus(); };
  const searchMessages = async (text: string, signal: AbortSignal) => {
    const literal = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const { data, error } = await supabase.from('messages').select(messageColumns)
      .eq('conversation_id', selectedId).is('deleted_at', null).filter('text', 'imatch', literal)
      .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(31).abortSignal(signal);
    if (error) throw new Error(error.message);
    return ((data ?? []) as MessageRow[]).map(messageFromRow);
  };
  const openSearchResult = async (message: Message, signal: AbortSignal) => {
    if (!message.parentId && !threadId && visibleMessages.some(({ id }) => id === message.id)) {
      setShowSearch(false);
      requestAnimationFrame(() => {
        if (targetRef.current !== message.conversationId || threadRef.current) return;
        const row = document.getElementById(`chat-${message.id}`);
        row?.scrollIntoView({ block: 'nearest' });
        row?.focus({ preventScroll: true });
      });
      return;
    }
    const generation = viewGeneration.current;
    let parent = message;
    if (message.parentId) {
      const { data, error } = await supabase.from('messages').select(messageColumns).eq('id', message.parentId)
        .eq('conversation_id', selectedId).is('parent_id', null).abortSignal(signal).single();
      if (signal.aborted || viewGeneration.current !== generation) return;
      if (error) throw new Error(error.message);
      parent = messageFromRow(data as MessageRow);
    }
    setShowSearch(false);
    if (parent.id === threadId) {
      const row = document.getElementById(`chat-${message.id}`);
      row?.scrollIntoView({ block: 'nearest' });
      row?.focus({ preventScroll: true });
      return;
    }
    openThread(parent, true, message.parentId ? message.id : undefined);
  };

  const copy = async (text: string, confirmation: string) => {
    setNotice('');
    setActionError('');
    try {
      await navigator.clipboard.writeText(text);
      setNotice(confirmation);
    } catch (error) {
      setActionError(`Could not copy to the clipboard: ${error instanceof Error ? error.message : 'Clipboard unavailable'}`);
    }
  };

  const copyConversationLink = (id: string) => {
    const url = new URL('/chat', window.location.origin);
    url.searchParams.set('c', id);
    void copy(url.href, 'Conversation link copied.');
  };

  const updateMessage = (id: string, update: (message: Message) => Message) => {
    const apply = (messages: Message[]) => messages.map((message) => message.id === id ? update(message) : message);
    setMessages(apply);
    setReplies(apply);
  };

  const messageAction = async (message: Message, label: string, action: () => PromiseLike<{ error: { message: string } | null }>) => {
    if (actionPending.current.has(message.id)) return false;
    actionPending.current.add(message.id);
    setActionError('');
    try {
      const { error } = await action();
      if (error) throw new Error(error.message);
      return true;
    } catch (error) {
      if (targetRef.current === message.conversationId) setActionError(`Could not ${label}: ${error instanceof Error ? error.message : 'Unknown error'}`);
      return false;
    } finally {
      actionPending.current.delete(message.id);
    }
  };

  const reactTo = (message: Message, emoji: string) => messageAction(message, 'change reaction', async () => {
    const { data, error } = await supabase.rpc('toggle_message_reaction', { p_message_id: message.id, p_emoji: emoji });
    if (!error && Array.isArray(data)) updateMessage(message.id, (current) => current.isDeleted ? current : { ...current, reactions: data as Message['reactions'] });
    return { error };
  });

  const editMessage = (message: Message, text: string) => messageAction(message, 'edit message', async () => {
    const { data, error } = await supabase.from('messages').update({ text }).eq('id', message.id)
      .eq('sender_id', currentUser.id).eq('conversation_id', message.conversationId).is('deleted_at', null).select(messageColumns).single();
    if (!error && data) updateMessage(message.id, () => messageFromRow(data as MessageRow));
    return { error };
  });

  const deleteMessage = async (message: Message) => {
    if (!await confirm({ title: 'Delete message?', message: 'The message text and attachments will no longer be shown. Replies will be kept.' })) return;
    const deleted = await messageAction(message, 'delete message', () => supabase.rpc('delete_own_message', { p_message_id: message.id }));
    if (deleted) {
      updateMessage(message.id, (current) => ({ ...current, isDeleted: true, text: 'Message deleted', attachments: [], reactions: [] }));
      setChange((value) => value + 1);
    }
  };

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if ((!text && !files.length) || !selectedId || sending) return;
    const targetId = selectedId;
    const parentId = threadId;
    const draftKey = composerKey;
    const isSameView = () => targetRef.current === targetId && threadRef.current === parentId;
    const messageId = `msg-${crypto.randomUUID()}`;
    const attachments: Attachment[] = [];
    setSending(true);
    setSendError('');
    reportTyping(false);
    try {
      for (const file of files) attachments.push(await uploadChatAttachment(file, currentUser.id, targetId, messageId));
    } catch (error) {
      const paths = attachments.flatMap(({ storagePath }) => storagePath ? [storagePath] : []);
      if (paths.length) {
        const cleanup = await supabase.storage.from(CHAT_ATTACHMENT_BUCKET).remove(paths);
        if (cleanup.error) console.warn('Could not remove incomplete chat attachments:', cleanup.error.message);
      }
      if (isSameView()) setSendError(error instanceof Error ? error.message : 'Could not upload the attachments.');
      setSending(false);
      return;
    }
    const { data, error } = await supabase.from('messages').insert({
      id: messageId,
      conversation_id: targetId,
      parent_id: parentId ?? null,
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
      if (isSameView()) setSendError(`Message could not be sent: ${error.message}`);
      setSending(false);
      return;
    }
    setSending(false);
    if (data) {
      const saved = messageFromRow(data as MessageRow);
      if (isSameView()) {
        jumpToLatest();
        const append = (current: Message[]) => current.some((message) => message.id === saved.id) ? current : [...current, saved];
        if (parentId) setReplies(append); else setMessages(append);
      }
      if (parentId && targetRef.current === targetId) setChange((value) => value + 1);
    }
    setDrafts((current) => current[draftKey] === draft ? { ...current, [draftKey]: '' } : current);
    setPendingFiles((current) => ({ ...current, [draftKey]: (current[draftKey] ?? []).filter((file) => !files.includes(file)) }));
  };

  const pickFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    const oversized = picked.filter((file) => file.size > CHAT_FILE_LIMIT);
    setFileError(oversized.length ? `Files must be 20 MB or smaller: ${oversized.map((file) => file.name).join(', ')}` : '');
    setPendingFiles((current) => ({ ...current, [composerKey]: [...(current[composerKey] ?? []), ...picked.filter((file) => file.size <= CHAT_FILE_LIMIT)] }));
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
  const favoriteIds = new Set(sidebar.favorites);
  const pinnedChats = sidebar.pinnedChats.flatMap((id) => conversations.filter((conversation) => conversation.id === id));
  const pinnedMessageIds = sidebar.pinnedMessages[selectedId] ?? [];
  const orderRanks = new Map(sidebar.order.map((id, index) => [id, index]));
  const orderedChannels = [...channels].sort((a, b) => (orderRanks.get(a.id) ?? Infinity) - (orderRanks.get(b.id) ?? Infinity) || 0);
  const favorites = orderedChannels.filter((channel) => favoriteIds.has(channel.id));
  const publicChannels = orderedChannels.filter((channel) => !favoriteIds.has(channel.id) && !channel.isPrivate);
  const privateChannels = orderedChannels.filter((channel) => !favoriteIds.has(channel.id) && channel.isPrivate);
  const channelGroup = (id: string) => [favorites, publicChannels, privateChannels].find((group) => group.some((channel) => channel.id === id)) ?? [];
  const saveSidebar = (next: SidebarPreferences) => {
    setSidebar(next);
    try { localStorage.setItem(sidebarKey, JSON.stringify(next)); setSidebarError(''); }
    catch { setSidebarError('Chat preferences could not be saved on this device.'); }
  };
  const togglePin = (ids: string[], id: string) => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
  const toggleMessagePin = (id: string) => {
    const ids = togglePin(pinnedMessageIds, id);
    const pinnedMessages = { ...sidebar.pinnedMessages };
    if (ids.length) pinnedMessages[selectedId] = ids;
    else delete pinnedMessages[selectedId];
    saveSidebar({ ...sidebar, pinnedMessages });
  };
  const openPins = async (anchor: HTMLButtonElement) => {
    if (pinsPanel) { setPinsPanel(undefined); return; }
    const panel = { anchor, targetId: selectedId };
    setPinsPanel(panel);
    const { data, error } = await supabase.from('messages').select(messageColumns)
      .eq('conversation_id', selectedId).is('deleted_at', null).in('id', pinnedMessageIds);
    setPinsPanel((current) => current === panel ? {
      ...panel, messages: ((data ?? []) as MessageRow[]).map(messageFromRow),
      error: error ? `Could not load pinned messages: ${error.message}` : undefined,
    } : current);
  };
  const toggleFavorite = (id: string) => {
    saveSidebar({ ...sidebar, favorites: favoriteIds.has(id) ? sidebar.favorites.filter((item) => item !== id) : [...sidebar.favorites, id] });
    setCollapsed((current) => ({ ...current, [favoriteIds.has(id) ? 'channels' : 'favorites']: false }));
  };
  const moveChannel = (id: string, direction: -1 | 1) => {
    const group = channelGroup(id);
    const neighbor = group[group.findIndex((channel) => channel.id === id) + direction];
    if (!neighbor) return;
    saveSidebar({
      ...sidebar,
      order: orderedChannels.map((channel) => channel.id === id ? neighbor.id : channel.id === neighbor.id ? id : channel.id),
    });
  };
  const setDraft = (value: string) => {
    setDrafts((current) => ({ ...current, [composerKey]: value }));
    reportTyping(Boolean(value.trim()));
  };
  const formatDraft = (kind: keyof typeof chatFormats) => {
    const field = composerRef.current;
    if (!field) return;
    const [marker, placeholder] = chatFormats[kind];
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const selected = draft.slice(start, end);
    const content = selected || placeholder;
    const marked = content.split('\n').map((line) => line.trim() ? `${marker}${line}${marker}` : line).join('\n');
    if (draft.length + marked.length - selected.length > field.maxLength || marked === selected) {
      field.focus();
      return;
    }
    const next = draft.slice(0, start) + marked + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      if (composerRef.current !== field) return;
      field.focus({ preventScroll: true });
      if (selected) field.setSelectionRange(start + marked.length, start + marked.length);
      else field.setSelectionRange(start + marker.length, start + marker.length + content.length);
    });
  };
  const targetPerson = (item: Channel | Conversation) => 'participants' in item && item.type === 'direct'
    ? users.find((user) => user.id !== currentUser.id && item.participants.includes(user.id)) : undefined;
  const targetName = (item: Channel | Conversation) => {
    const person = targetPerson(item);
    return person && isFlownAI(person.name, person.role, person.id) ? chatAIName : person?.name || item.name;
  };
  const filterQuery = sidebarSearch.trim().toLocaleLowerCase().replace(/^#/, '');
  const latestMessage = visibleMessages.reduce<Message | undefined>((last, message) => message.isDeleted ? last : message, undefined);
  const targetPreview = (item: Channel | Conversation) => loadedTarget === item.id ? latestMessage : recentMessages[item.id];
  // Matches names and each conversation's latest message; full history search lives in the conversation header.
  const filteredTargets = filterQuery ? [...conversations, ...orderedChannels].filter((item) => {
    const preview = targetPreview(item);
    return targetName(item).toLocaleLowerCase().includes(filterQuery)
      || (!!preview && previewText(preview).toLocaleLowerCase().includes(filterQuery));
  }) : null;
  const renderTarget = (item: Channel | Conversation, kind: 'channel' | 'conversation') => {
    const channel = 'isPrivate' in item ? item : undefined;
    const dm = targetPerson(item);
    const ai = !!dm && isFlownAI(dm.name, dm.role, dm.id);
    const name = targetName(item);
    const count = unread?.[item.id] ?? 0;
    const active = item.id === selectedId;
    const preview = targetPreview(item);
    const excerpt = preview && previewText(preview);
    const Icon = channel ? channel.isPrivate ? LockKeyhole : Hash : Users;
    return <div className="chat-target" key={item.id} data-kind={kind} data-selected={active ? '' : undefined} data-unread={count ? '' : undefined}>
      <button type="button" onClick={() => selectTarget(item.id, kind)} aria-current={active ? 'page' : undefined} className="chat-row">
        {channel ? <span className="chat-channel-icon" role="img" aria-label={channel.isPrivate ? 'Private channel' : 'Public channel'}>
          {channel.imageUrl ? <ChatAvatar name={name} src={channel.imageUrl} fallback={<Icon />} /> : <Icon />}
          {channel.imageUrl && channel.isPrivate && <LockKeyhole className="chat-channel-lock" />}
        </span> : <ChatAvatar name={name} src={dm?.avatar} ai={ai} online={dm?.status ? dm.status === 'online' : undefined} fallback={!dm ? <Icon /> : undefined} />}
        <span className="chat-row-copy">
          <span className="chat-row-name truncate">{name}</span>
          {(excerpt || !channel) && <span className="chat-row-detail truncate">{excerpt ? (preview?.senderId === currentUser.id ? `You: ${excerpt}` : excerpt) : ai ? 'Flown assistant' : dm ? 'Direct message' : 'Group message'}</span>}
        </span>
        {(preview || count > 0) && <span className="chat-row-meta">
          {preview && <time dateTime={preview.createdAt}>{previewTime(preview)}</time>}
          {count > 0 && <span className="chat-unread" aria-label={`${count} unread`}>{count > 99 ? '99+' : count}</span>}
        </span>}
      </button>
      <button id={`chat-target-menu-${item.id}`} type="button" className="chat-control chat-target-menu" aria-label={`More options for ${name}`} title={`More options for ${name}`} aria-expanded={chatMenu?.anchor.id === `chat-target-menu-${item.id}`}
        onClick={(event) => setChatMenu(chatMenu?.anchor === event.currentTarget ? undefined : { id: item.id, kind, name, anchor: event.currentTarget })}><MoreHorizontal /></button>
    </div>;
  };
  const displayed = threadParent ? replies : visibleMessages;
  const lastOwn = displayed.reduce<Message | undefined>((last, message) => message.senderId === currentUser.id && !message.isDeleted ? message : last, undefined);
  const renderMessage = (message: Message, previous?: Message, enableThread = false) => <ChatMessage
    key={message.id} message={message} grouped={continuesGroup(previous, message)} userId={currentUser.id}
    readerCount={lastOwn?.id === message.id ? new Set(message.seenBy.filter((id) => id !== currentUser.id)).size : 0}
    avatar={users.find((user) => user.id === message.senderId)?.avatar} replyCount={enableThread ? replyCounts[message.id] : undefined}
    pinned={pinnedMessageIds.includes(message.id)} onPin={() => toggleMessagePin(message.id)}
    onThread={enableThread && (!message.isDeleted || replyCounts[message.id] > 0) ? () => openThread(message) : undefined}
    onReact={(emoji) => { void reactTo(message, emoji); }} onCopy={() => { void copy(message.text, 'Message copied.'); }}
    onEdit={(text) => editMessage(message, text)} onDelete={() => { void deleteMessage(message); }} onDownload={(attachment) => { void download(attachment); }}
  />;
  const groupUnread = (items: (Channel | Conversation)[]) => items.reduce((sum, item) => sum + (unread?.[item.id] ?? 0), 0);
  const channelUnread = groupUnread([...publicChannels, ...privateChannels]);
  const directUnread = groupUnread(conversations);
  const shownReplyCount = replies.filter((message) => !message.isDeleted).length;
  const menuChannels = chatMenu?.kind === 'channel' ? channelGroup(chatMenu.id) : [];
  const menuChannelIndex = menuChannels.findIndex((channel) => channel.id === chatMenu?.id);
  const closeChatMenu = () => { chatMenu?.anchor.focus(); setChatMenu(undefined); };

  return (
    <main className="flown-chat flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <aside className={`chat-sidebar ${mobileShowingConversation ? 'hidden' : 'flex'} w-full shrink-0 flex-col md:flex`}>
        <header className="chat-header chat-sidebar-header flex shrink-0 items-center justify-between">
          <SidebarTitle className="chat-sidebar-title">Messages</SidebarTitle>
          <div className="flex items-center gap-1">
            {unreadError && <button type="button" className="chat-control chat-small" aria-label="Unread counts unavailable. Refresh" title={unreadError} onClick={() => void refreshUnread()}><RefreshCw /></button>}
            <button ref={newChatRef} type="button" aria-label="New chat" title="New chat" aria-expanded={currentUser.systemRole === 'admin' ? showNewMenu : undefined} onClick={() => currentUser.systemRole === 'admin' ? setShowNewMenu((open) => !open) : beginCreate('message')} className="chat-control chat-new"><MessageSquarePlus /></button>
            {showNewMenu && newChatRef.current && <ChatPopover anchor={newChatRef.current} label="Create in Chat" onClose={() => setShowNewMenu(false)}>
              <button type="button" onClick={() => beginCreate('message')} className="chat-menu-item"><MessageSquarePlus />New direct message</button>
              {currentUser.systemRole === 'admin' && <button type="button" onClick={() => beginCreate('channel')} className="chat-menu-item"><Hash />Create a channel</button>}
            </ChatPopover>}
          </div>
        </header>
        <div className="chat-sidebar-find">
          <Search aria-hidden="true" />
          <input type="search" aria-label="Search messages and people" placeholder="Search messages and people" value={sidebarSearch} onChange={(event) => { setSidebarSearch(event.target.value); setChatMenu(undefined); }} />
          {sidebarSearch && <button type="button" className="chat-control" aria-label="Clear conversation filter" onClick={() => setSidebarSearch('')}><X /></button>}
        </div>
        <nav aria-label="Channels and direct messages" className="chat-scroll chat-nav min-h-0 flex-1 overflow-y-auto">
          {loading && <p role="status" className="px-2 py-4 text-sm text-[var(--text-muted)]">Loading chat…</p>}
          {loadError && <p role="alert" className="px-2 py-3 text-sm text-[var(--chat-error)]">{loadError}</p>}
          {sidebarError && <p role="alert" className="px-2 py-2 text-xs text-[var(--chat-error)]">{sidebarError}</p>}
          {previewError && <p role="status" className="chat-sidebar-note">Message previews unavailable.</p>}
          {!loading && !loadError && (filteredTargets ? <>
            {filteredTargets.map((item) => renderTarget(item, 'isPrivate' in item ? 'channel' : 'conversation'))}
            {filteredTargets.length === 0 && <p role="status" className="chat-sidebar-note">No conversations match.</p>}
          </> : <>
            {pinnedChats.length > 0 && <section className="chat-pins" aria-label="Pinned chats">
              <h2>Pinned</h2>
              <div className="chat-pin-strip">{pinnedChats.map((conversation) => {
                const person = targetPerson(conversation);
                const ai = !!person && isFlownAI(person.name, person.role, person.id);
                const name = ai ? chatAIName : person?.name || conversation.name;
                const count = unread?.[conversation.id] ?? 0;
                return <button key={conversation.id} type="button" className="chat-pin-person" aria-label={`Open pinned chat with ${name}${count ? `, ${count} unread` : ''}`} aria-pressed={conversation.id === selectedId} onClick={() => selectTarget(conversation.id, 'conversation')}>
                  <span className="chat-pin-avatar"><ChatAvatar name={name} ai={ai} src={person?.avatar || conversation.avatar} fallback={person ? undefined : <Users />} />{count > 0 && <span className="chat-unread">{count > 99 ? '99+' : count}</span>}</span>
                  <span className="truncate">{name}</span>
                </button>;
              })}</div>
            </section>}
            <details open={!collapsed.direct} onToggle={(event) => {
              const closed = !event.currentTarget.open;
              setCollapsed((current) => current.direct === closed ? current : { ...current, direct: closed });
            }} className="chat-nav-group chat-direct-group">
              <summary><ChevronRight aria-hidden="true" />Direct messages{collapsed.direct && directUnread > 0 && <span className="chat-unread" aria-label={`${directUnread} unread in direct messages`}>{directUnread}</span>}</summary>
              <div className="space-y-0.5">
                {conversations.map((conversation) => renderTarget(conversation, 'conversation'))}
                {!conversations.length && <button type="button" className="chat-text-button" onClick={() => beginCreate('message')}><Plus aria-hidden="true" />Start a conversation</button>}
              </div>
            </details>
            {favorites.length > 0 && <details open={!collapsed.favorites} onToggle={(event) => {
              const closed = !event.currentTarget.open;
              setCollapsed((current) => current.favorites === closed ? current : { ...current, favorites: closed });
            }} className="chat-nav-group mb-3">
              <summary><ChevronRight aria-hidden="true" />Favorites{collapsed.favorites && groupUnread(favorites) > 0 && <span className="chat-unread">{groupUnread(favorites)}</span>}</summary>
              <div className="space-y-0.5">{favorites.map((channel) => renderTarget(channel, 'channel'))}</div>
            </details>}
            <details open={!collapsed.channels} onToggle={(event) => {
              const closed = !event.currentTarget.open;
              setCollapsed((current) => current.channels === closed ? current : { ...current, channels: closed });
            }} className="chat-nav-group">
              <summary><ChevronRight aria-hidden="true" />Channels{collapsed.channels && channelUnread > 0 && <span className="chat-unread" aria-label={`${channelUnread} unread in channels`}>{channelUnread}</span>}</summary>
              <div className="space-y-0.5">
                {publicChannels.map((channel) => renderTarget(channel, 'channel'))}
                {!!privateChannels.length && <div className={publicChannels.length ? 'chat-private-group' : undefined}>{privateChannels.map((channel) => renderTarget(channel, 'channel'))}</div>}
                {!channels.length && <p className="px-2 py-2 text-xs text-[var(--text-muted)]">No channels are available.</p>}
                {!!channels.length && !publicChannels.length && !privateChannels.length && <p className="px-2 py-2 text-xs text-[var(--text-muted)]">All channels are in Favorites.</p>}
              </div>
            </details>
          </>)}
        </nav>
      </aside>
      {chatMenu && <ChatPopover anchor={chatMenu.anchor} label={`Options for ${chatMenu.name}`} onClose={() => setChatMenu(undefined)}>
        <button type="button" className="chat-menu-item" onClick={() => { selectTarget(chatMenu.id, chatMenu.kind); setShowSearch(false); setShowDetails(true); }}><Info />View details</button>
        <button type="button" className="chat-menu-item" onClick={() => { closeChatMenu(); void markRead(chatMenu.id); }}><Check />Mark as read</button>
        <button type="button" className="chat-menu-item" onClick={() => { closeChatMenu(); copyConversationLink(chatMenu.id); }}><Link />Copy conversation link</button>
        {chatMenu.kind === 'conversation' && <button type="button" className="chat-menu-item" onClick={() => {
          closeChatMenu();
          saveSidebar({ ...sidebar, pinnedChats: togglePin(sidebar.pinnedChats, chatMenu.id) });
        }}><Pin />{sidebar.pinnedChats.includes(chatMenu.id) ? 'Unpin chat' : 'Pin chat'}</button>}
        {chatMenu.kind === 'channel' && <div className="chat-menu-section">
          <button type="button" className="chat-menu-item" onClick={() => {
            closeChatMenu();
            toggleFavorite(chatMenu.id);
            requestAnimationFrame(() => document.getElementById(`chat-target-menu-${chatMenu.id}`)?.focus({ preventScroll: true }));
          }}><Star />{favoriteIds.has(chatMenu.id) ? 'Remove from favorites' : 'Add to favorites'}</button>
          {menuChannels.length > 1 && <>
            <button type="button" className="chat-menu-item" disabled={menuChannelIndex <= 0} onClick={() => { closeChatMenu(); moveChannel(chatMenu.id, -1); }}><ArrowUp />Move up</button>
            <button type="button" className="chat-menu-item" disabled={menuChannelIndex >= menuChannels.length - 1} onClick={() => { closeChatMenu(); moveChannel(chatMenu.id, 1); }}><ArrowDown />Move down</button>
          </>}
        </div>}
      </ChatPopover>}

      <section className={`${mobileShowingConversation ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col md:flex`} aria-label={title}>
        <header className="chat-header chat-conversation-header chat-gutter relative flex shrink-0 items-center" onKeyDown={(event) => { if (showDetails && event.key === 'Escape') { event.stopPropagation(); setShowDetails(false); detailsRef.current?.focus(); } }}>
          {threadParent ? <button type="button" aria-label="Back to conversation" title="Back to conversation" onClick={closeThread} className="chat-control"><ArrowLeft /></button>
            : <button type="button" aria-label="Back to chat list" onClick={() => { setMobileShowingConversation(false); setShowDetails(false); setShowSearch(false); }} className="chat-control md:!hidden"><ArrowLeft /></button>}
          {selectedId ? <ChatAvatar name={title} src={selectedChannel?.imageUrl || peer?.avatar || selectedConversation?.avatar} ai={peerAI} online={peer?.status ? peer.status === 'online' : undefined}
            fallback={selectedChannel || !peer ? <TargetIcon /> : undefined} /> : <MessageCircle aria-hidden="true" className="size-5" />}
          <div className="min-w-0 flex-1">
            <h1 className="chat-conversation-title truncate">{threadParent ? 'Thread' : title}</h1>
            {selectedId && <p className="chat-conversation-summary truncate">{threadParent ? `In ${selectedChannel ? '#' : ''}${title}` : description}</p>}
          </div>
          {selectedId && <div className="chat-header-actions">
            {!threadParent && selectedConversation?.type === 'group' && people.length > 0 && <button type="button" className="chat-people"
              aria-label={`View ${people.length} group members`} aria-expanded={showDetails} onClick={() => {
                setShowSearch(false); setChatMenu(undefined); setShowDetails((open) => !open);
              }}>
              {people.slice(0, 3).map((person) => <ChatAvatar key={person.id} name={person.name} src={person.avatar} />)}
              {people.length > 3 && <span>+{people.length - 3}</span>}
            </button>}
            {pinnedMessageIds.length > 0 && <button type="button" className="chat-control" aria-label="Pinned messages" title="Pinned messages" aria-expanded={!!pinsPanel} onClick={(event) => void openPins(event.currentTarget)}><Pin /></button>}
            <button ref={searchRef} type="button" className="chat-control" aria-label="Search conversation" title="Search conversation" aria-expanded={showSearch} onClick={() => { setShowDetails(false); setShowSearch((open) => !open); }}><Search /></button>
            <button ref={detailsRef} type="button" className="chat-control" aria-label="Conversation settings" title="Conversation settings" aria-expanded={showDetails || chatMenu?.anchor.dataset.chatHeaderMenu !== undefined} data-chat-header-menu onClick={(event) => {
              if (showDetails) { setShowDetails(false); return; }
              setChatMenu(chatMenu?.anchor === event.currentTarget ? undefined : { id: selectedId, kind: selectedKind, name: title, anchor: event.currentTarget });
            }}><MoreHorizontal /></button>
          </div>}
          {showDetails && <div className="chat-float chat-details absolute right-3 top-full mt-2 w-80 max-w-[calc(100%-24px)] rounded-lg p-3 text-sm" aria-label="About this conversation" role="region">
            <div className="flex items-start justify-between gap-2 px-1">
              <div className="min-w-0"><h2 className="break-words font-bold">{title}</h2>
                <p className="chat-details-type"><TargetIcon aria-hidden="true" />{conversationType}</p></div>
              <button type="button" className="chat-control chat-small" aria-label="Close conversation details" onClick={() => { setShowDetails(false); detailsRef.current?.focus(); }}><X /></button>
            </div>
            {description !== conversationType && <p className="mt-2 break-words px-1 text-[var(--chat-muted)]">{description}</p>}
            {people.length > 0 && <div className="chat-menu-section mt-3"><h3 className="px-1 text-xs font-semibold text-[var(--chat-muted)]">{selectedChannel && !selectedChannel.isPrivate ? 'Listed members' : 'Members'} · {people.length}</h3><ul className="chat-scroll mt-1 max-h-40 overflow-y-auto">{people.map((person) => {
              const ai = isFlownAI(person.name, person.role, person.id);
              return <li key={person.id} className="flex items-center gap-2 px-1 py-1.5"><ChatAvatar name={person.name} src={person.avatar} ai={ai} online={person.status ? person.status === 'online' : undefined} /><div className="min-w-0"><p className="truncate">{ai ? chatAIName : person.name}</p><p className="chat-meta">{ai ? 'Flown assistant' : presenceLabel(person)}</p></div></li>;
            })}</ul></div>}
            <button type="button" className="chat-menu-item mt-2" onClick={() => copyConversationLink(selectedId)}><Link />Copy conversation link</button>
          </div>}
        </header>
        {pinsPanel?.targetId === selectedId && <ChatPopover anchor={pinsPanel.anchor} label="Pinned messages" onClose={() => setPinsPanel(undefined)}>
          <div className="chat-pinned-messages">
            <h2>Pinned messages</h2>
            <p>Only visible to you on this device.</p>
            {pinsPanel.error ? <p role="alert">{pinsPanel.error}</p> : !pinsPanel.messages ? <p role="status">Loading pins…</p> : <ul>{pinnedMessageIds.map((id) => {
              const message = pinsPanel.messages?.find((item) => item.id === id);
              return <li key={id}>
                {message ? <button type="button" className="chat-menu-item" onClick={() => {
                  setPinsPanel(undefined);
                  pinsPanel.anchor.focus();
                  void openSearchResult(message, new AbortController().signal).catch((error) => {
                    if (targetRef.current === message.conversationId) setActionError(`Could not open pinned message: ${error instanceof Error ? error.message : 'Unknown error'}`);
                  });
                }}><span className="truncate">{message.text || message.poll?.question || message.attachments?.[0]?.name || 'Open message'}</span></button> : <span className="chat-menu-item">Message unavailable</span>}
                <button type="button" className="chat-control" aria-label={`Unpin ${message?.text || 'message'}`} title="Unpin message" onClick={() => {
                  toggleMessagePin(id);
                  if (pinnedMessageIds.length === 1) { setPinsPanel(undefined); detailsRef.current?.focus(); }
                }}><PinOff /></button>
              </li>;
            })}</ul>}
          </div>
        </ChatPopover>}
        {showSearch && <ChatConversationSearch key={selectedId} onSearch={searchMessages} onOpen={openSearchResult} onClose={closeSearch} />}
        <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={listRef} className="chat-scroll chat-feed chat-gutter min-h-0 flex-1 overflow-y-auto" onScroll={(event) => {
          const list = event.currentTarget;
          const latest = list.scrollHeight - list.clientHeight - list.scrollTop < 56;
          stickToLatest.current = latest;
          setAtLatest(latest);
        }}>
          <div className="chat-measure chat-timeline">
            {(loadError || historyError) && <p role="alert" className="text-sm text-[var(--chat-error)]">{loadError || historyError} {!loadedTarget && historyError && <button type="button" className="chat-text-button" onClick={() => setChange((value) => value + 1)}>Retry</button>}</p>}
            {!threadParent && replyCountsError && <p role="alert" className="text-xs text-[var(--chat-error)]">{replyCountsError} <button type="button" className="chat-text-button" onClick={() => setChange((value) => value + 1)}>Retry</button></p>}
            {downloadError && <p role="alert" className="text-sm text-[var(--chat-error)]">{downloadError}</p>}
            {!threadParent && !loadError && !historyError && (loading || (selectedId && loadedTarget !== selectedId))
              ? <p role="status" className="text-sm text-[var(--chat-muted)]">Loading messages…</p>
              : !threadParent && !loadError && !historyError && visibleMessages.length === 0 && <div className="chat-empty">
                <TargetIcon aria-hidden="true" />
                <h2>{selectedId ? 'Say hello' : 'Your conversations'}</h2>
                <p>{selectedId ? 'Send the first message to get things going.' : 'Pick a chat or start a new conversation.'}</p>
              </div>}
            {!threadParent && hasOlder && <button type="button" className="chat-history chat-text-button" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? 'Loading…' : 'Load older messages'}</button>}
            {threadParent && <>
              <div className="chat-thread-parent">{renderMessage(threadParent)}</div>
              <p className="chat-date">{threadLoading || threadError ? 'Replies' : `${shownReplyCount} ${shownReplyCount === 1 ? 'reply' : 'replies'}`}</p>
              {threadLoading && <p role="status" className="text-sm text-[var(--chat-muted)]">Loading replies…</p>}
              {threadError && <p role="alert" className="text-sm text-[var(--chat-error)]">{threadError} <button type="button" className="chat-text-button" onClick={() => { setThreadLoading(true); setChange((value) => value + 1); }}>Retry</button></p>}
            </>}
            {displayed.map((message, index) => {
              const day = messageDay(message);
              const previous = displayed[index - 1];
              const startsUnread = unreadStart?.view === unreadView && unreadStart.id === message.id;
              return <React.Fragment key={message.id}>
                {day !== messageDay(previous) && day && <div className="chat-date"><time dateTime={message.createdAt}>{dateLabel.format(new Date(day))}</time></div>}
                {startsUnread && <div className="chat-date chat-new-messages">New messages</div>}
                {renderMessage(message, startsUnread ? undefined : previous, !threadParent)}
              </React.Fragment>;
            })}
          </div>
        </div>
        {!atLatest && <button type="button" className="chat-jump chat-float" onClick={jumpToLatest}><ArrowDown aria-hidden="true" />Jump to latest</button>}
        </div>
        {(notice || actionError) && <div className="chat-gutter"><p role={actionError ? 'alert' : 'status'} className={`chat-measure pb-1 text-xs ${actionError ? 'text-[var(--chat-error)]' : 'text-[var(--chat-muted)]'}`}>{actionError || notice}</p></div>}
        {selectedId && <form key={composerKey} onSubmit={(event) => void send(event)} className="chat-gutter chat-compose-dock shrink-0">
          <div className="chat-measure">
          {typingPeople.length > 0 && <p role="status" className="chat-typing truncate">{typingPeople.length > 2 ? `${typingPeople.length} people are typing…` : `${typingPeople.map((person) => person.name).join(' and ')} ${typingPeople.length === 1 ? 'is' : 'are'} typing…`}</p>}
          {(sendError || fileError) && <p role="alert" className="mb-2 text-sm text-[var(--chat-error)]">{sendError || fileError}</p>}
          <div className="chat-composer">
            {threadParent && <div className="chat-reply-preview"><span>Replying in thread</span><span className="truncate">{threadParent.senderName}: {threadParent.text || threadParent.poll?.question || (threadParent.isCallRecord ? 'Call' : 'Attachment')}</span></div>}
            {!!files.length && <ul aria-label="Files to attach" className="chat-scroll mx-2.5 mt-1 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">{files.map((file, index) => <ChatAttachmentPreview key={index} file={file} disabled={sending}
              onRemove={() => setPendingFiles((current) => ({ ...current, [composerKey]: (current[composerKey] ?? []).filter((_, position) => position !== index) }))} />)}</ul>}
            <div className="chat-composer-tools">
              <input ref={fileRef} type="file" multiple hidden onChange={pickFiles} />
              <button type="button" disabled={sending} title="Attach files (up to 20 MB each)" aria-label="Attach files (up to 20 MB each)" onClick={() => fileRef.current?.click()} className="chat-control"><Paperclip /></button>
              <textarea ref={composerRef} aria-label={threadParent ? 'Write a reply' : 'Write a message'} aria-describedby="chat-composer-hint" rows={1} maxLength={10000} value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={() => reportTyping(false)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
                  if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
                    const key = event.key.toLowerCase();
                    if (key === 'b' || key === 'i') { event.preventDefault(); formatDraft(key === 'b' ? 'bold' : 'italic'); }
                  }
                }}
                placeholder={threadParent ? 'Reply to this thread…' : `Message ${selectedKind === 'channel' ? `#${title}` : title}…`}
                className="block w-full resize-none bg-transparent outline-none placeholder:text-[var(--chat-muted)]" />
              <button type="button" title="Message tools" aria-label="Message tools" aria-expanded={!!formatAnchor} onPointerDown={(event) => event.preventDefault()} onClick={(event) => setFormatAnchor(formatAnchor ? undefined : event.currentTarget)} className="chat-control"><MoreHorizontal /></button>
              {formatAnchor && <ChatPopover anchor={formatAnchor} label="Message tools" onClose={() => setFormatAnchor(undefined)}>
                {([['bold', 'Bold', Bold], ['italic', 'Italic', Italic], ['code', 'Inline code', Code]] as const).map(([kind, label, Icon]) =>
                  <button type="button" key={kind} title={kind === 'code' ? label : `${label} (${kind === 'bold' ? 'Ctrl/⌘ B' : 'Ctrl/⌘ I'})`} aria-label={label}
                    onClick={() => { setFormatAnchor(undefined); formatDraft(kind); }} className="chat-menu-item"><Icon />{label}</button>)}
                <button type="button" aria-label="Dictate message" onClick={() => {
                  setFormatAnchor(undefined);
                  if (composerRef.current) { composerRef.current.focus(); toggleVoiceInputFor(composerRef.current); }
                }} className="chat-menu-item"><Mic />Dictate message</button>
              </ChatPopover>}
              <span id="chat-composer-hint" className="sr-only">Enter to send. Shift+Enter for a new line.</span>
              <button type="submit" disabled={(!draft.trim() && !files.length) || sending} aria-label={sending ? 'Sending' : threadParent ? 'Send reply' : 'Send message'} title={threadParent ? 'Send reply' : 'Send message'} className="chat-send" data-sending={sending ? '' : undefined}>{sending ? <Loader2 aria-hidden="true" className="chat-send-spinner" /> : <ArrowUp aria-hidden="true" />}</button>
            </div>
          </div>
          </div>
        </form>}
      </section>

      {newKind && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
        <div className="w-full max-w-md rounded-lg border border-[var(--chat-line)] bg-[var(--chat-panel)] p-5">
          <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{newKind === 'channel' ? 'Create a channel' : 'New direct message'}</h2><button type="button" title="Close" aria-label="Close" onClick={() => setNewKind(null)} className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"><X className="h-4 w-4" /></button></div>
          <form onSubmit={(event) => void create(event)} className="space-y-4">
            {newKind === 'channel' ? <>
              <label className="block text-sm"><span className="mb-1.5 block text-[var(--text-body)]">Channel name</span><input required maxLength={80} value={newName} onChange={(event) => setNewName(event.target.value)} className="min-h-10 w-full rounded-md border border-[var(--line-control)] bg-[var(--surface-canvas)] px-3 text-sm outline-none focus:border-blue-400" /></label>
              <label className="block text-sm"><span className="mb-1.5 block text-[var(--text-body)]">Description</span><textarea rows={3} maxLength={500} value={newDescription} onChange={(event) => setNewDescription(event.target.value)} className="w-full rounded-md border border-[var(--line-control)] bg-[var(--surface-canvas)] px-3 py-2 text-sm outline-none focus:border-blue-400" /></label>
              <fieldset className="chat-channel-visibility"><legend>Channel visibility</legend>
                <label><input name="visibility" type="radio" checked={!newPrivate} onChange={() => setNewPrivate(false)} /><Hash aria-hidden="true" /><span>Public<span className="chat-meta">Workspace members can find and open this channel.</span></span></label>
                <label><input name="visibility" type="radio" checked={newPrivate} onChange={() => setNewPrivate(true)} /><LockKeyhole aria-hidden="true" /><span>Private<span className="chat-meta">Only channel members and workspace managers can open it.</span></span></label>
              </fieldset>
            </> : <label className="block text-sm"><span className="mb-1.5 block text-[var(--text-body)]">Choose a teammate</span><select required value={newPersonId} onChange={(event) => setNewPersonId(event.target.value)} className="min-h-10 w-full rounded-md border border-[var(--line-control)] bg-[var(--surface-canvas)] px-3 text-sm"><option value="">Select a person</option>{otherUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>}
            {createError && <p role="alert" className="text-sm text-red-300">{createError}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setNewKind(null)} className="min-h-10 rounded-md px-4 text-sm text-[var(--text-body)] hover:bg-[var(--surface-hover)]">Cancel</button><button type="submit" disabled={creating} className="min-h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{creating ? 'Creating…' : newKind === 'channel' ? 'Create channel' : 'Start chat'}</button></div>
          </form>
        </div>
      </div>}
      {dialog}
    </main>
  );
}
