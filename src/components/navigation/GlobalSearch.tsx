import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useAppAccess } from '../../lib/useAppAccess';
import { useRecordSearch } from '../../lib/useRecordSearch';

type SearchAction = {
  id: string;
  type: string;
  title: string;
  detail: string;
  keywords?: string;
  onSelect: () => void;
};

const navigate = (path: string) => {
  if (`${window.location.pathname}${window.location.search}` !== path) window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export const GlobalSearch: React.FC<{ className?: string }> = ({ className = '' }) => {
  const {
    channels, conversations, messages, users, calendarEvents, searchQuery, setSearchQuery,
    setActiveTab, setActiveConversationId, setActiveChannelId, openUserProfile,
  } = useWorkspace();
  const query = searchQuery.trim().toLowerCase();
  const recordHits = useRecordSearch(searchQuery);
  const { level: engineeringAccess, loaded: engineeringAccessLoaded } = useAppAccess('engineering');
  const [open, setOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);

  const commands: SearchAction[] = [
    { id: 'go-home', type: 'Go to', title: 'Home', detail: 'Daily overview', keywords: 'dashboard overview', onSelect: () => navigate('/home') },
    { id: 'go-tasks', type: 'Go to', title: 'Tasks', detail: 'Work in progress and due dates', keywords: 'programs work', onSelect: () => navigate('/programs/tasks') },
    { id: 'new-task', type: 'Create', title: 'New task', detail: 'Create a task', keywords: 'add task', onSelect: () => navigate('/programs/tasks?newTask=') },
    { id: 'go-calendar', type: 'Go to', title: 'Calendar', detail: 'Events and deadlines', keywords: 'schedule', onSelect: () => navigate('/calendar') },
    { id: 'go-messages', type: 'Go to', title: 'Messages', detail: 'Channels and direct messages', keywords: 'chat inbox', onSelect: () => navigate('/messages') },
    { id: 'go-companies', type: 'Go to', title: 'Companies', detail: 'Customers and funders', keywords: 'customers crm organizations', onSelect: () => navigate('/customers/organizations') },
    { id: 'go-pipeline', type: 'Go to', title: 'Pipeline', detail: 'Grants and follow-ups', keywords: 'grants funding', onSelect: () => navigate('/company/grants') },
    { id: 'new-grant', type: 'Create', title: 'New grant', detail: 'Add a grant to the pipeline', keywords: 'add funding', onSelect: () => navigate('/company/grants?newGrant=1') },
    { id: 'log-flight', type: 'Create', title: 'Log flight', detail: 'Record a flight or test against an airframe', keywords: 'aircraft hardware test', onSelect: () => navigate('/engineering/hardware/flights?newFlight=1') },
    { id: 'go-catalog', type: 'Go to', title: 'Product catalog', detail: 'Wildfire products and pricing', keywords: 'inventory products', onSelect: () => navigate('/wildfire/catalog') },
  ];

  const workspaceResults: SearchAction[] = query ? [
    ...channels
      .filter((channel) => `${channel.name} ${channel.description}`.toLowerCase().includes(query))
      .map((channel) => ({
        id: `channel-${channel.id}`, type: 'Channel', title: `#${channel.name}`, detail: channel.description,
        onSelect: () => { setActiveTab('channels'); setActiveChannelId(channel.id); },
      })),
    ...conversations
      .filter((conversation) => `${conversation.name} ${conversation.lastMessage?.text || ''}`.toLowerCase().includes(query))
      .map((conversation) => ({
        id: `conversation-${conversation.id}`, type: 'Direct message', title: conversation.name,
        detail: conversation.lastMessage?.text || 'Open conversation',
        onSelect: () => { setActiveTab('messages'); setActiveConversationId(conversation.id); },
      })),
    ...Object.entries(messages).flatMap(([targetId, targetMessages]) => {
      const isChannel = channels.some((channel) => channel.id === targetId);
      const conversation = conversations.find((item) => item.id === targetId);
      if (!isChannel && !conversation) return [];
      return targetMessages
        .filter((message) => message.text.toLowerCase().includes(query))
        .map((message) => ({
          id: `message-${message.id}`, type: 'Message', title: message.senderName, detail: message.text,
          onSelect: () => {
            if (isChannel) { setActiveTab('channels'); setActiveChannelId(targetId); }
            else { setActiveTab('messages'); setActiveConversationId(targetId); }
          },
        }));
    }),
    ...users
      .filter((user) => `${user.name} ${user.role} ${user.email}`.toLowerCase().includes(query))
      .map((user) => ({
        id: `user-${user.id}`, type: 'Person', title: user.name, detail: `${user.role} · ${user.email}`,
        onSelect: () => openUserProfile(user),
      })),
    ...calendarEvents
      .filter((event) => `${event.title} ${event.description || ''} ${event.location || ''}`.toLowerCase().includes(query))
      .map((event) => ({
        id: `event-${event.id}`, type: 'Calendar event', title: event.title,
        detail: `${event.date}${event.location ? ` · ${event.location}` : ''}`,
        onSelect: () => navigate('/calendar'),
      })),
    ...recordHits
      .filter((hit) => !(hit.type === 'Message' && Object.values(messages).some((list) => list.some((message) => message.id === hit.recordId))))
      .map((hit) => ({
        id: hit.id, type: hit.type, title: hit.title, detail: hit.detail,
        onSelect: () => {
          if (hit.conversationId) {
            if (channels.some((channel) => channel.id === hit.conversationId)) {
              setActiveTab('channels');
              setActiveChannelId(hit.conversationId);
            } else {
              setActiveTab('messages');
              setActiveConversationId(hit.conversationId);
            }
            return;
          }
          navigate(hit.path);
        },
      })),
  ] : [];

  const filteredCommands = commands.filter((command) =>
    (command.id !== 'log-flight' || (engineeringAccessLoaded && engineeringAccess >= 2))
    && `${command.title} ${command.detail} ${command.keywords || ''}`.toLowerCase().includes(query)
  );
  const matchingResults = [...filteredCommands, ...workspaceResults];
  const perType = new Map<string, number>();
  const searchResults = !query ? filteredCommands : matchingResults.filter((result) => {
    const count = perType.get(result.type) ?? 0;
    perType.set(result.type, count + 1);
    return count < 4;
  }).slice(0, 16);

  const close = useCallback(() => {
    setOpen(false);
    setSearchQuery('');
    setSelectedIndex(0);
  }, [setSearchQuery]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchQuery('');
        setSelectedIndex(0);
        setOpen(true);
      } else if (open && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close, open, setSearchQuery]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    return () => previousFocus?.focus();
  }, [open]);

  useEffect(() => setSelectedIndex(0), [searchQuery]);

  const select = (action: SearchAction) => {
    close();
    action.onSelect();
  };

  return (
    <>
      <button type="button" onClick={() => { setSearchQuery(''); setSelectedIndex(0); setOpen(true); }} aria-haspopup="dialog" aria-expanded={open} className={`workspace-search-trigger flex min-h-10 w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 text-left text-sm text-white/75 transition-colors hover:bg-white/10 hover:text-white ${className}`}>
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Search or jump to…</span>
        <kbd className="rounded border border-white/15 px-1.5 py-0.5 text-[11px] text-white/60">⌘K</kbd>
      </button>
      {open && <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/70 px-3 pb-6 pt-[10vh] sm:pt-24" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
        <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="command-bar-title" onKeyDownCapture={(event) => {
          if (event.key !== 'Tab') return;
          const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)') ?? [])];
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }} className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
          <h2 id="command-bar-title" className="sr-only">Search and commands</h2>
          <div className="flex items-center gap-3 border-b border-slate-200 px-4">
            <Search className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            <input ref={inputRef} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} role="combobox" aria-expanded="true" aria-autocomplete="list" aria-haspopup="listbox" aria-label="Search records or commands" aria-controls="command-bar-results" aria-activedescendant={searchResults.length ? `command-result-${selectedIndex}` : undefined} placeholder="Search records or run a command…" className="min-h-14 min-w-0 flex-1 bg-transparent text-base text-slate-900 outline-none placeholder:text-slate-500" onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && searchResults.length) { event.preventDefault(); setSelectedIndex((index) => (index + 1) % searchResults.length); }
              if (event.key === 'ArrowUp' && searchResults.length) { event.preventDefault(); setSelectedIndex((index) => (index - 1 + searchResults.length) % searchResults.length); }
              if (event.key === 'Home' && searchResults.length) { event.preventDefault(); setSelectedIndex(0); }
              if (event.key === 'End' && searchResults.length) { event.preventDefault(); setSelectedIndex(searchResults.length - 1); }
              if (event.key === 'Enter' && searchResults[selectedIndex]) { event.preventDefault(); select(searchResults[selectedIndex]); }
            }} />
            <button type="button" onClick={close} aria-label="Close command bar" className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X className="h-4 w-4" /></button>
          </div>
          <div id="command-bar-results" role="listbox" aria-label="Search results" className="max-h-[min(60vh,32rem)] overflow-y-auto p-2">
            {!query && <p className="px-3 pb-1 pt-2 text-xs font-medium text-slate-600">Quick actions</p>}
            {searchResults.map((result, index) => (
              <button key={result.id} id={`command-result-${index}`} type="button" role="option" aria-selected={index === selectedIndex} onMouseEnter={() => setSelectedIndex(index)} onClick={() => select(result)} className={`command-option flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ${index === selectedIndex ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-slate-600">{result.type}</span>
                  <span className="block truncate text-sm font-semibold text-slate-900">{result.title}</span>
                  <span className="block truncate text-xs text-slate-600">{result.detail}</span>
                </span>
                {index === selectedIndex && <ArrowRight className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />}
              </button>
            ))}
            {query && !searchResults.length && <p className="px-3 py-8 text-center text-sm text-slate-600">No matching records or commands.</p>}
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-xs text-slate-600">
            <span>Use ↑↓ to navigate</span>
            <span><kbd className="rounded border border-slate-300 px-1">Enter</kbd> to open <kbd className="ml-2 rounded border border-slate-300 px-1">Esc</kbd> to close</span>
          </div>
        </section>
      </div>}
    </>
  );
};
