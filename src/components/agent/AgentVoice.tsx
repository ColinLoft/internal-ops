import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff } from 'lucide-react';
import { callAgent } from './agentStore';
import { AgentMark } from './AgentBlocks';

export type VoiceTurn = { role: 'user' | 'assistant'; text: string };
type VoiceMessage = { role: 'user' | 'assistant'; content: string };
type Phase = 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'error';

const PHASE_LABEL: Record<Phase, string> = {
  connecting: 'Connecting…',
  listening: 'Listening',
  hearing: 'Listening',
  thinking: 'Thinking…',
  speaking: 'Speaking',
  error: 'Voice is unavailable',
};

/** Drives a CSS variable from an audio stream's loudness, without React re-renders. */
function meter(stream: MediaStream, target: HTMLElement, variable: string) {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => undefined;
  const context = new AudioCtx();
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  context.createMediaStreamSource(stream).connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  let frame = 0;
  let level = 0;
  const loop = () => {
    analyser.getByteFrequencyData(data);
    const average = data.reduce((sum, value) => sum + value, 0) / data.length / 255;
    level = level * 0.8 + Math.min(1, average * 2.4) * 0.2;
    target.style.setProperty(variable, level.toFixed(3));
    frame = requestAnimationFrame(loop);
  };
  loop();
  return () => { cancelAnimationFrame(frame); void context.close(); };
}

