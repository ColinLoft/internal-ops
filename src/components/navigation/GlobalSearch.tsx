import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { LoaderCircle, Search, Sparkles } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { navigate } from '../../lib/navigate';
import { useRecordSearch, type RecordHit } from '../../lib/useRecordSearch';
import { runSmartSearch, type SearchPlan } from '../../lib/smartSearch';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { allowedPages, matchPages } from './pageIndex';

export const GlobalSearch: React.FC<{ className?: string; onRequestOpen?: () => void; variant?: 'sidebar' | 'topbar'; voiceInputRef?: React.Ref<(text: string) => void> }> = ({ className = '', onRequestOpen, variant = 'sidebar', voiceInputRef }) => {
  const {
    users, calendarEvents, searchQuery, setSearchQuery, setActiveTab, openUserProfile,
  } = useWorkspace();
  const query = searchQuery.trim().toLowerCase();
  const recordHits = useRecordSearch(searchQuery);
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const pageHits = matchPages(allowedPages(access, isVisible), searchQuery);
  const topbar = variant === 'topbar';
  const [engaged, setEngaged] = useState(false);
  const [smart, setSmart] = useState(false);
  const [smartPrompt, setSmartPrompt] = useState('');
  const [smartResult, setSmartResult] = useState<{ status: 'loading' | 'done'; prompt: string; plan?: SearchPlan; hits: RecordHit[] } | null>(null);
  const smartRun = useRef(0);
  const runSmart = async () => {
    const text = smartPrompt.trim();
    if (text.length < 2) return;
    const run = ++smartRun.current;
    setSmartResult({ status: 'loading', prompt: text, hits: [] });
    const { plan, hits } = await runSmartSearch(text);
    if (run === smartRun.current) setSmartResult({ status: 'done', prompt: text, plan, hits });
  };
  const toggleSmart = () => {
    setSmart((on) => !on);
    setSmartResult(null);
    smartRun.current += 1;
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };
  const allResults = query
    ? [
        ...pageHits.map((page) => ({
          id: `page-${page.path}`,
          type: 'Page' as const,
          title: page.label,
          detail: page.area,
          onSelect: () => navigate(page.path),
        })),
        ...users
          .filter((user) => `${user.name} ${user.role} ${user.email}`.toLowerCase().includes(query))
          .map((user) => ({
            id: `user-${user.id}`,
            type: 'Person' as const,
            title: user.name,
            detail: `${user.role} · ${user.email}`,
            onSelect: () => openUserProfile(user),
          })),
        ...calendarEvents
          .filter((event) => `${event.title} ${event.description || ''} ${event.location || ''}`.toLowerCase().includes(query))
          .map((event) => ({
            id: `event-${event.id}`,
            type: 'Calendar event' as const,
            title: event.title,
            detail: `${event.date}${event.location ? ` · ${event.location}` : ''}`,
            onSelect: () => setActiveTab('calendar'),
          })),
        ...recordHits.map((hit) => ({
          id: hit.id,
          type: hit.type,
          title: hit.title,
          detail: hit.detail,
          onSelect: () => navigate(hit.path),
        })),
      ]
    : [];
  // Cap each result type so one busy source cannot hide tasks, events or records.
  const perType = new Map<string, number>();
  const searchResults = allResults.filter((result) => {
    const count = perType.get(result.type) ?? 0;
    perType.set(result.type, count + 1);
    return count < 4;
  }).slice(0, 16);

  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(voiceInputRef, () => (text: string) => {
    if (smart) {
      smartRun.current += 1;
      setSmartResult(null);
      setSmartPrompt(text);
    } else {
      setSearchQuery(text);
    }
    inputRef.current?.focus();
  }, [smart, setSearchQuery]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onRequestOpen?.();
        window.requestAnimationFrame(() => inputRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onRequestOpen]);

  return (
    <div className={`relative ${className}`} onFocus={topbar ? () => setEngaged(true) : undefined} onBlur={topbar ? (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false);
    } : undefined}>
      <Search aria-hidden="true" className={topbar ? 'workspace-search-icon' : 'pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60'} />
      <input
        ref={inputRef}
        type={topbar ? 'search' : 'text'}
        value={smart ? smartPrompt : searchQuery}
        onChange={(event) => (smart ? setSmartPrompt(event.target.value) : setSearchQuery(event.target.value))}
        onKeyDown={(event) => {
          if (smart) {
            if (event.key === 'Enter') { event.preventDefault(); void runSmart(); }
            if (event.key === 'Escape') { setSmartPrompt(''); setSmartResult(null); smartRun.current += 1; }
            return;
          }
          if (event.key === 'Escape') setSearchQuery('');
          if (event.key === 'Enter' && searchResults[0]) {
            searchResults[0].onSelect();
            setSearchQuery('');
          }
        }}
        placeholder={smart ? 'Describe what you need…' : topbar ? 'Search' : 'Search everything...'}
        aria-label={smart ? 'Smart search: describe the records you need' : topbar ? 'Search Flown' : 'Search everything'}
        className={topbar ? `workspace-search-input${smart ? ' is-smart' : ''}` : 'w-full rounded-xl border border-white/20 bg-white/10 py-2 pl-9 pr-3 text-xs font-medium text-white outline-none transition-colors placeholder:text-white/60 focus:border-white/40 focus:bg-white/20'}
      />
      {topbar && (
        <button type="button" className="workspace-search-smart" aria-pressed={smart} title={smart ? 'Back to quick search' : 'Smart search: describe what you need and AI finds the records'} onClick={toggleSmart}>
          <Sparkles aria-hidden="true" strokeWidth={1.75} />
          Smart search
        </button>
      )}
      {!topbar && !searchQuery && <kbd aria-hidden="true" className={topbar ? 'workspace-search-shortcut' : 'pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white/70'}>⌘ K</kbd>}
      {smart && engaged && (smartPrompt.trim() || smartResult) && (
        <div data-search-results className="workspace-search-results">
          {!smartResult || smartResult.prompt !== smartPrompt.trim() ? (
            <p className="workspace-search-note">Press Enter to find records that match.</p>
          ) : smartResult.status === 'loading' ? (
            <p role="status" className="workspace-search-note"><LoaderCircle aria-hidden="true" className="animate-spin" /> Finding records…</p>
          ) : (
            <>
              <p role="status" className="workspace-search-note">
                {smartResult.hits.length ? `${smartResult.hits.length} ${smartResult.hits.length === 1 ? 'record' : 'records'}` : 'No records found'}
                {smartResult.plan?.terms.length ? ` for ${smartResult.plan.terms.map((term) => `“${term}”`).join(', ')}` : ''}
                {smartResult.plan?.types.length ? ` in ${smartResult.plan.types.join(', ')}` : ''}
              </p>
              {smartResult.hits.map((hit) => (
                <button key={hit.id} type="button" className="workspace-search-hit" onClick={() => { navigate(hit.path); setSmartPrompt(''); setSmartResult(null); inputRef.current?.blur(); }}>
                  <span className="workspace-search-hit-type">{hit.type}</span>
                  <span className="workspace-search-hit-title">{hit.title}</span>
                  {hit.detail && <span className="workspace-search-hit-detail">{hit.detail.replace(/_/g, ' ')}</span>}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      {!smart && query && (!topbar || engaged) && (
        <div data-search-results className={topbar ? 'workspace-search-results' : 'absolute left-0 top-full z-[80] mt-2 max-h-80 w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl'}>
          {searchResults.length > 0 ? searchResults.map((result) => (
            <button
              key={result.id}
              type="button"
              onClick={() => {
                result.onSelect();
                setSearchQuery('');
              }}
              className={topbar ? 'workspace-search-hit' : 'w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-brand-50'}
            >
              <span className={topbar ? 'workspace-search-hit-type' : 'block text-xs font-semibold text-brand-600'}>{result.type}</span>
              <span className={topbar ? 'workspace-search-hit-title' : 'block truncate text-xs font-semibold text-slate-800'}>{result.title}</span>
              <span className={topbar ? 'workspace-search-hit-detail' : 'block truncate text-xs text-slate-500'}>{result.detail}</span>
            </button>
          )) : (
            <p className={topbar ? 'workspace-search-note' : 'px-3 py-4 text-center text-xs text-slate-500'}>No matching results</p>
          )}
        </div>
      )}
    </div>
  );
};
