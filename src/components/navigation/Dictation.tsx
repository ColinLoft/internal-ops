import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { supabase } from '../../lib/supabase';

type Editable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

const TEXT_INPUTS = new Set(['text', 'search', 'email', 'url', 'tel', '']);

export const isDictationTarget = (element: Element | null): element is Editable => {
  if (!(element instanceof HTMLElement) || element.closest('[data-dictation-ignore]')) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) return TEXT_INPUTS.has(element.type) && !element.readOnly && !element.disabled;
  return element.isContentEditable;
};

const recognitionConstructor = (): RecognitionConstructor | null => {
  const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
};

const fieldLabel = (element: Editable) => element.getAttribute('aria-label')
  || (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.labels?.[0]?.textContent || element.placeholder : '')
  || '';

/** Light tidy-up used when the AI clean-up is unavailable. */
export const tidyTranscript = (text: string, startOfField: boolean) => {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return startOfField ? tidy.charAt(0).toUpperCase() + tidy.slice(1) : tidy;
};

const cleanTranscript = async (text: string, field: string, startOfField: boolean) => {
  try {
    const request = supabase.functions.invoke('workspace-ai', { body: { mode: 'dictation', prompt: text, field } });
    const timeout = new Promise<null>((resolve) => { window.setTimeout(() => resolve(null), 4000); });
    const result = await Promise.race([request, timeout]);
    const cleaned = (result?.data as { text?: unknown } | null)?.text;
    if (!result?.error && typeof cleaned === 'string' && cleaned.trim()) return cleaned.trim();
  } catch {
    // Fall through to the local tidy-up.
  }
  return tidyTranscript(text, startOfField);
};

/** Types text into a field the way a keyboard would, so React-controlled inputs see the change. */
export const insertIntoField = (element: Editable, text: string, selection?: [number, number]) => {
  element.focus();
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const [start, end] = selection ?? [element.selectionStart ?? element.value.length, element.selectionEnd ?? element.value.length];
    element.setSelectionRange(start, end);
    const before = element.value.slice(0, start);
    const spaced = before && !/\s$/.test(before) ? ` ${text}` : text;
    if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, spaced)) return;
    const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, `${before}${spaced}${element.value.slice(end)}`);
    element.setSelectionRange(start + spaced.length, start + spaced.length);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (typeof document.execCommand !== 'function' || !document.execCommand('insertText', false, text)) {
    element.append(document.createTextNode(text));
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }
};

/**
 * Dictation for any text field. The button keeps focus in the field on mouse press, and remembers
 * the last field and caret for keyboard users, so speech lands where the person was typing.
 */