export function AgentVoice({ available, history, onEnd }: {
  available: boolean | null;
  history: VoiceMessage[];
  onEnd: (turns: VoiceTurn[]) => void;
}) {
  const [phase, setPhase] = useState<Phase>('connecting');
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(false);
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [live, setLive] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const micRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const turnsRef = useRef<VoiceTurn[]>([]);
  const draftRef = useRef('');
  const endButton = useRef<HTMLButtonElement>(null);
  const historyRef = useRef(history);
  historyRef.current = history;

  const addTurn = useCallback((turn: VoiceTurn) => {
    if (!turn.text.trim()) return;
    turnsRef.current = [...turnsRef.current, { ...turn, text: turn.text.trim() }];
    setTurns(turnsRef.current);
  }, []);

  useEffect(() => {
    if (available === false) { setPhase('error'); setError('Voice conversations need an Azure OpenAI realtime model. An administrator must deploy gpt-realtime and set AZURE_OPENAI_REALTIME_DEPLOYMENT.'); return undefined; }
    if (available === null) return undefined;
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') throw new Error('This browser cannot hold a voice conversation.');
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (cancelled) { mic.getTracks().forEach((track) => track.stop()); return; }
        micRef.current = mic;
        if (stageRef.current) cleanups.push(meter(mic, stageRef.current, '--mic'));
        const peer = new RTCPeerConnection();
        peerRef.current = peer;
        peer.addTrack(mic.getAudioTracks()[0], mic);
        peer.ontrack = ({ streams }) => {
          if (audioRef.current) audioRef.current.srcObject = streams[0];
          if (stageRef.current) cleanups.push(meter(streams[0], stageRef.current, '--ai'));
        };
        peer.onconnectionstatechange = () => {
          if (['failed', 'disconnected'].includes(peer.connectionState) && !cancelled) { setPhase('error'); setError('The voice connection dropped. End the call and try again.'); }
        };
        const events = peer.createDataChannel('oai-events');
        events.onopen = () => setPhase('listening');
        events.onmessage = ({ data }) => {
          let event: Record<string, unknown>;
          try { event = JSON.parse(data); } catch { return; }
          switch (event.type) {
            case 'input_audio_buffer.speech_started': setPhase('hearing'); break;
            case 'input_audio_buffer.speech_stopped': setPhase('thinking'); break;
            case 'output_audio_buffer.started': setPhase('speaking'); break;
            case 'output_audio_buffer.stopped': case 'output_audio_buffer.cleared': setPhase('listening'); break;
            case 'conversation.item.input_audio_transcription.completed': addTurn({ role: 'user', text: String(event.transcript || '') }); break;
            case 'response.output_audio_transcript.delta': case 'response.audio_transcript.delta':
              draftRef.current += String(event.delta || ''); setLive(draftRef.current); break;
            case 'response.output_audio_transcript.done': case 'response.audio_transcript.done':
              addTurn({ role: 'assistant', text: String(event.transcript || draftRef.current) }); draftRef.current = ''; setLive(''); break;
            case 'error': {
              const details = event.error && typeof event.error === 'object' ? event.error as Record<string, unknown> : {};
              setError(String(details.message || 'The voice service reported an error.'));
              break;
            }
            default: break;
          }
        };
        await peer.setLocalDescription(await peer.createOffer());
        const { data: answer, error: answerError } = await callAgent<{ sdp: string }>({ action: 'voice', sdp: peer.localDescription?.sdp, messages: historyRef.current.slice(-8) });
        if (cancelled) return;
        if (answerError || !answer?.sdp) throw new Error(answerError || 'The voice session could not start.');
        await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
      } catch (reason) {
        if (cancelled) return;
        setPhase('error');
        setError(reason instanceof DOMException && reason.name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow it in your browser’s site settings, then try again.'
          : reason instanceof Error ? reason.message : 'The voice session could not start.');
      }
    })();
    return () => {
      cancelled = true;
      cleanups.forEach((cleanup) => cleanup());
      peerRef.current?.close();
      micRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [available, addTurn]);

  useEffect(() => { endButton.current?.focus(); }, []);

  const end = useCallback(() => {
    const final = draftRef.current.trim() ? [...turnsRef.current, { role: 'assistant' as const, text: draftRef.current.trim() }] : turnsRef.current;
    onEnd(final);
  }, [onEnd]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') end();
      if ((event.key === 'm' || event.key === 'M') && (event.metaKey || event.ctrlKey) && event.shiftKey) { event.preventDefault(); setMuted((value) => !value); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [end]);

  useEffect(() => { micRef.current?.getAudioTracks().forEach((track) => { track.enabled = !muted; }); }, [muted]);

  const last = turns.slice(-4);
  return <div className="agent-voice" role="dialog" aria-modal="true" aria-label="Voice conversation with Flown Agent">
    <div className="agent-voice-top"><AgentMark size={26} /><span>Flown Agent</span><span className="agent-voice-hint">Talk naturally. You can interrupt at any time.</span></div>
    <div ref={stageRef} className="agent-voice-stage" data-phase={phase} data-muted={muted ? '' : undefined}>
      <div className="agent-voice-orb" aria-hidden="true"><span /><span /><span /></div>
      <p className="agent-voice-phase" aria-live="polite">{muted && phase !== 'error' ? 'Microphone off' : PHASE_LABEL[phase]}</p>
      {error && <p className="agent-voice-error" role="alert">{error}</p>}
    </div>
    <div className="agent-voice-captions" aria-live="polite">
      {last.map((turn, index) => <p key={`${turns.length}-${index}`} data-role={turn.role}><span>{turn.role === 'user' ? 'You' : 'Agent'}</span>{turn.text}</p>)}
      {live && <p data-role="assistant" data-live=""><span>Agent</span>{live}</p>}
      {!last.length && !live && phase !== 'error' && <p className="agent-voice-empty">Say hello, or ask about your grants, tasks or next meeting.</p>}
    </div>
    <div className="agent-voice-controls">
      <button type="button" className="agent-voice-button" aria-pressed={muted} disabled={phase === 'error' || phase === 'connecting'} onClick={() => setMuted((value) => !value)} aria-label={muted ? 'Turn microphone on' : 'Turn microphone off'} title="Mute (⌘⇧M)">
        {muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
      </button>
      <button ref={endButton} type="button" className="agent-voice-button" data-end="" onClick={end} aria-label="End voice conversation" title="End (Esc)"><PhoneOff aria-hidden="true" /></button>
    </div>
    <p className="agent-voice-foot">{turns.length ? 'The transcript is saved to this chat when you end.' : 'Nothing is saved until something is said.'}</p>
    <audio ref={audioRef} autoPlay />
  </div>;
}
