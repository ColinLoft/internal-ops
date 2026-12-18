import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, ArchiveRestore, ArrowUp, AudioLines, Check, ChevronDown, ChevronRight, CircleAlert, Copy, FileText, LoaderCircle,
  MoreHorizontal, PanelLeft, Paperclip, Pin, PinOff, RefreshCw, Search, Sparkles, SquarePen, Trash2, Pencil, X, Lock,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { AgentBlocks, AgentMark, SourcesView, type BlockHandlers } from './AgentBlocks';
import { AgentArtifactPanel } from './AgentArtifactPanel';
import { CitationContext } from './AgentMarkdown';
import {
  callAgent, createConversation, createTaskFromDraft, deleteConversation, deleteMessage, isMissingTable, listConversations, loadCapabilities,
  loadMessages, saveMessage, updateConversation, updateMessageBlocks,
} from './agentStore';
import {
  blocksToText, type AgentAttachment, type AgentBlock, type AgentConversation, type AgentMessage, type AgentMode, type AgentScope, type AgentSource,
  type Artifact, type Capabilities, type DocumentBlock,
} from './agentTypes';
import {
  MODES, SUGGESTIONS, availableCapabilities, isAvailable, lastScope, readStatus, scopeInfo, visibleScopes, type CapabilityItem, type ReadSummary, type ScopeInfo,
} from './agentConfig';
import type { VoiceTurn } from './AgentVoice';
import './agentWorkspace.css';

const AgentVoice = lazy(() => import('./AgentVoice').then((module) => ({ default: module.AgentVoice })));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const conversationIdFromPath = (path: string) => {
  const id = path.match(/^\/agent\/([^/?#]+)/)?.[1] ?? '';
  return UUID.test(id) ? id : null;
};

const SCOPE_KEY = 'flown-agent-scope';

export const dayGroup = (iso: string, now = new Date()) => {
  const date = new Date(iso);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const diff = (today.getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86400000;
  if (diff <= 0) return 'Today';
  if (diff <= 1) return 'Yesterday';
  if (diff <= 7) return 'Previous 7 days';
  return 'Older';
};

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const MAX_IMAGE = 1600;
const TEXT_FILE = /\.(txt|md|csv|json|tsv|html?|xml|ya?ml|log)$/i;
const isTextFile = (file: File) => file.type.startsWith('text/') || ['application/json', 'application/xml'].includes(file.type) || TEXT_FILE.test(file.name);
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
    if (!isTextFile(file)) { reject(new Error(`${file.name} can’t be read by Agent yet. Attach images or text files such as .txt, .md or .csv.`)); return; }
    if (file.size > 400_000) { reject(new Error(`${file.name} is over 400 KB. Attach a smaller text file.`)); return; }
    reader.onload = () => resolve({ name: file.name, kind: 'text', size: file.size, text: String(reader.result).slice(0, 60000) });
    reader.readAsText(file);
  }
});

const fileSize = (bytes: number) => bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;

/** What the model sees for each earlier message. */
const historyFor = (messages: AgentMessage[]) => messages.map((message) => ({
  role: message.role,
  content: message.role === 'user' ? message.content : blocksToText(message.blocks) || message.content,
}));

const withAttachmentText = (text: string, attachments: AgentAttachment[]) => [
  text,
  ...attachments.filter((item) => item.kind === 'text' && item.text).map((item) => `\n\nAttached file "${item.name}":\n\`\`\`\n${item.text}\n\`\`\``),
].join('');

const visibleText = (content: string) => content.replace(/\n\nAttached file "[^"]+":\n```[\s\S]*?```/g, '').trim();

type Failure = { text: string; retry: () => void };
type Step = { label: string; state: 'active' | 'done' | 'error' };
type WebHit = { title: string; url: string; snippet: string };
type Reply = { title: string; status?: string; blocks: AgentBlock[]; followups: string[]; sources?: AgentSource[]; read?: ReadSummary };

const WORKING: Record<AgentMode, string> = {
  ask: 'preparing the response', research: 'writing the research brief', document: 'drafting the document',
  image: 'preparing the image', model3d: 'building the 3D model',
};

const scopeNoun = (scope: ScopeInfo) => scope.id === 'organization' ? 'organization' : scope.label;

/** Closes a popover on an outside press or Escape, returning focus to its trigger. */
function useDismiss(open: boolean, close: () => void, root: React.RefObject<HTMLElement | null>, trigger?: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { close(); trigger?.current?.focus(); } };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open, close, root, trigger]);
}

const menuKeys = (event: React.KeyboardEvent<HTMLElement>) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next]?.focus();
};

