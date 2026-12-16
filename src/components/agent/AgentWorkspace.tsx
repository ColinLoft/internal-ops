import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp, AudioLines, Box, Check, Copy, FileText, Image as ImageIcon, LoaderCircle, MessageSquarePlus, PanelLeft,
  Paperclip, Pin, PinOff, RefreshCw, Search, Sparkles, Trash2, Pencil, X, Telescope,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { navigate } from '../../lib/navigate';
import { AgentBlocks, AgentMark, type BlockHandlers } from './AgentBlocks';
import { AgentArtifactPanel } from './AgentArtifactPanel';
import {
  callAgent, createConversation, deleteConversation, deleteMessage, isMissingTable, listConversations, loadCapabilities,
  loadMessages, saveMessage, updateConversation, updateMessageBlocks,
} from './agentStore';
import { blocksToText, type AgentAttachment, type AgentBlock, type AgentConversation, type AgentMessage, type AgentMode, type Artifact, type Capabilities, type DocumentBlock } from './agentTypes';
import type { VoiceTurn } from './AgentVoice';
import './agentWorkspace.css';

const AgentVoice = lazy(() => import('./AgentVoice').then((module) => ({ default: module.AgentVoice })));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const conversationIdFromPath = (path: string) => {
  const id = path.match(/^\/agent\/([^/?#]+)/)?.[1] ?? '';
  return UUID.test(id) ? id : null;
};

const MODES: { id: AgentMode; label: string; icon: typeof Sparkles; placeholder: string }[] = [
  { id: 'research', label: 'Deep answer', icon: Telescope, placeholder: 'Ask for a thorough, structured answer…' },
  { id: 'image', label: 'Image', icon: ImageIcon, placeholder: 'Describe the image you want…' },
  { id: 'model3d', label: '3D model', icon: Box, placeholder: 'Describe the part, with sizes if you know them…' },
  { id: 'document', label: 'Document', icon: FileText, placeholder: 'Describe the document, sheet or deck…' },
];

const STARTERS: { mode: AgentMode; text: string }[] = [
  { mode: 'ask', text: 'What needs my attention this week?' },
  { mode: 'document', text: 'Draft a one-page sponsor pitch for in-kind sensor donations' },
  { mode: 'model3d', text: 'Model a weatherproof sensor enclosure, 120 × 80 × 50 mm' },
  { mode: 'image', text: 'A detection station on a ridge at dusk, photographic' },
];

const THINKING = ['Reading your workspace', 'Thinking it through', 'Putting it together'];

const greeting = (name: string) => {
  const first = name.trim().split(/\s+/)[0];
  return first ? `What can I do for you, ${first}?` : 'What can I do for you today?';
};

const dayGroup = (iso: string) => {
  const date = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = (today.getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86400000;
  if (diff <= 0) return 'Today';
  if (diff <= 1) return 'Yesterday';
  if (diff <= 7) return 'Previous 7 days';
  if (diff <= 30) return 'Previous 30 days';
  return 'Older';
};

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const MAX_IMAGE = 1600;
const readAttachment = (file: File): Promise<AgentAttachment> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
  if (file.type.startsWith('image/')) {
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, MAX_IMAGE / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve({ name: file.name, kind: 'image', size: file.size, dataUrl: canvas.toDataURL('image/jpeg', 0.86) });
      };
      image.onerror = () => reject(new Error(`${file.name} is not an image this browser can open.`));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  } else {
    if (file.size > 400_000) { reject(new Error(`${file.name} is over 400 KB. Attach a smaller text file.`)); return; }
    reader.onload = () => resolve({ name: file.name, kind: 'text', size: file.size, text: String(reader.result).slice(0, 60000) });
    reader.readAsText(file);
  }
});

/** What the model sees for each earlier message. */
const historyFor = (messages: AgentMessage[]) => messages.map((message) => ({
  role: message.role,
  content: message.role === 'user' ? message.content : blocksToText(message.blocks) || message.content,
}));

const withAttachmentText = (text: string, attachments: AgentAttachment[]) => [
  text,
  ...attachments.filter((item) => item.kind === 'text' && item.text).map((item) => `\n\nAttached file "${item.name}":\n\`\`\`\n${item.text}\n\`\`\``),
].join('');

type Failure = { text: string; retry: () => void };

export function AgentWorkspace({ routePath }: { routePath: string }) {
  const { currentUser } = useWorkspace();
  const activeId = conversationIdFromPath(routePath);
  const [conversations, setConversations] = useState<AgentConversation[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [listError, setListError] = useState('');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<AgentMode>('ask');
  const [attachments, setAttachments] = useState<AgentAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [thinking, setThinking] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [artifact, setArtifact] = useState<Artifact | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [voice, setVoice] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const createdRef = useRef<string | null>(null);

  const active = conversations.find((item) => item.id === activeId) ?? null;

  useEffect(() => {
    let live = true;
    void listConversations().then(({ data, error }) => {
      if (!live) return;
      if (error) { setListState(isMissingTable(error) ? 'missing' : 'error'); setListError(error.message); return; }
      setConversations(data);
      setListState('ready');
    });
    void loadCapabilities().then((value) => { if (live) setCapabilities(value ?? { chat: true, image: false, voice: false }); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    setArtifact(null);
    setFailure(null);
    setDrawer(false);
    if (!activeId) { setMessages([]); return undefined; }
    if (createdRef.current === activeId) { createdRef.current = null; return undefined; }
    let live = true;
    setLoadingMessages(true);
    void loadMessages(activeId).then(({ data, error }) => {
      if (!live) return;
      setLoadingMessages(false);
      if (error) { setNotice(`This chat could not be opened: ${error.message}`); return; }
      setMessages(data);
    });
    return () => { live = false; };
  }, [activeId]);

  useEffect(() => {
    if (!sending) return undefined;
    setThinking(0);
    const timer = window.setInterval(() => setThinking((value) => Math.min(THINKING.length - 1, value + 1)), 2600);
    return () => window.clearInterval(timer);
  }, [sending]);

  useEffect(() => {
    const list = scrollRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: messages.length > 2 ? 'smooth' : 'auto' });
  }, [messages.length, sending]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 240)}px`;
  }, [prompt]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const touch = (id: string, changes: Partial<AgentConversation> = {}) => setConversations((current) => {
    const found = current.find((item) => item.id === id);
    if (!found) return current;
    return [{ ...found, ...changes, updated_at: new Date().toISOString() }, ...current.filter((item) => item.id !== id)];
  });

  const ensureConversation = async (title: string) => {
    if (activeId) return activeId;
    const { data, error } = await createConversation(title);
    if (error || !data) { setNotice(`A new chat could not be started: ${error?.message || 'unknown error'}`); return null; }
    setConversations((current) => [data, ...current]);
    createdRef.current = data.id;
    navigate(`/agent/${data.id}`);
    return data.id;
  };

  const patchMessage = (id: string, change: (message: AgentMessage) => AgentMessage) =>
    setMessages((current) => current.map((message) => message.id === id ? change(message) : message));

  const runImages = async (conversationId: string, message: AgentMessage) => {
    let blocks = message.blocks;
    for (let index = 0; index < blocks.length; index++) {
      const block = blocks[index];
      if (block.type !== 'image_request') continue;
      const { data, error } = await callAgent<{ path: string }>({ action: 'image', prompt: block.prompt, size: block.size, conversationId });
      const next: AgentBlock = data?.path
        ? { type: 'image', path: data.path, prompt: block.prompt, caption: block.caption, size: block.size }
        : { type: 'image_error', prompt: block.prompt, error: error || 'The image could not be made.', size: block.size };
      blocks = blocks.map((item, i) => i === index ? next : item);
      patchMessage(message.id, (current) => ({ ...current, blocks }));
    }
    if (blocks !== message.blocks) await updateMessageBlocks(message.id, blocks);
  };

  const ask = async (conversationId: string, history: AgentMessage[], images: string[], chosenMode: AgentMode, isFirst: boolean) => {
    setSending(true);
    setFailure(null);
    const payload = historyFor(history).map((item, index, all) => index === all.length - 1 && images.length ? { ...item, images } : item);
    const { data, error } = await callAgent<{ title: string; status: string; blocks: AgentBlock[]; followups: string[] }>({
      action: 'respond', mode: chosenMode, messages: payload,
    });
    setSending(false);
    if (error || !data) {
      setFailure({ text: error || 'Agent could not respond.', retry: () => { void ask(conversationId, history, images, chosenMode, isFirst); } });
      return;
    }
    const draft: Omit<AgentMessage, 'id' | 'created_at'> = {
      role: 'assistant', content: blocksToText(data.blocks), blocks: data.blocks, followups: data.followups || [], attachments: [], status: data.status, source: 'text',
    };
    const { data: saved, error: saveError } = await saveMessage(conversationId, draft);
    const message: AgentMessage = saved ?? { ...draft, id: `local-${Date.now()}`, created_at: new Date().toISOString() };
    if (saveError) setNotice(`The reply could not be saved: ${saveError.message}`);
    setMessages((current) => [...current, message]);
    if (isFirst && data.title) {
      touch(conversationId, { title: data.title });
      void updateConversation(conversationId, { title: data.title });
    } else touch(conversationId);
    const first = data.blocks.find((block): block is DocumentBlock | Extract<AgentBlock, { type: 'model3d' }> => block.type === 'document' || block.type === 'model3d');
    if (first && window.matchMedia?.('(min-width: 1100px)').matches) {
      const key = `${message.id}-${data.blocks.indexOf(first)}`;
      setArtifact(first.type === 'document' ? { kind: 'document', block: first, key } : { kind: 'model3d', block: first, key });
    }
    if (data.blocks.some((block) => block.type === 'image_request')) await runImages(conversationId, message);
  };

  const send = async (raw: string, options: { mode?: AgentMode } = {}) => {
    const text = raw.trim();
    const files = attachments;
    if ((!text && !files.length) || sending || listState === 'missing') return;
    const chosenMode = options.mode ?? mode;
    const content = withAttachmentText(text || 'Take a look at the attached file.', files);
    const conversationId = await ensureConversation(text.slice(0, 60) || files[0]?.name || 'New chat');
    if (!conversationId) return;
    setPrompt('');
    setAttachments([]);
    setMode('ask');
    const isFirst = messages.length === 0;
    const draft: Omit<AgentMessage, 'id' | 'created_at'> = { role: 'user', content, blocks: [], followups: [], attachments: files, status: null, source: 'text' };
    const { data: saved, error } = await saveMessage(conversationId, draft);
    if (error) setNotice(`Your message could not be saved: ${error.message}`);
    const message: AgentMessage = saved ? { ...saved, attachments: files } : { ...draft, id: `local-${Date.now()}`, created_at: new Date().toISOString() };
    const history = [...messages, message];
    setMessages(history);
    touch(conversationId);
    await ask(conversationId, history, files.flatMap((item) => item.dataUrl ? [item.dataUrl] : []), chosenMode, isFirst);
  };

  const regenerate = async () => {
    if (!activeId || sending) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    const history = messages.slice(0, -1);
    setMessages(history);
    if (!last.id.startsWith('local-')) void deleteMessage(last.id);
    await ask(activeId, history, [], 'ask', false);
  };

  const answer = (message: AgentMessage, blockIndex: number, answers: Record<string, string[]>) => {
    const block = message.blocks[blockIndex];
    if (block?.type !== 'questions') return;
    const blocks = message.blocks.map((item, i) => i === blockIndex ? { ...block, answered: answers } : item);
    patchMessage(message.id, (current) => ({ ...current, blocks }));
    if (!message.id.startsWith('local-')) void updateMessageBlocks(message.id, blocks);
    const lines = block.questions.filter((question) => answers[question.id]?.length).map((question) => `- ${question.label} ${answers[question.id].join(', ')}`);
    void send(lines.length ? `Here are my answers:\n${lines.join('\n')}` : 'Make sensible choices for me and continue.');
  };

  const retryImage = async (message: AgentMessage, blockIndex: number) => {
    const block = message.blocks[blockIndex];
    if (!activeId || block?.type !== 'image_error') return;
    const pending: AgentMessage = { ...message, blocks: message.blocks.map((item, i) => i === blockIndex ? { type: 'image_request', prompt: block.prompt, size: block.size || '1024x1024' } : item) };
    patchMessage(message.id, () => pending);
    await runImages(activeId, pending);
  };

  const updateArtifact = (next: Artifact) => {
    setArtifact(next);
    const [messageId, blockIndex] = [next.key.slice(0, next.key.lastIndexOf('-')), Number(next.key.slice(next.key.lastIndexOf('-') + 1))];
    const message = messages.find((item) => item.id === messageId);
    if (!message || next.kind === 'image') return;
    const blocks = message.blocks.map((item, i) => i === blockIndex ? next.block : item);
    patchMessage(messageId, (current) => ({ ...current, blocks }));
    if (!messageId.startsWith('local-')) void updateMessageBlocks(messageId, blocks);
  };

  const endVoice = useCallback(async (turns: VoiceTurn[]) => {
    setVoice(false);
    if (!turns.length) return;
    const conversationId = activeId ?? await (async () => {
      const { data, error } = await createConversation('Voice conversation');
      if (error || !data) { setNotice('The voice transcript could not be saved.'); return null; }
      setConversations((current) => [data, ...current]);
      createdRef.current = data.id;
      navigate(`/agent/${data.id}`);
      return data.id;
    })();
    if (!conversationId) return;
    const saved: AgentMessage[] = [];
    for (const turn of turns) {
      const draft: Omit<AgentMessage, 'id' | 'created_at'> = turn.role === 'user'
        ? { role: 'user', content: turn.text, blocks: [], followups: [], attachments: [], status: null, source: 'voice' }
        : { role: 'assistant', content: turn.text, blocks: [{ type: 'text', markdown: turn.text }], followups: [], attachments: [], status: 'Voice reply', source: 'voice' };
      const { data } = await saveMessage(conversationId, draft);
      saved.push(data ?? { ...draft, id: `local-${Date.now()}-${saved.length}`, created_at: new Date().toISOString() });
    }
    setMessages((current) => [...current, ...saved]);
    touch(conversationId);
  }, [activeId]);

  const togglePin = async (conversation: AgentConversation) => {
    setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, pinned: !item.pinned } : item));
    const error = await updateConversation(conversation.id, { pinned: !conversation.pinned });
    if (error) setNotice(`The chat could not be ${conversation.pinned ? 'unpinned' : 'pinned'}.`);
  };

  const rename = async (conversation: AgentConversation, title: string) => {
    setRenaming(null);
    const next = title.trim().slice(0, 200);
    if (!next || next === conversation.title) return;
    setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, title: next } : item));
    const error = await updateConversation(conversation.id, { title: next });
    if (error) setNotice('The chat could not be renamed.');
  };

  const remove = async (conversation: AgentConversation) => {
    setConfirmDelete(null);
    const error = await deleteConversation(conversation.id);
    if (error) { setNotice('The chat could not be deleted.'); return; }
    setConversations((current) => current.filter((item) => item.id !== conversation.id));
    if (conversation.id === activeId) navigate('/agent');
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const room = 4 - attachments.length;
    const files = Array.from(list).slice(0, Math.max(0, room));
    if (list.length > room) setNotice('You can attach up to 4 files to a message.');
    for (const file of files) {
      try {
        const item = await readAttachment(file);
        setAttachments((current) => [...current, item]);
      } catch (reason) {
        setNotice(reason instanceof Error ? reason.message : 'That file could not be attached.');
      }
    }
    if (fileRef.current) fileRef.current.value = '';
    inputRef.current?.focus();
  };

  const copyMessage = async (message: AgentMessage) => {
    await navigator.clipboard?.writeText(blocksToText(message.blocks) || message.content).catch(() => undefined);
    setCopiedId(message.id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const startNew = () => { navigate('/agent'); setPrompt(''); setMode('ask'); setAttachments([]); window.setTimeout(() => inputRef.current?.focus(), 0); };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = conversations.filter((item) => !q || item.title.toLowerCase().includes(q));
    const out: { label: string; items: AgentConversation[] }[] = [];
    const pinned = matches.filter((item) => item.pinned);
    if (pinned.length) out.push({ label: 'Pinned', items: pinned });
    for (const item of matches.filter((entry) => !entry.pinned)) {
      const label = dayGroup(item.updated_at);
      const group = out.find((entry) => entry.label === label);
      if (group) group.items.push(item); else out.push({ label, items: [item] });
    }
    return out;
  }, [conversations, query]);

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant');
  const modeInfo = MODES.find((item) => item.id === mode);
  const disabled = listState === 'missing' || capabilities?.chat === false;
  const canSend = Boolean(prompt.trim() || attachments.length) && !sending && !disabled;
  const empty = !activeId && !messages.length;

  const composer = <form className="agent-composer" data-mode={mode} onSubmit={(event) => { event.preventDefault(); void send(prompt); }}
    onDragOver={(event) => { event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); void addFiles(event.dataTransfer.files); }}>
    {attachments.length > 0 && <ul className="agent-attachments" aria-label="Attachments">
      {attachments.map((item, index) => <li key={`${item.name}-${index}`}>
        {item.dataUrl ? <img src={item.dataUrl} alt="" /> : <FileText aria-hidden="true" />}
        <span>{item.name}</span>
        <button type="button" onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${item.name}`}><X aria-hidden="true" /></button>
      </li>)}
    </ul>}
    <label className="sr-only" htmlFor="agent-prompt">Message Flown Agent</label>
    <textarea id="agent-prompt" ref={inputRef} value={prompt} rows={empty ? 3 : 1} disabled={disabled}
      placeholder={modeInfo?.placeholder || (empty ? 'Ask anything, or describe what to make…' : 'Ask a follow-up…')}
      onChange={(event) => setPrompt(event.target.value)}
      onPaste={(event) => { if (event.clipboardData.files.length) { event.preventDefault(); void addFiles(event.clipboardData.files); } }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(prompt); }
      }} />
    <div className="agent-composer-bar">
      <div className="agent-composer-tools">
        <button type="button" className="agent-tool" onClick={() => fileRef.current?.click()} disabled={disabled || attachments.length >= 4} aria-label="Attach images or text files" title="Attach images or text files"><Paperclip aria-hidden="true" /></button>
        <input ref={fileRef} type="file" hidden multiple accept="image/*,.txt,.md,.csv,.json,.tsv,.html,.xml,.yaml,.yml,.log" onChange={(event) => { void addFiles(event.target.files); }} />
        <div className="agent-modes" role="group" aria-label="What to make">
          {MODES.map(({ id, label, icon: Icon }) => {
            const unavailable = id === 'image' && capabilities?.image === false;
            return <button key={id} type="button" className="agent-chip" aria-pressed={mode === id} disabled={disabled}
              title={unavailable ? 'Image generation needs setup: an administrator must add an Azure OpenAI image model.' : undefined}
              onClick={() => setMode((current) => current === id ? 'ask' : id)}>
              <Icon aria-hidden="true" /><span>{label}</span>
            </button>;
          })}
        </div>
      </div>
      <div className="agent-composer-send">
        <span className="agent-hint" aria-hidden="true">Enter to send · Shift+Enter for a new line</span>
        <button type="button" className="agent-tool" data-voice="" onClick={() => setVoice(true)} disabled={listState === 'missing'} aria-label="Start a voice conversation" title="Talk with Agent"><AudioLines aria-hidden="true" /></button>
        <button type="submit" className="agent-send" disabled={!canSend} aria-label="Send">{sending ? <LoaderCircle className="agent-spin" aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}</button>
      </div>
    </div>
  </form>;

  const handlersFor = (message: AgentMessage): BlockHandlers => ({
    interactive: message.id === lastAssistant?.id && !sending,
    onSend: (text) => { void send(text); },
    onAnswer: (index, answers) => answer(message, index, answers),
    onOpen: setArtifact,
    onRetryImage: (index) => { void retryImage(message, index); },
  });

  return <div className="agent-workspace" data-collapsed={collapsed ? '' : undefined} data-panel={artifact ? '' : undefined}>
    <aside className="agent-history" data-open={drawer ? '' : undefined} aria-label="Agent chats">
      <div className="agent-history-head">
        <h1 className="agent-history-title"><AgentMark size={24} />Agent</h1>
        <button type="button" className="agent-icon-button agent-only-wide" onClick={() => setCollapsed(true)} aria-label="Hide chats"><PanelLeft aria-hidden="true" /></button>
        <button type="button" className="agent-icon-button agent-only-narrow" onClick={() => setDrawer(false)} aria-label="Close chats"><X aria-hidden="true" /></button>
      </div>
      <button type="button" className="agent-new" onClick={startNew}><MessageSquarePlus aria-hidden="true" />New chat</button>
      <label className="agent-search"><Search aria-hidden="true" /><span className="sr-only">Search chats</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search chats" type="search" />
      </label>
      <nav className="agent-history-list" aria-label="Past chats">
        {listState === 'loading' && <p className="agent-history-note">Loading chats…</p>}
        {listState === 'error' && <p className="agent-history-note">Chats could not be loaded. {listError}</p>}
        {listState === 'ready' && !conversations.length && <p className="agent-history-note">Your chats will appear here.</p>}
        {listState === 'ready' && conversations.length > 0 && !groups.length && <p className="agent-history-note">No chats match “{query}”.</p>}
        {groups.map((group) => <section key={group.label}>
          <h2>{group.label}</h2>
          <ul>{group.items.map((item) => <li key={item.id} className="agent-history-row" aria-current={item.id === activeId ? 'page' : undefined}>
            {renaming === item.id
              ? <input className="agent-rename" defaultValue={item.title} autoFocus aria-label="Chat name"
                onBlur={(event) => { void rename(item, event.target.value); }}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setRenaming(null); }} />
              : <a href={`/agent/${item.id}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); navigate(`/agent/${item.id}`); }}>
                {item.pinned && <Pin className="agent-pin-mark" aria-label="Pinned" />}<span>{item.title}</span>
              </a>}
            {renaming !== item.id && <span className="agent-row-actions">
              {confirmDelete === item.id
                ? <>
                  <button type="button" className="agent-danger" onClick={() => { void remove(item); }}>Delete</button>
                  <button type="button" className="agent-icon-button" onClick={() => setConfirmDelete(null)} aria-label="Keep chat"><X aria-hidden="true" /></button>
                </>
                : <>
                  <button type="button" className="agent-icon-button" onClick={() => { void togglePin(item); }} aria-label={item.pinned ? `Unpin ${item.title}` : `Pin ${item.title}`}>{item.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button>
                  <button type="button" className="agent-icon-button" onClick={() => setRenaming(item.id)} aria-label={`Rename ${item.title}`}><Pencil aria-hidden="true" /></button>
                  <button type="button" className="agent-icon-button" onClick={() => setConfirmDelete(item.id)} aria-label={`Delete ${item.title}`}><Trash2 aria-hidden="true" /></button>
                </>}
            </span>}
          </li>)}</ul>
        </section>)}
      </nav>
    </aside>
    {drawer && <button type="button" className="agent-scrim" aria-label="Close chats" onClick={() => setDrawer(false)} />}

    <main className="agent-main" aria-label={active?.title || 'New chat'}>
      <header className="agent-bar">
        <button type="button" className="agent-icon-button agent-only-narrow" onClick={() => setDrawer(true)} aria-label="Show chats"><PanelLeft aria-hidden="true" /></button>
        {collapsed && <button type="button" className="agent-icon-button agent-only-wide" onClick={() => setCollapsed(false)} aria-label="Show chats"><PanelLeft aria-hidden="true" /></button>}
        <h2 className="agent-bar-title">{active?.title || (activeId && loadingMessages ? 'Loading…' : 'New chat')}</h2>
        <span className="agent-bar-actions">
          {active && <button type="button" className="agent-icon-button" onClick={() => { void togglePin(active); }} aria-label={active.pinned ? 'Unpin chat' : 'Pin chat'} aria-pressed={active.pinned}>{active.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button>}
          {(collapsed || activeId) && <button type="button" className="agent-icon-button" onClick={startNew} aria-label="New chat"><MessageSquarePlus aria-hidden="true" /></button>}
        </span>
      </header>

      {listState === 'missing' && <div className="agent-banner" role="status"><strong>Agent needs a database update.</strong> An administrator must apply the Agent migration before chats can be saved.</div>}
      {capabilities?.chat === false && <div className="agent-banner" role="status"><strong>Agent isn’t connected to an AI model yet.</strong> An administrator must set the Azure OpenAI settings for the agent function.</div>}

      {empty ? <div className="agent-home">
        <h2 className="agent-greeting">{greeting(currentUser?.name || '')}</h2>
        <p className="agent-sub">Ask about your work at Flown, or have Agent write a document, build a 3D part or make an image.</p>
        {composer}
        <ul className="agent-starters" aria-label="Suggestions">
          {STARTERS.map((starter) => {
            const Icon = starter.mode === 'ask' ? Sparkles : MODES.find((item) => item.id === starter.mode)!.icon;
            return <li key={starter.text}><button type="button" disabled={disabled} onClick={() => { void send(starter.text, { mode: starter.mode }); }}><Icon aria-hidden="true" /><span>{starter.text}</span></button></li>;
          })}
        </ul>
      </div> : <>
        <div ref={scrollRef} className="agent-thread" aria-live="polite" aria-busy={sending}>
          <div className="agent-thread-inner">
            {loadingMessages && <p className="agent-history-note">Loading chat…</p>}
            {messages.map((message, index) => {
              const showTime = index === 0 || new Date(message.created_at).getTime() - new Date(messages[index - 1].created_at).getTime() > 3600000;
              return <React.Fragment key={message.id}>
                {showTime && <p className="agent-day">{new Date(message.created_at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · {timeLabel(message.created_at)}</p>}
                {message.role === 'user'
                  ? <div className="agent-user">
                    {message.attachments.length > 0 && <ul className="agent-user-files">{message.attachments.map((item, i) => <li key={i}>{item.dataUrl ? <img src={item.dataUrl} alt={item.name} /> : <><FileText aria-hidden="true" />{item.name}</>}</li>)}</ul>}
                    <p className="agent-bubble">{message.content.replace(/\n\nAttached file "[^"]+":\n```[\s\S]*?```/g, '').trim()}</p>
                    {message.source === 'voice' && <span className="agent-voice-tag">Said aloud</span>}
                  </div>
                  : <article className="agent-reply">
                    <header>
                      <AgentMark size={28} />
                      <strong>Flown Agent</strong>
                      {message.status && <span className="agent-status">{message.status}</span>}
                      <time dateTime={message.created_at}>{timeLabel(message.created_at)}</time>
                    </header>
                    <div className="agent-reply-body">
                      <AgentBlocks blocks={message.blocks} handlers={handlersFor(message)} messageId={message.id} />
                    </div>
                    <div className="agent-reply-actions">
                      <button type="button" className="agent-icon-button" onClick={() => { void copyMessage(message); }} aria-label="Copy reply">{copiedId === message.id ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}</button>
                      {message.id === lastAssistant?.id && message.source === 'text' && <button type="button" className="agent-icon-button" disabled={sending} onClick={() => { void regenerate(); }} aria-label="Write another answer"><RefreshCw aria-hidden="true" /></button>}
                    </div>
                    {message.id === lastAssistant?.id && !sending && message.followups.length > 0 && <div className="agent-followups">
                      <h3>Suggested next</h3>
                      <ul>{message.followups.map((item) => <li key={item}><button type="button" onClick={() => { void send(item); }}>{item}</button></li>)}</ul>
                    </div>}
                  </article>}
              </React.Fragment>;
            })}
            {sending && <div className="agent-reply agent-thinking" role="status">
              <header><AgentMark size={28} /><span className="agent-thinking-text">{THINKING[thinking]}</span></header>
            </div>}
            {failure && <div className="agent-failure" role="alert">
              <p>{failure.text}</p>
              <button type="button" className="agent-ghost" onClick={failure.retry}><RefreshCw aria-hidden="true" />Try again</button>
            </div>}
          </div>
        </div>
        <div className="agent-dock">{composer}<p className="agent-disclaimer">Agent can make mistakes. Check anything important before you rely on it.</p></div>
      </>}
      {notice && <p className="agent-toast" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X aria-hidden="true" /></button></p>}
    </main>

    {artifact && <AgentArtifactPanel artifact={artifact} onClose={() => setArtifact(null)} onUpdate={updateArtifact} />}
    {voice && <Suspense fallback={null}><AgentVoice available={capabilities ? capabilities.voice : null} history={historyFor(messages)} onEnd={(turns) => { void endVoice(turns); }} /></Suspense>}
  </div>;
}
