import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, LoaderCircle, Mic, Square, X } from 'lucide-react';
import { MAX_VOICE_MS, openMicrophone, recordVoice, transcribeVoice, voiceError } from '../../lib/voiceCapture';
import { captureVoiceTarget, copyVoiceText, reserveVoiceClipboard } from '../../lib/voiceDestination';
import { useVoicePreferences, voiceShortcut, voiceShortcutLabel } from '../../lib/voicePreferences';
import { voiceInputRequest } from '../../lib/voiceRequest';

type Status = 'Ready' | 'Listening' | 'Transcribing' | 'Copied' | 'Error';

type Session = {
  abort: AbortController;
  destination: ReturnType<typeof captureVoiceTarget>;
  stream?: MediaStream;
  recording?: ReturnType<typeof recordVoice>;
  limit?: ReturnType<typeof setTimeout>;
  finishing?: boolean;
};

function release(session: Session) {
  clearTimeout(session.limit);
  try { session.recording?.stop(); }
  finally { session.stream?.getTracks().forEach((track) => track.stop()); }
}

export function DictationButton() {
  const preferences = useVoicePreferences();
  const session = useRef<Session | null>(null);
  const buttonTarget = useRef<ReturnType<typeof captureVoiceTarget>>(undefined);
  const [status, setStatus] = useState<Status>('Ready');
  const [detail, setDetail] = useState('');
  const [uncopied, setUncopied] = useState('');

  const cancel = useCallback(() => {
    const active = session.current;
    session.current = null;
    if (active) {
      active.abort.abort();
      try { release(active); }
      catch (error) { console.warn('Could not cancel voice recording:', error); }
    }
    setStatus('Ready');
    setDetail('');
    setUncopied('');
  }, []);

  const fail = useCallback((active: Session, error: unknown) => {
    if (session.current !== active) return;
    cancel();
    setDetail(voiceError(error));
    setStatus('Error');
  }, [cancel]);

  const stop = useCallback(() => {
    const active = session.current;
    if (!active || active.finishing) return;
    if (!active.recording) { cancel(); return; }
    active.finishing = true;
    setStatus('Transcribing');
    try { release(active); }
    catch (error) { fail(active, error); return; }

    const text = active.recording.audio.then((audio) => transcribeVoice(audio, active.abort.signal));
    const clipboard = reserveVoiceClipboard(text);
    void (async () => {
      try {
        const transcript = await text;
        if (session.current !== active) return;
        const inserted = active.destination?.(transcript);
        const copied = await clipboard || (session.current === active && await copyVoiceText(transcript));
        if (session.current !== active) return;
        session.current = null;
        if (copied) setStatus('Copied');
        else {
          setUncopied(transcript);
          setStatus('Error');
          setDetail(inserted ? 'Inserted. Clipboard access was blocked.' : 'Clipboard access was blocked.');
        }
      } catch (error) { fail(active, error); }
    })();
  }, [cancel, fail]);

  const start = useCallback((destination: Session['destination']) => {
    if (session.current) return;
    const active: Session = { abort: new AbortController(), destination };
    session.current = active;
    setDetail('Opening microphone…');
    setUncopied('');
    setStatus('Listening');
    void (async () => {
      try {
        if (typeof MediaRecorder === 'undefined') throw new Error('This browser does not support audio recording.');
        active.stream = await openMicrophone(preferences.microphone);
        if (session.current !== active) { release(active); return; }
        active.recording = recordVoice(active.stream);
        void active.recording.audio.catch((error) => fail(active, error));
        for (const track of active.stream.getAudioTracks()) {
          track.addEventListener('ended', () => fail(active, new Error('Microphone disconnected. Reconnect it and try again.')), { once: true });
        }
        active.limit = setTimeout(stop, MAX_VOICE_MS);
        setDetail('');
      } catch (error) { fail(active, error); }
    })();
  }, [fail, preferences.microphone, stop]);

  const toggle = useCallback((destination: Session['destination']) => {
    if (session.current) stop();
    else start(destination);
  }, [start, stop]);

  useEffect(() => {
    const onRequest = (event: Event) => {
      if (event instanceof CustomEvent && event.detail instanceof HTMLTextAreaElement && event.detail.isConnected) {
        toggle(captureVoiceTarget(event.detail));
      }
    };
    window.addEventListener(voiceInputRequest, onRequest);
    return () => window.removeEventListener(voiceInputRequest, onRequest);
  }, [toggle]);

  useEffect(() => {
    let press: ReturnType<typeof setTimeout> | undefined;
    let held = false;
    let key = '';
    let lastTap = -Infinity;
    let paired = false;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && session.current) {
        event.preventDefault();
        clearTimeout(press);
        held = false;
        paired = false;
        key = '';
        lastTap = -Infinity;
        cancel();
        return;
      }
      if (event.defaultPrevented || (event.target instanceof Element && event.target.closest('[data-voice-shortcut]')) ||
          voiceShortcut(event) !== preferences.shortcut) return;
      event.preventDefault();
      if (event.repeat || key) return;
      key = event.code;
      const target = captureVoiceTarget(document.activeElement);
      const now = performance.now();
      if (now - lastTap < 350) {
        paired = true;
        lastTap = -Infinity;
        toggle(target);
      } else if (preferences.mode === 'hold') {
        press = setTimeout(() => {
          if (session.current) return;
          held = true;
          start(target);
        }, 160);
      } else if (!preferences.doubleTap) {
        toggle(target);
      }
    };
    const keyup = (event: KeyboardEvent) => {
      if (!key || (event.code !== key && !['Control', 'Alt', 'Meta', 'Shift'].includes(event.key))) return;
      clearTimeout(press);
      key = '';
      if (paired) paired = false;
      else if (held) { held = false; stop(); }
      else if (preferences.mode === 'hold' || preferences.doubleTap) lastTap = performance.now();
    };
    const blur = () => {
      clearTimeout(press);
      if (held) cancel();
      held = false;
      key = '';
      lastTap = -Infinity;
      paired = false;
    };
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      blur();
    };
  }, [cancel, preferences, start, stop, toggle]);

  useEffect(() => () => {
    const active = session.current;
    session.current = null;
    if (active) {
      active.abort.abort();
      try { release(active); }
      catch (error) { console.warn('Could not close voice recording:', error); }
    }
  }, []);

  useEffect(() => {
    if (status !== 'Copied') return;
    const timer = setTimeout(() => setStatus('Ready'), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  const recording = status === 'Listening';
  const listening = recording && !detail;
  const finished = status === 'Transcribing';
  const Icon = listening ? Square : status === 'Copied' ? Check : status === 'Error' ? AlertCircle : recording || finished ? LoaderCircle : Mic;
  return <>
    <button
      type="button"
      className="workspace-topbar-control workspace-voice-trigger"
      title={`Voice input · ${voiceShortcutLabel(preferences.shortcut)}`}
      aria-label={recording ? 'Stop recording' : 'Start voice input'}
      aria-pressed={recording}
      disabled={finished}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        buttonTarget.current = captureVoiceTarget(document.activeElement);
        if (buttonTarget.current) event.preventDefault();
      }}
      onFocus={(event) => {
        buttonTarget.current ||= captureVoiceTarget(event.relatedTarget instanceof Element ? event.relatedTarget : null);
      }}
      onClick={() => {
        toggle(buttonTarget.current ?? captureVoiceTarget(document.activeElement));
        buttonTarget.current = undefined;
      }}
    >
      {listening ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" strokeWidth={1.75} />}
    </button>
    <div className={status === 'Ready' ? 'sr-only' : 'workspace-topbar-panel workspace-voice-indicator'} data-state={status}>
      <span className="workspace-voice-status" role="status">
        <Icon size={15} aria-hidden="true" />
        {detail || status}
        {listening && <span className="workspace-voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
      </span>
      {uncopied && <button type="button" onClick={async () => {
        if (await copyVoiceText(uncopied)) { setUncopied(''); setDetail(''); setStatus('Copied'); }
        else setDetail('Copy failed. Allow clipboard access in your browser.');
      }}>Copy</button>}
      {(recording || finished || status === 'Error') && <button type="button" aria-label={status === 'Error' ? 'Dismiss voice error' : 'Cancel voice input'} onClick={cancel}><X size={15} aria-hidden="true" /></button>}
    </div>
  </>;
}