function ScopePicker({ scope, scopes, onChange, disabled, unsupported }: {
  scope: AgentScope; scopes: ScopeInfo[]; onChange: (scope: AgentScope) => void; disabled: boolean; unsupported: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ down: boolean; max: number }>({ down: false, max: 460 });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, trigger);
  const current = scopeInfo(scope);
  // Open toward whichever side has more room, so the list is never cut off by the page edge.
  const measure = () => {
    const box = trigger.current?.getBoundingClientRect();
    if (!box) return;
    const ceiling = document.querySelector('.agent-bar')?.getBoundingClientRect().bottom ?? 0;
    const above = box.top - ceiling - 16, below = window.innerHeight - box.bottom - 16;
    const down = below > above;
    setPlace({ down, max: Math.max(180, Math.min(460, (down ? below : above) - 8)) });
  };
  const Icon = current.icon;
  return <div className="agent-scope" ref={root}>
    <button type="button" ref={trigger} className="agent-scope-trigger" aria-haspopup="menu" aria-expanded={open} disabled={disabled}
      title={unsupported ? 'Choosing what Agent works with needs the updated Agent service.' : `Working with ${current.label}`}
      onClick={() => { measure(); setOpen((value) => !value); window.setTimeout(() => root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(), 0); }}>
      <span className="agent-scope-label">Working with</span><Icon aria-hidden="true" /><span className="agent-scope-name">{current.label}</span><ChevronDown aria-hidden="true" className="agent-caret" />
    </button>
    {open && <div className="agent-pop agent-scope-menu" role="menu" aria-label="Working with" onKeyDown={menuKeys}
      data-down={place.down ? '' : undefined} style={{ maxHeight: place.max }}>
      <p className="agent-pop-note"><Lock aria-hidden="true" />Agent reads only records you can open.</p>
      {scopes.map((item) => {
        const ItemIcon = item.icon;
        return <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === scope}
          onClick={() => { onChange(item.id); setOpen(false); trigger.current?.focus(); }}>
          <ItemIcon aria-hidden="true" /><span><strong>{item.label}</strong><span>{item.detail}</span></span>
          {item.id === scope && <Check aria-hidden="true" className="agent-check" />}
        </button>;
      })}
    </div>}
  </div>;
}

function CapabilitiesMenu({ capabilities, onPick }: { capabilities: Capabilities | null; onPick: (item: CapabilityItem) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, trigger);
  const groups = availableCapabilities(capabilities);
  if (!capabilities?.chat) return null;
  return <div className="agent-capabilities" ref={root}>
    <button type="button" ref={trigger} className="agent-ghost agent-capabilities-trigger" aria-haspopup="menu" aria-expanded={open}
      onClick={() => { setOpen((value) => !value); window.setTimeout(() => root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(), 0); }}>
      <Sparkles aria-hidden="true" /><span className="agent-capabilities-label">Capabilities</span>
    </button>
    {open && <div className="agent-pop agent-capabilities-menu" role="menu" aria-label="What Agent can do" onKeyDown={menuKeys}>
      <header><strong>What Agent can do</strong><span>Pick one to start a prompt. Only what this workspace has set up is listed.</span></header>
      <div className="agent-capability-groups">
        {groups.map((group) => {
          const Icon = group.icon;
          return <section key={group.label} aria-label={group.label}>
            <h3><Icon aria-hidden="true" />{group.label}</h3>
            {group.items.map((item) => <button key={item.label} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(item); }}>
              {item.label}{item.attach && <Paperclip aria-label="Uses an attachment" />}
            </button>)}
          </section>;
        })}
      </div>
    </div>}
  </div>;
}

function Steps({ steps }: { steps: Step[] }) {
  return <ol className="agent-steps">
    {steps.map((step, index) => <li key={index} data-state={step.state}>
      {step.state === 'active' ? <LoaderCircle className="agent-spin" aria-hidden="true" /> : step.state === 'error' ? <CircleAlert aria-hidden="true" /> : <Check aria-hidden="true" />}
      <span>{step.label}{step.state === 'active' ? '…' : ''}</span>
    </li>)}
  </ol>;
}

