import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Bot, LoaderCircle, Sparkles } from 'lucide-react';
import { supabase } from '../../lib/supabase';

type Message = { role: 'user' | 'assistant'; content: string; proposal?: { type: string; targetName: string; content: string } };

/** The Assistant conversation, shared by the full page and the compact top-bar panel. */
export const AssistantConversation: React.FC<{ compact?: boolean; autoFocus?: boolean }> = ({ compact = false, autoFocus = false }) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || sending) return;
    const history = messages.map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: 'user', content: text }]);
    setPrompt('');
    setSending(true);
    setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('workspace-ai', {
        body: { prompt: text, history, activeTab: 'assistant' },
      });
      if (invokeError) {
        setError(invokeError.message || 'The assistant could not respond.');
        return;
      }
      if (!data || typeof data.message !== 'string') {
        setError(typeof data?.error === 'string' ? data.error : 'The assistant returned an invalid response.');
        return;
      }
      const action = data.action && typeof data.action === 'object' ? data.action as Record<string, unknown> : null;
      const proposal = action
        && typeof action.type === 'string'
        && typeof action.targetName === 'string'
        && typeof action.content === 'string'
        ? { type: action.type, targetName: action.targetName, content: action.content }
        : undefined;
      setMessages((current) => [...current, {
        role: 'assistant',
        content: data.message,
        ...(proposal ? { proposal } : {}),
      }]);
      inputRef.current?.focus();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'The assistant could not respond.');
    } finally {
      setSending(false);
    }
  };

  const width = compact ? 'w-full' : 'mx-auto w-full max-w-3xl';
  return (
    <>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className={`${width} flex min-h-full flex-col ${compact ? 'gap-4 px-4 py-4' : 'gap-5 px-4 py-8 sm:px-8'}`}>
          {messages.length === 0 && (
            <div className={`my-auto flex flex-col items-center gap-3 text-center ${compact ? 'py-8' : 'py-16'}`}>
              <Sparkles className="h-7 w-7 text-blue-400" aria-hidden="true" />
              <h2 className="text-base font-medium">What can I help with?</h2>
              <p className="max-w-md text-sm text-[var(--text-muted)]">Ask a question about work, grants, or planning. You approve anything before it is sent or changed.</p>
            </div>
          )}
          {messages.map((message, index) => (
            <article key={`${message.role}-${index}`} className={`${compact ? 'max-w-[92%]' : 'max-w-[85%]'} whitespace-pre-wrap text-sm leading-6 ${message.role === 'user' ? 'ml-auto rounded-lg bg-[var(--surface-raised)] px-4 py-3' : 'mr-auto'}`}>
              {message.content}
              {message.proposal && (
                <div className="mt-3 rounded-md border border-[var(--line)] p-3">
                  <p className="text-xs font-medium text-[var(--text-muted)]">Draft proposal · {message.proposal.targetName}</p>
                  <p className="mt-2 text-sm">{message.proposal.content}</p>
                  <p className="mt-2 text-xs text-[var(--text-muted)]">Not sent. Review and copy it into Chat to send.</p>
                </div>
              )}
            </article>
          ))}
          {sending && <p role="status" className="flex items-center gap-2 text-sm text-[var(--text-muted)]"><LoaderCircle className="h-4 w-4 animate-spin" /> Thinking…</p>}
          {error && <p role="alert" className="rounded-md border border-red-500/30 px-3 py-2 text-sm text-red-300">{error}</p>}
        </div>
      </div>
      <form onSubmit={(event) => void send(event)} className={`border-t border-[var(--line)] ${compact ? 'p-3' : 'p-4 sm:px-8'}`}>
        <div className={`${width} flex items-end gap-3 rounded-lg border border-[var(--line-control)] bg-[var(--surface-raised)] p-2`}>
          <textarea
            ref={inputRef}
            aria-label="Message the Flown assistant"
            rows={1}
            maxLength={6000}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Ask a question…"
            className="max-h-40 min-h-10 flex-1 resize-y bg-transparent px-2 py-2 text-sm outline-none placeholder:text-[var(--text-muted)]"
          />
          <button type="submit" disabled={!prompt.trim() || sending} aria-label="Send message" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50">
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p className={`${width} mt-2 text-xs text-[var(--text-muted)]`}>AI can make mistakes. Review suggestions before acting.</p>
      </form>
    </>
  );
};

export const AssistantPage: React.FC = () => (
  <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--surface-canvas)] text-[var(--text-strong)]">
    <header className="border-b border-[var(--line)] px-5 py-4 sm:px-8">
      <div className="flex items-center gap-3">
        <Bot className="h-5 w-5 text-blue-400" aria-hidden="true" />
        <div>
          <h1 className="text-lg font-semibold">Assistant</h1>
          <p className="text-sm text-[var(--text-muted)]">Ask about your Flown workspace.</p>
        </div>
      </div>
    </header>
    <AssistantConversation />
  </main>
);
