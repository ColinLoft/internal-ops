import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Message } from '../../types/chat';

export function ChatConversationSearch({ onSearch, onOpen, onClose }: {
  onSearch: (text: string, signal: AbortSignal) => Promise<Message[]>;
  onOpen: (message: Message, signal: AbortSignal) => Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Message[]>();
  const [pending, setPending] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  return <section className="chat-search chat-gutter" aria-label="Search this conversation" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
  }}>
    <div className="chat-measure">
      <form role="search" className="chat-search-form" onSubmit={async (event) => {
        event.preventDefault();
        if (!query.trim() || opening) return;
        request.current?.abort();
        const next = new AbortController();
        request.current = next;
        setResults(undefined);
        setPending(true);
        setError('');
        try {
          const matches = await onSearch(query.trim(), next.signal);
          if (!next.signal.aborted) setResults(matches);
        } catch (error) {
          if (!next.signal.aborted) setError(`Search failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        } finally {
          if (!next.signal.aborted) setPending(false);
        }
      }}>
        <Search aria-hidden="true" />
        <input autoFocus aria-label="Search messages" placeholder="Search messages in this conversation" maxLength={160} value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="submit" className="chat-text-button" disabled={!query.trim() || opening}>Search</button>
        <button type="button" className="chat-control chat-small" aria-label="Close conversation search" onClick={onClose}><X /></button>
      </form>
      {pending && <p className="chat-search-status" role="status">Searching messages…</p>}
      {error && <p className="chat-search-status chat-danger" role="alert">{error}</p>}
      {results && <div className="chat-scroll chat-search-results">
        <p className="chat-search-status" role="status">{results.length > 30 ? 'Showing the 30 most recent matches' : results.length ? `${results.length} ${results.length === 1 ? 'match' : 'matches'}` : 'No matching messages'}</p>
        <ul>{results.slice(0, 30).map((message) => <li key={message.id}>
          <button type="button" className="chat-search-result" disabled={opening} onClick={async () => {
            const next = new AbortController();
            request.current = next;
            setOpening(true);
            setError('');
            try { await onOpen(message, next.signal); }
            catch (error) { if (!next.signal.aborted) setError(`Could not open message: ${error instanceof Error ? error.message : 'Unknown error'}`); }
            finally { if (!next.signal.aborted) setOpening(false); }
          }}>
            <span className="chat-byline">{message.senderName}<time className="chat-time" dateTime={message.createdAt}>{message.createdAt ? new Date(message.createdAt).toLocaleDateString([], { dateStyle: 'medium' }) : message.timestamp}</time></span>
            <span className="chat-search-excerpt">{message.text}</span>
            {message.parentId && <span className="chat-meta">Thread reply</span>}
          </button>
        </li>)}</ul>
      </div>}
    </div>
  </section>;
}
