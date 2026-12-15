import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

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
const recognitionConstructor = () => {
  const scope: Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor } = window;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
};
const append = (base: string, text: string) => !text ? base : `${base}${base && !/\s$/.test(base) ? ' ' : ''}${text}`;

export function DictationPanel({ onInsert, onCancel }: { onInsert: (text: string) => void; onCancel: () => void }) {
  const [state, setState] = useState<'idle' | 'listening' | 'stopping' | 'stopped'>('idle');
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const editor = useRef<HTMLTextAreaElement>(null);
  const recognition = useRef<Recognition | null>(null);
  const progress = useRef({ committed: '', seen: 0, committedThrough: 0 });
  const supported = Boolean(recognitionConstructor());

  useEffect(() => {
    editor.current?.focus();
    return () => {
      const active = recognition.current;
      recognition.current = null;
      active?.abort();
    };
  }, []);

  const start = () => {
    const Constructor = recognitionConstructor();
    if (!Constructor || recognition.current) return;
    const listener = new Constructor();
    recognition.current = listener;
    progress.current = { committed: draft, seen: 0, committedThrough: 0 };
    listener.continuous = true;
    listener.interimResults = true;
    listener.lang = navigator.language || 'en-US';
    const finish = () => {
      recognition.current = null;
      setState('stopped');
    };
    listener.onresult = ({ results }) => {
      if (recognition.current !== listener) return;
      const session = progress.current;
      session.seen = results.length;
      session.committedThrough = Math.min(session.committedThrough, results.length);
      let interim = '';
      for (let index = session.committedThrough; index < results.length; index += 1) {
        const result = results[index];
        const text = result[0].transcript.trim();
        if (result.isFinal) {
          session.committed = append(session.committed, text);
          session.committedThrough = index + 1;
        } else {
          interim = append(interim, text);
        }
      }
      setDraft(append(session.committed, interim));
    };
    listener.onerror = ({ error }) => {
      if (recognition.current !== listener) return;
      setMessage(error === 'not-allowed' || error === 'service-not-allowed'
        ? 'Allow microphone access to record.'
        : error === 'no-speech' ? 'No speech detected. You can try again or type below.'
        : 'Recording stopped unexpectedly. You can try again or type below.');
      finish();
    };
    listener.onend = () => { if (recognition.current === listener) finish(); };
    setMessage('');
    setState('listening');
    try {
      listener.start();
      editor.current?.focus();
    } catch (error) {
      console.warn('Voice input could not start:', error);
      setMessage('Recording could not start. Try again or type below.');
      finish();
    }
  };

  const listening = state === 'listening';
  const stopping = state === 'stopping';
  const stop = () => {
    const active = recognition.current;
    if (!active) return;
    setState('stopping');
    editor.current?.focus();
    try {
      active.stop();
    } catch (error) {
      console.warn('Voice input could not stop:', error);
      recognition.current = null;
      setState('stopped');
      setMessage('Recording ended. Your draft is still available.');
      active.abort();
    }
  };
  return (
    <section role="dialog" aria-label="Voice input" className="workspace-voice-panel" data-listening={listening}>
      <header className="workspace-voice-head">
        <Mic size={20} aria-hidden="true" />
        <div>
          <h2>Voice input</h2>
          <p role="status">{listening ? 'Listening…' : stopping ? 'Finishing recording…' : state === 'stopped' ? 'Recording stopped' : 'Ready to record'}</p>
        </div>
        <span className="workspace-voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      </header>
      <textarea
        ref={editor}
        aria-label="Transcription"
        placeholder={listening ? 'Start speaking…' : 'Speak or type your search here'}
        value={draft}
        onChange={(event) => {
          const text = event.target.value;
          // Once edited, leave the displayed speech alone and append only new recognition results.
          progress.current.committed = text;
          progress.current.committedThrough = progress.current.seen;
          setDraft(text);
        }}
      />
      {message && <p className="workspace-voice-note" role="status">{message}</p>}
      {!supported && <p className="workspace-voice-note">Speech recognition is unavailable in this browser. You can still type and insert text.</p>}
      <footer className="workspace-voice-actions">
        <button type="button" disabled={!supported || stopping} onClick={listening ? stop : start}>
          {listening || stopping ? <Square size={14} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
          {listening || stopping ? 'Stop recording' : 'Start recording'}
        </button>
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" className="workspace-voice-insert" disabled={!draft.trim() || listening || stopping} onClick={() => onInsert(draft.trim())}>Insert</button>
      </footer>
    </section>
  );
}