export function AgentWorkspace({ routePath }: { routePath: string }) {
  const { currentUser } = useWorkspace();
  const access = useAllAppAccess();
  const activeId = conversationIdFromPath(routePath);
  const [conversations, setConversations] = useState<AgentConversation[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [listError, setListError] = useState('');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<AgentMode>('ask');
  const [scope, setScopeState] = useState<AgentScope>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(SCOPE_KEY) : null;
    return (saved && scopeInfo(saved as AgentScope).id === saved ? saved : 'organization') as AgentScope;
  });
  const [attachments, setAttachments] = useState<AgentAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [artifact, setArtifact] = useState<Artifact | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [voice, setVoice] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [notice, setNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const createdRef = useRef<string | null>(null);

  const active = conversations.find((item) => item.id === activeId) ?? null;
  const scopes = useMemo(() => visibleScopes(access), [access]);
  const contextsSupported = capabilities?.contexts === true;
  // A gated scope stays selected only while this person can still see it.
  const effectiveScope: AgentScope = scopes.some((item) => item.id === scope) ? scope : 'organization';

  const setScope = (next: AgentScope) => {
    setScopeState(next);
    try { localStorage.setItem(SCOPE_KEY, next); } catch { /* storage is optional */ }
  };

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
      const used = lastScope(data);
      if (used) setScopeState(used);
    });
    return () => { live = false; };
  }, [activeId]);

  useEffect(() => {
    const list = scrollRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: messages.length > 2 ? 'smooth' : 'auto' });
  }, [messages.length, sending, steps.length]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 280)}px`;
  }, [prompt, activeId]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 6000);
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

  /** Runs the real work for one reply and shows each operation as it happens. */
  const ask = async (conversationId: string, history: AgentMessage[], images: string[], chosenMode: AgentMode, isFirst: boolean, scopeUsed: AgentScope) => {
    setSending(true);
    setFailure(null);
    const list: Step[] = [];
    const show = () => setSteps([...list]);
    const add = (label: string, state: Step['state'] = 'active') => { list.push({ label, state }); show(); return list.length - 1; };
    const set = (index: number, label: string, state: Step['state']) => { list[index] = { label, state }; show(); };
    const last = history[history.length - 1];
    if (last?.attachments.length) add(`Included ${last.attachments.length} attached file${last.attachments.length === 1 ? '' : 's'}`, 'done');

    let web: WebHit[] = [];
    if (chosenMode === 'research' && capabilities?.research) {
      const planStep = add('Planning web searches');
      const plan = await callAgent<{ queries: string[] }>({ action: 'research_plan', question: visibleText(last?.content || '') });
      if (!plan.data) set(planStep, `Web research unavailable: ${plan.error}`, 'error');
      else {
        set(planStep, `Planned ${plan.data.queries.length} web search${plan.data.queries.length === 1 ? '' : 'es'}`, 'done');
        const found = await Promise.all(plan.data.queries.map(async (search) => {
          const step = add(`Searching the web for “${search}”`);
          const result = await callAgent<{ results: WebHit[] }>({ action: 'search', query: search });
          if (!result.data) { set(step, `“${search}”: search failed`, 'error'); return []; }
          set(step, `“${search}”: ${result.data.results.length} result${result.data.results.length === 1 ? '' : 's'}`, 'done');
          return result.data.results;
        }));
        const seen = new Set<string>();
        web = found.flat().filter((hit) => !seen.has(hit.url) && Boolean(seen.add(hit.url))).slice(0, 12);
      }
    }

    const info = scopeInfo(scopeUsed);
    const writing = add(contextsSupported ? `Reviewing ${scopeNoun(info)} records and ${WORKING[chosenMode]}` : WORKING[chosenMode].replace(/^./, (c) => c.toUpperCase()));
    const payload = historyFor(history).map((item, index, all) => index === all.length - 1 && images.length ? { ...item, images } : item);
    const { data, error } = await callAgent<Reply>({ action: 'respond', mode: chosenMode, messages: payload, context: scopeUsed, web });
    if (error || !data) {
      setSending(false);
      setSteps([]);
      setFailure({ text: error || 'Agent could not respond.', retry: () => { void ask(conversationId, history, images, chosenMode, isFirst, scopeUsed); } });
      return;
    }
    set(writing, readStatus(data.read) || 'Response ready', 'done');
    const blocks: AgentBlock[] = [...data.blocks, ...(data.sources?.length ? [{ type: 'sources' as const, items: data.sources }] : [])];
    const draft: Omit<AgentMessage, 'id' | 'created_at'> = {
      role: 'assistant', content: blocksToText(blocks), blocks, followups: data.followups || [], attachments: [],
      status: readStatus(data.read) ?? data.status ?? null, source: 'text',
    };
    const { data: saved, error: saveError } = await saveMessage(conversationId, draft);
    const message: AgentMessage = saved ?? { ...draft, id: `local-${Date.now()}`, created_at: new Date().toISOString() };
    if (saveError) setNotice(`The reply could not be saved: ${saveError.message}`);
    setSending(false);
    setSteps([]);
    setMessages((current) => [...current, message]);
    if (isFirst && data.title) {
      touch(conversationId, { title: data.title });
      void updateConversation(conversationId, { title: data.title });
    } else touch(conversationId);
    const first = blocks.find((block): block is DocumentBlock | Extract<AgentBlock, { type: 'model3d' }> => block.type === 'document' || block.type === 'model3d');
    if (first && window.matchMedia?.('(min-width: 1100px)').matches) {
      const key = `${message.id}-${blocks.indexOf(first)}`;
      setArtifact(first.type === 'document' ? { kind: 'document', block: first, key } : { kind: 'model3d', block: first, key });
    }
    if (blocks.some((block) => block.type === 'image_request')) await runImages(conversationId, message);
  };

  const send = async (raw: string, options: { mode?: AgentMode; scope?: AgentScope } = {}) => {
    const text = raw.trim();
    const files = attachments;
    if ((!text && !files.length) || sending || listState === 'missing') return;
    const chosenMode = options.mode ?? mode;
    const scopeUsed = options.scope ?? effectiveScope;
    const content = withAttachmentText(text || 'Take a look at the attached file.', files);
    const conversationId = await ensureConversation(text.split('\n')[0].slice(0, 60) || files[0]?.name || 'New chat');
    if (!conversationId) return;
    setPrompt('');
    setAttachments([]);
    setMode('ask');
    if (options.scope) setScope(options.scope);
    const isFirst = messages.length === 0;
    const draft: Omit<AgentMessage, 'id' | 'created_at'> = {
      role: 'user', content, blocks: [{ type: 'context', scope: scopeUsed, ...(chosenMode !== 'ask' ? { mode: chosenMode } : {}) }],
      followups: [], attachments: files, status: null, source: 'text',
    };
    const { data: saved, error } = await saveMessage(conversationId, draft);
    if (error) setNotice(`Your message could not be saved: ${error.message}`);
    const message: AgentMessage = saved ? { ...saved, attachments: files } : { ...draft, id: `local-${Date.now()}`, created_at: new Date().toISOString() };
    const history = [...messages, message];
    setMessages(history);
    touch(conversationId);
    await ask(conversationId, history, files.flatMap((item) => item.dataUrl ? [item.dataUrl] : []), chosenMode, isFirst, scopeUsed);
  };

  const regenerate = async () => {
    if (!activeId || sending) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    const history = messages.slice(0, -1);
    const lastUser = [...history].reverse().find((message) => message.role === 'user');
    const meta = lastUser?.blocks.find((block) => block.type === 'context');
    setMessages(history);
    if (!last.id.startsWith('local-')) void deleteMessage(last.id);
    await ask(activeId, history, [], meta?.type === 'context' && meta.mode ? meta.mode : 'ask', false, lastScope(history) ?? effectiveScope);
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

  const createTask = async (message: AgentMessage, blockIndex: number, input: { title: string; body: string; dueDate: string | null }) => {
    const block = message.blocks[blockIndex];
    if (block?.type !== 'draft' || block.created) return 'This draft was already created.';
    const { id, error } = await createTaskFromDraft({ title: input.title, description: input.body, dueDate: input.dueDate, userId: currentUser.id });
    if (error || !id) return error ? `The task could not be created: ${userFacingError(error)}` : 'The task could not be created.';
    const blocks = message.blocks.map((item, i) => i === blockIndex ? { ...block, created: { id, at: new Date().toISOString() } } : item);
    patchMessage(message.id, (current) => ({ ...current, blocks }));
    if (!message.id.startsWith('local-')) {
      const saveError = await updateMessageBlocks(message.id, blocks);
      if (saveError) setNotice('The task was created, but this chat could not record it.');
    }
    return null;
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
    if (error) {
      setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, pinned: conversation.pinned } : item));
      setNotice(`The chat could not be ${conversation.pinned ? 'unpinned' : 'pinned'}.`);
    }
  };

  const rename = async (conversation: AgentConversation, title: string) => {
    setRenaming(null);
    const next = title.trim().slice(0, 200);
    if (!next || next === conversation.title) return;
    setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, title: next } : item));
    const error = await updateConversation(conversation.id, { title: next });
    if (error) {
      setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, title: conversation.title } : item));
      setNotice('The chat could not be renamed.');
    }
  };

  const setArchived = async (conversation: AgentConversation, archived: boolean) => {
    setMenuFor(null);
    const archived_at = archived ? new Date().toISOString() : null;
    setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, archived_at, pinned: archived ? false : item.pinned } : item));
    const error = await updateConversation(conversation.id, archived ? { archived_at, pinned: false } : { archived_at });
    if (error) {
      setConversations((current) => current.map((item) => item.id === conversation.id ? conversation : item));
      setNotice(`The chat could not be ${archived ? 'archived' : 'restored'}.`);
      return;
    }
    setNotice(archived ? 'Chat archived. Find it under Archived at the bottom of the list.' : 'Chat restored.');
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

  const focusInput = () => window.setTimeout(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, 0);

  const startNew = () => { navigate('/agent'); setPrompt(''); setMode('ask'); setAttachments([]); focusInput(); };

  const pickCapability = (item: CapabilityItem) => {
    setPrompt(item.prompt);
    setMode(item.mode ?? 'ask');
    if (item.scope && scopes.some((entry) => entry.id === item.scope)) setScope(item.scope);
    if (item.attach && !attachments.length) fileRef.current?.click();
    focusInput();
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = conversations.filter((item) => !item.archived_at && (!q || item.title.toLowerCase().includes(q)));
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
  const archived = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((item) => item.archived_at && (!q || item.title.toLowerCase().includes(q)));
  }, [conversations, query]);

  useEffect(() => {
    if (!menuFor) return undefined;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        document.querySelector<HTMLButtonElement>(`[data-menu-trigger="${menuFor}"]`)?.focus();
      } else if ((event.target as Element | null)?.closest?.('.agent-row-menu, [data-menu-trigger]')) return;
      setMenuFor(null);
      setConfirmDelete(null);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [menuFor]);

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant');
  const modes = MODES.filter((item) => isAvailable(item.needs, capabilities));
  const modeInfo = modes.find((item) => item.id === mode);
  const disabled = listState === 'missing' || capabilities?.chat === false;
  const canSend = Boolean(prompt.trim() || attachments.length) && !sending && !disabled;
  const empty = !activeId && !messages.length;
  const suggestions = SUGGESTIONS.filter((item) => isAvailable(item.needs, capabilities) && scopes.some((entry) => entry.id === item.scope));
  const voiceAvailable = capabilities?.voice !== false;

  const composer = <form className="agent-composer" data-mode={mode} data-ready={canSend ? '' : undefined} aria-label="Message Agent"
    onSubmit={(event) => { event.preventDefault(); void send(prompt); }}
    onDragOver={(event) => { event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); void addFiles(event.dataTransfer.files); }}>
    {attachments.length > 0 && <ul className="agent-attachments" aria-label="Attachments">
      {attachments.map((item, index) => <li key={`${item.name}-${index}`} data-kind={item.kind}>
        {item.dataUrl ? <img src={item.dataUrl} alt="" /> : <span className="agent-file-icon"><FileText aria-hidden="true" /></span>}
        <span className="agent-attachment-text"><strong>{item.name}</strong><span>{item.kind === 'image' ? 'Image' : 'Text'} · {fileSize(item.size)}</span></span>
        <button type="button" onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${item.name}`}><X aria-hidden="true" /></button>
      </li>)}
    </ul>}
    <label className="sr-only" htmlFor="agent-prompt">Message Flown Agent</label>
    <textarea id="agent-prompt" ref={inputRef} value={prompt} rows={empty ? 3 : 1} disabled={disabled}
      placeholder={modeInfo?.placeholder || (empty ? 'Ask about your work, or describe what to research or create…' : 'Ask a follow-up…')}
      onChange={(event) => setPrompt(event.target.value)}
      onPaste={(event) => { if (event.clipboardData.files.length) { event.preventDefault(); void addFiles(event.clipboardData.files); } }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(prompt); }
      }} />
    <div className="agent-composer-bar">
      <div className="agent-composer-tools">
        <span className="agent-tip-wrap">
          <button type="button" className="agent-tool" onClick={() => fileRef.current?.click()} disabled={disabled || attachments.length >= 4} aria-label="Attach files" aria-describedby="agent-tip-attach"><Paperclip aria-hidden="true" /></button>
          <span className="agent-tip" role="tooltip" id="agent-tip-attach">{attachments.length >= 4 ? 'Up to 4 files per message' : 'Attach images or text files'}</span>
        </span>
        <input ref={fileRef} type="file" hidden multiple accept="image/*,.txt,.md,.csv,.json,.tsv,.html,.xml,.yaml,.yml,.log" onChange={(event) => { void addFiles(event.target.files); }} />
        <ScopePicker scope={effectiveScope} scopes={scopes} onChange={setScope} disabled={disabled || (capabilities !== null && !contextsSupported)} unsupported={capabilities !== null && !contextsSupported} />
        <span className="agent-tool-sep" aria-hidden="true" />
        <div className="agent-modes" role="group" aria-label="Mode">
          {modes.map(({ id, label, icon: Icon, tip }) => <span key={id} className="agent-tip-wrap">
            <button type="button" className="agent-chip" aria-pressed={mode === id} disabled={disabled} aria-describedby={`agent-tip-${id}`} aria-label={label}
              onClick={() => { setMode((current) => current === id ? 'ask' : id); inputRef.current?.focus(); }}>
              <Icon aria-hidden="true" /><span>{label}</span>
            </button>
            <span className="agent-tip" role="tooltip" id={`agent-tip-${id}`}>{tip}</span>
          </span>)}
        </div>
      </div>
      <div className="agent-composer-send">
        {voiceAvailable && <span className="agent-tip-wrap">
          <button type="button" className="agent-tool" aria-pressed={voice} onClick={() => setVoice(true)} disabled={listState === 'missing'} aria-label="Start a voice conversation" aria-describedby="agent-tip-voice">
            {voice ? <span className="agent-rec" aria-hidden="true" /> : <AudioLines aria-hidden="true" />}
          </button>
          <span className="agent-tip" role="tooltip" id="agent-tip-voice">{voice ? 'Voice conversation in progress' : 'Talk with Agent out loud'}</span>
        </span>}
        <button type="submit" className="agent-send" disabled={!canSend} aria-label="Send">{sending ? <LoaderCircle className="agent-spin" aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}</button>
      </div>
    </div>
  </form>;

  const openMenu = (id: string) => {
    setConfirmDelete(null);
    setMenuFor((current) => current === id ? null : id);
    window.setTimeout(() => document.querySelector<HTMLElement>(`.agent-row-menu [role="menuitem"]`)?.focus(), 0);
  };

  const row = (item: AgentConversation) => {
    const open = menuFor === item.id;
    return <li key={item.id} className="agent-history-row" aria-current={item.id === activeId ? 'page' : undefined} data-menu={open ? '' : undefined}>
      {renaming === item.id
        ? <input className="agent-rename" defaultValue={item.title} autoFocus aria-label="Chat name"
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => { void rename(item, event.target.value); }}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setRenaming(null); }} />
        : <>
          <a href={`/agent/${item.id}`} title={item.title} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); navigate(`/agent/${item.id}`); }}>
            {item.pinned && <Pin className="agent-pin-mark" aria-label="Pinned" />}<span>{item.title}</span>
          </a>
          <button type="button" className="agent-row-more" data-menu-trigger={item.id} aria-haspopup="menu" aria-expanded={open}
            onClick={() => openMenu(item.id)} aria-label={`Options for ${item.title}`}><MoreHorizontal aria-hidden="true" /></button>
        </>}
      {open && <div className="agent-row-menu agent-pop" role="menu" aria-label={`Options for ${item.title}`} onKeyDown={menuKeys}>
        {confirmDelete === item.id
          ? <div className="agent-confirm">
            <p>Delete this chat and its files? This can’t be undone.</p>
            <span>
              <button type="button" role="menuitem" className="agent-ghost" onClick={() => { setConfirmDelete(null); setMenuFor(null); }}>Cancel</button>
              <button type="button" role="menuitem" className="agent-danger" onClick={() => { setMenuFor(null); void remove(item); }}>Delete</button>
            </span>
          </div>
          : <>
            <button type="button" role="menuitem" onClick={() => { setMenuFor(null); setRenaming(item.id); }}><Pencil aria-hidden="true" />Rename</button>
            {!item.archived_at && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); void togglePin(item); }}>
              {item.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}{item.pinned ? 'Unpin' : 'Pin'}
            </button>}
            <button type="button" role="menuitem" onClick={() => { void setArchived(item, !item.archived_at); }}>
              {item.archived_at ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}{item.archived_at ? 'Restore' : 'Archive'}
            </button>
            <button type="button" role="menuitem" data-danger="" onClick={() => {
              setConfirmDelete(item.id);
              window.setTimeout(() => document.querySelector<HTMLElement>('.agent-confirm [role="menuitem"]')?.focus(), 0);
            }}><Trash2 aria-hidden="true" />Delete</button>
          </>}
      </div>}
    </li>;
  };

  const handlersFor = (message: AgentMessage): BlockHandlers => ({
    interactive: message.id === lastAssistant?.id && !sending,
    onSend: (text) => { void send(text); },
    onAnswer: (index, answers) => answer(message, index, answers),
    onOpen: setArtifact,
    onRetryImage: (index) => { void retryImage(message, index); },
    onCreateTask: (index, input) => createTask(message, index, input),
  });

  const activeScope = scopeInfo(effectiveScope);

  return <div className="agent-workspace" data-collapsed={collapsed ? '' : undefined} data-panel={artifact ? '' : undefined}>
    <aside className="agent-history" data-open={drawer ? '' : undefined} aria-label="Agent chats">
      <div className="agent-history-head">
        <p className="agent-history-title"><AgentMark size={22} />Agent</p>
        <button type="button" className="agent-icon-button agent-only-wide" onClick={() => setCollapsed(true)} aria-label="Hide chats" title="Hide chats"><PanelLeft aria-hidden="true" /></button>
        <button type="button" className="agent-icon-button agent-only-narrow" onClick={() => setDrawer(false)} aria-label="Close chats"><X aria-hidden="true" /></button>
      </div>
      <button type="button" className="agent-new" onClick={startNew}><SquarePen aria-hidden="true" />New chat</button>
      <label className="agent-search"><Search aria-hidden="true" /><span className="sr-only">Search chats</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search chats" type="search" />
      </label>
      <nav className="agent-history-list" aria-label="Past chats">
        {listState === 'loading' && <ul className="agent-history-skeleton" aria-label="Loading chats">{[0, 1, 2, 3, 4].map((index) => <li key={index} />)}</ul>}
        {listState === 'error' && <p className="agent-history-note">Chats could not be loaded. {listError}</p>}
        {listState === 'ready' && !conversations.length && <p className="agent-history-note">Your chats will appear here, grouped by day.</p>}
        {listState === 'ready' && conversations.length > 0 && !groups.length && !archived.length && <p className="agent-history-note">No chats match “{query}”.</p>}
        {groups.map((group) => <section key={group.label}>
          <h2>{group.label === 'Pinned' && <Pin aria-hidden="true" />}{group.label}</h2>
          <ul>{group.items.map(row)}</ul>
        </section>)}
        {archived.length > 0 && <section className="agent-archived">
          <h2>
            <button type="button" aria-expanded={showArchived || Boolean(query.trim())} onClick={() => setShowArchived((value) => !value)}>
              <ChevronRight aria-hidden="true" />Archived<span>{archived.length}</span>
            </button>
          </h2>
          {(showArchived || Boolean(query.trim())) && <ul>{archived.map(row)}</ul>}
        </section>}
      </nav>
      <p className="agent-history-foot"><Lock aria-hidden="true" />Chats are private to you.</p>
    </aside>
    {drawer && <button type="button" className="agent-scrim" aria-label="Close chats" onClick={() => setDrawer(false)} />}

    <main className="agent-main" data-home={empty ? '' : undefined} aria-label={active?.title || 'New chat'}>
      <header className="agent-bar">
        <button type="button" className="agent-icon-button agent-only-narrow" onClick={() => setDrawer(true)} aria-label="Show chats"><PanelLeft aria-hidden="true" /></button>
        {collapsed && <button type="button" className="agent-icon-button agent-only-wide" onClick={() => setCollapsed(false)} aria-label="Show chats"><PanelLeft aria-hidden="true" /></button>}
        {!empty && <h1 className="agent-bar-title">{active?.title || (activeId && loadingMessages ? 'Loading…' : 'New chat')}</h1>}
        <span className="agent-bar-actions">
          <CapabilitiesMenu capabilities={capabilities} onPick={pickCapability} />
          {active && <button type="button" className="agent-icon-button" onClick={() => { void togglePin(active); }} aria-label={active.pinned ? 'Unpin chat' : 'Pin chat'} aria-pressed={active.pinned} title={active.pinned ? 'Unpin chat' : 'Pin chat'}>{active.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button>}
          {(collapsed || activeId) && <button type="button" className="agent-icon-button" onClick={startNew} aria-label="New chat" title="New chat"><SquarePen aria-hidden="true" /></button>}
        </span>
      </header>

      {listState === 'missing' && <div className="agent-banner" role="status"><strong>Agent needs a database update.</strong> An administrator must apply the Agent migration before chats can be saved.</div>}
      {capabilities?.chat === false && <div className="agent-banner" role="status"><strong>Agent isn’t connected to an AI model yet.</strong> An administrator must set the Azure OpenAI settings for the agent function.</div>}
      {capabilities?.chat && !contextsSupported && <div className="agent-banner" role="status"><strong>Agent is running an older service.</strong> Choosing what Agent works with, cited records and web research appear once the updated agent function is deployed.</div>}

      {empty ? <div className="agent-home">
        <div className="agent-welcome">
          <AgentMark size={44} live />
          <h1 className="agent-greeting">Your Flown workspace, intelligently connected.</h1>
          <p className="agent-sub">Research, create, analyze, and manage work across your organization.</p>
        </div>
        {composer}
        {suggestions.length > 0 && <ul className="agent-starters" aria-label="Suggestions">
          {suggestions.map((item) => {
            const Icon = item.icon;
            return <li key={item.title}><button type="button" disabled={disabled} onClick={() => { void send(item.prompt, { mode: item.mode, scope: item.scope }); }}>
              <span className="agent-starter-area"><Icon aria-hidden="true" />{item.area}</span>
              <strong>{item.title}</strong><span className="agent-starter-detail">{item.detail}</span>
            </button></li>;
          })}
        </ul>}
      </div> : <>
        <div ref={scrollRef} className="agent-thread" aria-live="polite" aria-busy={sending}>
          <div className="agent-thread-inner">
            {loadingMessages && <p className="agent-history-note">Loading chat…</p>}
            {messages.map((message, index) => {
              const showTime = index === 0 || new Date(message.created_at).getTime() - new Date(messages[index - 1].created_at).getTime() > 3600000;
              const sources = message.blocks.find((block) => block.type === 'sources');
              const meta = message.blocks.find((block) => block.type === 'context');
              const metaLabel = meta?.type === 'context' ? [scopeInfo(meta.scope).label, meta.mode ? MODES.find((item) => item.id === meta.mode)?.label : ''].filter(Boolean).join(' · ') : '';
              return <React.Fragment key={message.id}>
                {showTime && <p className="agent-day">{new Date(message.created_at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · {timeLabel(message.created_at)}</p>}
                {message.role === 'user'
                  ? <div className="agent-user">
                    {message.attachments.length > 0 && <ul className="agent-user-files">{message.attachments.map((item, i) => <li key={i}>{item.dataUrl ? <img src={item.dataUrl} alt={item.name} /> : <><FileText aria-hidden="true" />{item.name}</>}</li>)}</ul>}
                    <p className="agent-bubble">{visibleText(message.content)}</p>
                    {(metaLabel || message.source === 'voice') && <span className="agent-user-meta">{message.source === 'voice' ? 'Said aloud' : metaLabel}</span>}
                  </div>
                  : <article className="agent-reply">
                    <header>
                      <AgentMark size={24} />
                      <strong>Flown Agent</strong>
                      {message.status && <span className="agent-status">{message.status}</span>}
                      <time dateTime={message.created_at}>{timeLabel(message.created_at)}</time>
                    </header>
                    <div className="agent-reply-body">
                      <CitationContext.Provider value={sources?.type === 'sources' ? sources.items : []}>
                        <AgentBlocks blocks={message.blocks} handlers={handlersFor(message)} messageId={message.id} />
                      </CitationContext.Provider>
                      {sources?.type === 'sources' && <SourcesView items={sources.items} />}
                    </div>
                    <div className="agent-reply-actions">
                      <button type="button" className="agent-icon-button" onClick={() => { void copyMessage(message); }} aria-label="Copy reply" title="Copy">{copiedId === message.id ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}</button>
                      {message.id === lastAssistant?.id && message.source === 'text' && <button type="button" className="agent-icon-button" disabled={sending} onClick={() => { void regenerate(); }} aria-label="Write another answer" title="Write another answer"><RefreshCw aria-hidden="true" /></button>}
                    </div>
                    {message.id === lastAssistant?.id && !sending && message.followups.length > 0 && <div className="agent-followups">
                      <h3>Suggested next</h3>
                      <ul>{message.followups.map((item) => <li key={item}><button type="button" onClick={() => { void send(item); }}>{item}<ArrowUp aria-hidden="true" /></button></li>)}</ul>
                    </div>}
                  </article>}
              </React.Fragment>;
            })}
            {sending && <div className="agent-reply agent-thinking" role="status" aria-label="Agent is working">
              <header><AgentMark size={24} live /><strong>Flown Agent</strong><span className="agent-status">Working with {activeScope.label}</span></header>
              <Steps steps={steps} />
            </div>}
            {failure && <div className="agent-failure" role="alert">
              <p>{failure.text}</p>
              <button type="button" className="agent-ghost" onClick={failure.retry}><RefreshCw aria-hidden="true" />Try again</button>
            </div>}
          </div>
        </div>
        <div className="agent-dock">{composer}<p className="agent-disclaimer">Agent can make mistakes. It never sends, saves or changes anything without your confirmation.</p></div>
      </>}
      {notice && <p className="agent-toast" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X aria-hidden="true" /></button></p>}
    </main>

    {artifact && <AgentArtifactPanel artifact={artifact} onClose={() => setArtifact(null)} onUpdate={updateArtifact} />}
    {voice && <Suspense fallback={null}><AgentVoice available={capabilities ? capabilities.voice : null} history={historyFor(messages)} onEnd={(turns) => { void endVoice(turns); }} /></Suspense>}
  </div>;
}