export const DictationButton: React.FC<{ fallbackTarget: () => HTMLElement | null }> = ({ fallbackTarget }) => {
  const [state, setState] = useState<'idle' | 'listening' | 'cleaning'>('idle');
  const [transcript, setTranscript] = useState('');
  const [message, setMessage] = useState('');
  const lastField = useRef<Editable | null>(null);
  const lastSelection = useRef<WeakMap<Element, [number, number]>>(new WeakMap());
  const recognition = useRef<Recognition | null>(null);
  const finalText = useRef('');
  const cancelled = useRef(false);
  const target = useRef<Editable | null>(null);
  const supported = typeof window !== 'undefined' && recognitionConstructor() !== null;

  useEffect(() => {
    const remember = (event: FocusEvent) => {
      if (isDictationTarget(event.target as Element)) lastField.current = event.target as Editable;
    };
    const keepCaret = (event: FocusEvent) => {
      const element = event.target;
      if ((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && isDictationTarget(element)) {
        lastSelection.current.set(element, [element.selectionStart ?? element.value.length, element.selectionEnd ?? element.value.length]);
      }
    };
    document.addEventListener('focusin', remember);
    document.addEventListener('focusout', keepCaret);
    return () => {
      document.removeEventListener('focusin', remember);
      document.removeEventListener('focusout', keepCaret);
      recognition.current?.abort();
    };
  }, []);

  const finish = async () => {
    const field = target.current;
    const text = finalText.current.trim();
    recognition.current = null;
    if (cancelled.current || !field || !text || !field.isConnected) {
      setState('idle');
      if (!cancelled.current && !text) setMessage('No speech was heard.');
      return;
    }
    setState('cleaning');
    const isText = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
    const selection = isText ? lastSelection.current.get(field) : undefined;
    const startOfField = isText ? !(field.value.slice(0, selection?.[0] ?? field.value.length).trim()) : !field.textContent?.trim();
    const cleaned = await cleanTranscript(text, fieldLabel(field), startOfField);
    insertIntoField(field, cleaned, isText && document.activeElement !== field ? selection : undefined);
    setState('idle');
    setTranscript('');
  };

  const start = () => {
    const Constructor = recognitionConstructor();
    if (!Constructor) { setMessage('Dictation needs Chrome, Edge or Safari.'); return; }
    const active = document.activeElement;
    const field = isDictationTarget(active) ? active : lastField.current?.isConnected ? lastField.current : fallbackTarget();
    if (!field || !isDictationTarget(field)) { setMessage('Click into a field first.'); return; }
    target.current = field;
    finalText.current = '';
    cancelled.current = false;
    setTranscript('');
    setMessage('');
    const listener = new Constructor();
    listener.continuous = true;
    listener.interimResults = true;
    listener.lang = navigator.language || 'en-US';
    listener.onresult = (event) => {
      let interim = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText.current += `${result[0].transcript} `;
        else interim += result[0].transcript;
      }
      setTranscript(`${finalText.current}${interim}`.trim());
    };
    listener.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') setMessage('Allow microphone access to dictate.');
      else if (event.error !== 'aborted' && event.error !== 'no-speech') setMessage('Dictation stopped. Try again.');
    };
    listener.onend = () => { void finish(); };
    recognition.current = listener;
    try {
      listener.start();
      setState('listening');
    } catch {
      recognition.current = null;
      setMessage('Dictation could not start.');
    }
  };

  const stop = (cancel = false) => {
    cancelled.current = cancel;
    recognition.current?.stop();
  };

  useEffect(() => {
    if (state !== 'listening') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); cancelled.current = true; recognition.current?.stop(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const listening = state === 'listening';
  return (
    <div className="workspace-dictation" data-dictation-ignore>
      <button
        type="button"
        className="workspace-topbar-control"
        aria-pressed={listening}
        aria-label={listening ? 'Stop dictation and insert text' : 'Dictate into the selected field'}
        title={supported ? (listening ? 'Stop dictation' : 'Dictate into the selected field') : 'Dictation needs Chrome, Edge or Safari'}
        disabled={state === 'cleaning'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (listening ? stop() : start())}
      >
        {listening ? <Square aria-hidden="true" strokeWidth={1.75} /> : <Mic aria-hidden="true" strokeWidth={1.75} />}
        {listening && <span className="workspace-dictation-live" aria-hidden="true" />}
      </button>
      {(listening || state === 'cleaning' || message) && (
        <div className="workspace-dictation-status" role="status" onMouseDown={(event) => event.preventDefault()}>
          {message ? (
            <p>{message}</p>
          ) : (
            <>
              <p className="workspace-dictation-label">{listening ? 'Listening… press Esc to cancel' : 'Tidying the text…'}</p>
              <p className="workspace-dictation-text">{transcript || 'Start speaking.'}</p>
              {listening && (
                <div className="workspace-dictation-actions">
                  <button type="button" onClick={() => stop(true)}>Cancel</button>
                  <button type="button" className="workspace-dictation-insert" onClick={() => stop()}>Insert</button>
                </div>
              )}
            </>
          )}
          {message && <button type="button" className="workspace-dictation-dismiss" onClick={() => setMessage('')}>Dismiss</button>}
        </div>
      )}
    </div>
  );
};
