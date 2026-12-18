import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LocalAudioTrack, LocalVideoTrack } from 'livekit-client';
import { ArrowLeft, CalendarClock, ChevronDown, LoaderCircle, Lock, Maximize2, Mic, MicOff, Minimize2, Settings2, Video, VideoOff, Volume2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  MeetingRoomError, callMeetingRoom, forgetGuest, recalledGuest, rememberGuest,
  initials, type JoinResult, type MeetingViewer, type PublicMeeting,
} from '../../lib/meetingRoom';
import { MeetingRoom, type DoneReason } from './MeetingRoom';
import { makeSpeakerTestTone, openCamera, openMicrophone, setMeetingBackground, supportsSpeakerSelection, type MeetingBackground } from './meetingDevices';
import './meetingRoom.css';

type Phase =
  | { kind: 'loading' }
  | { kind: 'missing'; message: string }
  | { kind: 'prejoin' }
  | { kind: 'waiting'; participantId: string; secret?: string }
  | { kind: 'room'; participantId: string; secret?: string; serverUrl: string; token: string }
  | { kind: 'done'; reason: DoneReason | 'denied' };

const goTo = (path: string) => {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

const whenText = (meeting: PublicMeeting) => {
  if (meeting.live) return 'In progress now';
  const start = new Date(meeting.startsAt);
  const today = new Date();
  const sameDay = start.toDateString() === today.toDateString();
  const day = sameDay ? 'Today' : start.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  return `${day}, ${start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${meeting.durationMinutes} min`;
};

/** Mic level from 0 to 1, for the "can they hear me" bar. */
const useMicLevel = (track: LocalAudioTrack | null, on: boolean) => {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!track || !on || typeof AudioContext === 'undefined') { setLevel(0); return undefined; }
    const context = new AudioContext();
    const resume = () => { if (context.state === 'suspended') void context.resume().catch(() => undefined); };
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
    const source = context.createMediaStreamSource(new MediaStream([track.mediaStreamTrack]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const value of data) peak = Math.max(peak, Math.abs(value - 128));
      setLevel(Math.min(1, peak / 64));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      void context.close();
    };
  }, [track, on]);
  return level;
};

const MicLevel: React.FC<{ track: LocalAudioTrack | null; enabled: boolean }> = ({ track, enabled }) => {
  const level = useMicLevel(track, enabled);
  const live = Boolean(track && enabled);
  return (
    <div className="flown-prejoin-meter" data-live={live || undefined}>
      <span>{!track ? 'No microphone detected' : enabled ? 'Input level' : 'Microphone muted'}</span>
      {live && (
        <span className="flown-prejoin-level" role="meter" aria-label="Microphone input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          <span style={{ transform: `scaleX(${level})` }} />
        </span>
      )}
    </div>
  );
};

const SpeakerTest: React.FC<{ speakerId?: string }> = ({ speakerId }) => {
  const current = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const stop = useCallback(() => {
    const test = current.current;
    if (!test) return;
    current.current = null;
    test.audio.pause();
    URL.revokeObjectURL(test.url);
  }, []);
  useEffect(() => stop, [stop]);
  const play = async () => {
    setError('');
    setPlaying(true);
    let audio: HTMLAudioElement | undefined;
    try {
      const url = URL.createObjectURL(makeSpeakerTestTone());
      audio = new Audio(url);
      current.current = { audio, url };
      if (speakerId && 'setSinkId' in audio) await audio.setSinkId(speakerId);
      if (current.current?.audio !== audio) return;
      audio.onended = () => {
        stop();
        setPlaying(false);
      };
      await audio.play();
    } catch {
      if (audio && current.current?.audio !== audio) return;
      stop();
      setPlaying(false);
      setError('Could not play the test sound. Check your speaker or choose another output.');
    }
  };
  return (
    <div>
      <button type="button" className="flown-room-ghost" onClick={() => void play()} disabled={playing}>
        <Volume2 aria-hidden="true" /> {playing ? 'Playing test sound…' : 'Test speaker'}
      </button>
      {error && <p className="flown-prejoin-note" role="status">{error}</p>}
    </div>
  );
};

const Preview: React.FC<{ track: LocalVideoTrack | null; name: string }> = ({ track, name }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!track || !element) return undefined;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  return track
    ? <video ref={ref} className="flown-prejoin-video" autoPlay playsInline muted />
    : <div className="flown-prejoin-off"><span aria-hidden="true">{name.trim() ? initials(name) : <VideoOff />}</span><p>Your camera is off</p></div>;
};

export const JoinMeetingPage: React.FC<{ code: string }> = ({ code }) => {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [meeting, setMeeting] = useState<PublicMeeting | null>(null);
  const [viewer, setViewer] = useState<MeetingViewer | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [background, setBackground] = useState<MeetingBackground>('none');
  const [changingBackground, setChangingBackground] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState('');
  const [audio, setAudio] = useState<LocalAudioTrack | null>(null);
  const [video, setVideo] = useState<LocalVideoTrack | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [chosen, setChosen] = useState<{ audioinput?: string; videoinput?: string; audiooutput?: string }>({});
  const [blocked, setBlocked] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const tracksRef = useRef<{ audio: LocalAudioTrack | null; video: LocalVideoTrack | null }>({ audio: null, video: null });
  tracksRef.current = { audio, video };
  const backgroundRef = useRef(background);
  backgroundRef.current = background;
  const inPreview = phase.kind === 'prejoin' || phase.kind === 'waiting';

  // Look the meeting up, and pick a guest's request back up after a refresh.
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: session } = await supabase.auth.getSession();
      if (active) setUserId(session.session?.user.id ?? null);
      try {
        const result = await callMeetingRoom<{ meeting: PublicMeeting; viewer: MeetingViewer | null }>('lookup', { code });
        if (!active) return;
        setMeeting(result.meeting);
        setViewer(result.viewer);
        const host = Boolean(result.viewer?.isHost);
        setCamOn(host ? result.meeting.hostVideo : result.meeting.participantVideo);
        if (result.meeting.ended && !host) { setPhase({ kind: 'done', reason: 'ended' }); return; }
        const recalled = recalledGuest(code);
        if (recalled && !result.viewer) {
          setName(recalled.name ?? '');
          const status = await callMeetingRoom<JoinResult>('status', { participantId: recalled.participantId, secret: recalled.secret }).catch(() => null);
          if (!active) return;
          if (status?.status === 'waiting') { setPhase({ kind: 'waiting', participantId: recalled.participantId, secret: recalled.secret }); return; }
          if (status?.status === 'removed') { setPhase({ kind: 'done', reason: 'removed' }); return; }
          forgetGuest(code);
        }
        setPhase({ kind: 'prejoin' });
      } catch (failure) {
        if (active) setPhase({ kind: 'missing', message: failure instanceof Error ? failure.message : 'This meeting could not be found.' });
      }
    })();
    return () => { active = false; };
  }, [code]);

  // Open the microphone and camera while the person is getting ready.
  useEffect(() => {
    if (!inPreview) return;
    let cancelled = false;
    void (async () => {
      if (!tracksRef.current.audio) {
        const track = await openMicrophone(chosen.audioinput);
        if (cancelled) { track?.stop(); return; }
        setAudio(track);
        if (!track) setBlocked(true);
      }
      const list = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
      if (!cancelled) setDevices(list);
    })();
    return () => { cancelled = true; };
  }, [inPreview, chosen.audioinput]);

  useEffect(() => {
    if (!inPreview) return undefined;
    let cancelled = false;
    if (camOn && !tracksRef.current.video) {
      void openCamera(chosen.videoinput).then(async (track) => {
        if (cancelled) { track?.stop(); return; }
        if (!track) { setBlocked(true); setCamOn(false); return; }
        if (backgroundRef.current !== 'none') {
          const applied = await setMeetingBackground(track, backgroundRef.current);
          if (cancelled) { track.stop(); return; }
          if (!applied) {
            setBackground('none');
            setDeviceMessage('Could not apply the camera effect.');
          }
        }
        setVideo(track);
        setDevices(await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? []);
      });
    }
    if (!camOn && tracksRef.current.video) {
      tracksRef.current.video.stop();
      setVideo(null);
    }
    return () => { cancelled = true; };
  }, [inPreview, camOn, chosen.videoinput]);

  // Stop the devices if the person leaves the page before joining.
  useEffect(() => () => {
    tracksRef.current.audio?.stop();
    tracksRef.current.video?.stop();
  }, []);

  useEffect(() => {
    const sync = () => setExpanded(Boolean(frameRef.current) && document.fullscreenElement === frameRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleExpanded = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void frameRef.current?.requestFullscreen().catch(() => setDeviceMessage('Your browser did not allow the preview to fill the screen.'));
  };

  const pickDevice = async (kind: 'audioinput' | 'videoinput' | 'audiooutput', deviceId: string) => {
    setDeviceMessage('');
    try {
      if (kind === 'audioinput' && audio) await audio.restartTrack({ deviceId: deviceId || undefined });
      if (kind === 'videoinput' && video) await video.restartTrack({ deviceId: deviceId || undefined });
      setChosen((current) => ({ ...current, [kind]: deviceId }));
    } catch {
      setDeviceMessage('Could not switch devices. Check that the device is connected and available.');
    }
  };

  const togglePreviewMic = async () => {
    if (!audio) return;
    setDeviceMessage('');
    try {
      if (micOn) await audio.mute();
      else await audio.unmute();
      setMicOn(!micOn);
    } catch {
      setDeviceMessage('Could not update the microphone. Check that the device is still connected.');
    }
  };

  const changeBackground = async (next: MeetingBackground) => {
    if (!video || changingBackground) return;
    setDeviceMessage('');
    setChangingBackground(true);
    if (await setMeetingBackground(video, next)) setBackground(next);
    else setDeviceMessage('Could not apply that background. Camera effects may not be supported in this browser.');
    setChangingBackground(false);
  };

  const enter = useCallback((result: JoinResult) => {
    if (result.status === 'admitted' && result.serverUrl && result.token) {
      setPhase({ kind: 'room', participantId: result.participantId, secret: result.secret, serverUrl: result.serverUrl, token: result.token });
    } else if (result.status === 'waiting') {
      setPhase({ kind: 'waiting', participantId: result.participantId, secret: result.secret });
    } else if (result.status === 'denied') {
      setPhase({ kind: 'done', reason: 'denied' });
    } else if (result.status === 'removed') {
      setPhase({ kind: 'done', reason: 'removed' });
    }
  }, []);

  const join = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!meeting || busy || changingBackground) return;
    setError('');
    if (!viewer && !name.trim()) { setError('Enter your name so the host knows who is joining.'); return; }
    if (!viewer?.isHost && meeting.needsPasscode && !passcode.trim()) { setError('Enter the meeting passcode.'); return; }
    setBusy(true);
    try {
      const result = await callMeetingRoom<JoinResult>('join', { code, name: name.trim(), email: email.trim(), passcode: passcode.trim() });
      if (!viewer) rememberGuest(code, { participantId: result.participantId, secret: result.secret, name: name.trim() });
      enter(result);
    } catch (failure) {
      setError(failure instanceof MeetingRoomError ? failure.message : 'You could not join right now. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // While waiting, ask every couple of seconds whether the host has let them in.
  useEffect(() => {
    if (phase.kind !== 'waiting') return undefined;
    let active = true;
    const check = async () => {
      try {
        const result = await callMeetingRoom<JoinResult>('status', { participantId: phase.participantId, secret: phase.secret });
        if (active && result.status !== 'waiting') enter({ ...result, participantId: phase.participantId, secret: phase.secret });
      } catch (failure) {
        if (active && failure instanceof MeetingRoomError && failure.status === 404) { forgetGuest(code); setPhase({ kind: 'prejoin' }); }
      }
    };
    const timer = window.setInterval(() => void check(), 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [phase, code, enter]);

  const cancelWaiting = async () => {
    if (phase.kind !== 'waiting') return;
    await callMeetingRoom('leave', { participantId: phase.participantId, secret: phase.secret }).catch(() => undefined);
    forgetGuest(code);
    setPhase({ kind: 'prejoin' });
  };

  const onDone = useCallback((reason: DoneReason) => {
    setAudio(null);
    setVideo(null);
    if (reason !== 'lost') forgetGuest(code);
    setPhase({ kind: 'done', reason });
  }, [code]);

  if (phase.kind === 'room' && meeting) {
    return (
      <MeetingRoom
        meeting={meeting}
        isHost={Boolean(viewer?.isHost)}
        canSeeNotes={Boolean(viewer && (viewer.isHost || viewer.isInvited))}
        selfUserId={userId}
        connection={{ serverUrl: phase.serverUrl, token: phase.token }}
        participantId={phase.participantId}
        secret={phase.secret}
        tracks={{ audio, video }}
        micOn={micOn && Boolean(audio)}
        camOn={camOn && Boolean(video)}
        background={background}
        microphoneId={chosen.audioinput}
        cameraId={chosen.videoinput}
        speakerId={chosen.audiooutput}
        onDone={onDone}
      />
    );
  }

  const staff = Boolean(viewer) || Boolean(userId);
  const header = (
    <header className="flown-prejoin-bar">
      <img src="/flown-wordmark.png" alt="Flown" width="615" height="145" className="flown-prejoin-mark" />
      {staff && <button type="button" className="flown-prejoin-back" onClick={() => goTo('/meetings')}><ArrowLeft aria-hidden="true" /> Meetings</button>}
    </header>
  );

  if (phase.kind === 'loading') {
    return <div className="flown-prejoin">{header}<main className="flown-prejoin-center"><LoaderCircle className="flown-spin" aria-hidden="true" /><p role="status">Opening the meeting…</p></main></div>;
  }

  if (phase.kind === 'missing') {
    return (
      <div className="flown-prejoin">{header}
        <main className="flown-prejoin-center">
          <h1>We could not find that meeting</h1>
          <p>{phase.message} Check the link with the person who sent it.</p>
        </main>
      </div>
    );
  }

  if (phase.kind === 'done') {
    const copy: Record<DoneReason | 'denied', { title: string; body: string; rejoin: boolean }> = {
      left: { title: 'You left the meeting', body: meeting?.topic ?? '', rejoin: true },
      ended: { title: 'The meeting has ended', body: meeting ? `Thanks for joining ${meeting.topic}.` : '', rejoin: Boolean(viewer?.isHost) },
      removed: { title: 'You were removed from the meeting', body: 'The host removed you. Contact them if this was a mistake.', rejoin: false },
      denied: { title: 'The host did not let you in', body: 'You can ask the person who invited you to admit you, then try again.', rejoin: true },
      lost: { title: 'You lost the connection', body: 'Check your internet connection, then rejoin.', rejoin: true },
    };
    const text = copy[phase.reason];
    return (
      <div className="flown-prejoin">{header}
        <main className="flown-prejoin-center">
          <h1>{text.title}</h1>
          {text.body && <p>{text.body}</p>}
          <div className="flown-prejoin-row">
            {text.rejoin && <button type="button" className="flown-room-primary" onClick={() => setPhase({ kind: 'prejoin' })}>Rejoin</button>}
            {staff && <button type="button" className="flown-room-ghost" onClick={() => goTo('/meetings')}>Back to Meetings</button>}
          </div>
        </main>
      </div>
    );
  }

  if (!meeting) return null;
  const isHost = Boolean(viewer?.isHost);
  const admittedDirectly = isHost || Boolean(viewer?.isInvited) || !meeting.waitingRoom;
  const action = isHost ? (meeting.live ? 'Rejoin meeting' : 'Start meeting') : admittedDirectly ? 'Join meeting' : 'Ask to join';
  const displayName = viewer?.name ?? name;
  const list = (kind: MediaDeviceKind) => devices.filter((device) => device.kind === kind && device.deviceId);
  const cameraState = video ? 'ready' : !camOn ? 'off' : 'starting';
  const cameraStatus = { ready: 'Camera is working', off: list('videoinput').length ? 'Camera is off' : 'No camera detected', starting: 'Starting camera…' }[cameraState];
  const hostAvatar = isHost ? viewer?.avatar || meeting.hostAvatar : meeting.hostAvatar;
  const canExpand = Boolean(video) && typeof document !== 'undefined' && document.fullscreenEnabled;

  return (
    <div className="flown-prejoin">
      {header}
      <main className="flown-prejoin-main">
          <section className="flown-prejoin-stage" aria-labelledby="prejoin-preview-title">
            <div className="flown-prejoin-preview-head">
              <h2 id="prejoin-preview-title">Camera preview</h2>
              <span>Only you can see this</span>
            </div>
            <div className="flown-prejoin-frame" ref={frameRef} data-expanded={expanded || undefined}>
              <Preview track={video} name={displayName} />
              {canExpand && (
                <button type="button" className="flown-prejoin-expand" onClick={toggleExpanded} aria-label={expanded ? 'Exit full screen' : 'Expand preview'} title={expanded ? 'Exit full screen' : 'Expand preview'}>
                  {expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                </button>
              )}
              <div className="flown-prejoin-tools" role="group" aria-label="Microphone and camera">
                <button type="button" className="flown-prejoin-toggle" data-off={!micOn || !audio || undefined} onClick={() => void togglePreviewMic()} aria-pressed={!micOn || !audio} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'} disabled={!audio}>
                  {micOn && audio ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
                  <span>{micOn && audio ? 'Mic on' : 'Mic off'}</span>
                </button>
                <button type="button" className="flown-prejoin-toggle" data-off={!camOn || undefined} onClick={() => setCamOn(!camOn)} aria-pressed={!camOn} aria-label={camOn ? 'Turn camera off' : 'Turn camera on'} disabled={changingBackground}>
                  {camOn ? <Video aria-hidden="true" /> : <VideoOff aria-hidden="true" />}
                  <span>{video ? 'Camera on' : camOn ? 'Starting…' : 'Camera off'}</span>
                </button>
              </div>
            </div>
            {blocked && <p className="flown-prejoin-note">Your browser blocked the camera or microphone. Allow them in the address bar, then reload. You can still join and listen.</p>}
          </section>

        <section className="flown-prejoin-side" aria-labelledby="prejoin-topic">
          <h1 id="prejoin-topic">{meeting.topic}</h1>
          <p className="flown-prejoin-when">
            {meeting.live ? <span className="flown-prejoin-live">Live</span> : <CalendarClock aria-hidden="true" />}
            {whenText(meeting)}
          </p>
          <p className="flown-prejoin-host">
            {hostAvatar ? <img src={hostAvatar} alt="" /> : <span aria-hidden="true">{initials(isHost ? displayName || meeting.hostName : meeting.hostName)}</span>}
            {isHost ? 'You are the host' : `Hosted by ${meeting.hostName}`}
          </p>
          {phase.kind === 'waiting' ? (
            <div className="flown-prejoin-waiting" role="status">
              <LoaderCircle className="flown-spin" aria-hidden="true" />
              <div>
                <h2>Waiting for the host to let you in</h2>
                <p>{meeting.hostName.split(' ')[0]} has been told you are here. Keep this page open.</p>
              </div>
              <button type="button" className="flown-room-ghost" onClick={() => void cancelWaiting()}>Cancel</button>
            </div>
          ) : meeting.locked && !isHost ? (
            <p className="flown-prejoin-note"><Lock aria-hidden="true" /> The host has locked this meeting. Nobody new can join right now.</p>
          ) : (
            <form className="flown-prejoin-form" onSubmit={(event) => void join(event)} noValidate>
              {viewer ? (
                <p className="flown-prejoin-as">Joining as <strong>{viewer.name}</strong></p>
              ) : (
                <>
                  <label htmlFor="join-name">Your name</label>
                  <input id="join-name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={80} placeholder="First and last name" />
                  <label htmlFor="join-email">Email <span>(optional)</span></label>
                  <input id="join-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" maxLength={320} placeholder="So the host knows who you are" />
                </>
              )}
              {meeting.needsPasscode && !isHost && (
                <>
                  <label htmlFor="join-passcode">Passcode</label>
                  <input id="join-passcode" value={passcode} onChange={(event) => setPasscode(event.target.value)} autoComplete="off" maxLength={10} inputMode="numeric" />
                </>
              )}
              {error && <p className="flown-prejoin-error" role="alert">{error}</p>}
              <button type="submit" className="flown-prejoin-start" disabled={busy || changingBackground} aria-busy={busy}>
                {busy && <LoaderCircle className="flown-spin" aria-hidden="true" />}
                {busy ? (isHost && !meeting.live ? 'Starting…' : 'Joining…') : action}
              </button>
              {!admittedDirectly && <p className="flown-prejoin-hint">The host will let you in.</p>}
            </form>
          )}
        </section>

          <section className="flown-prejoin-settings" aria-labelledby="prejoin-devices-title">
          <h2 id="prejoin-devices-title">Device settings</h2>
          <div className="flown-prejoin-devices">
            <div className="flown-prejoin-device">
              <label htmlFor="prejoin-microphone">Microphone</label>
              <select id="prejoin-microphone" value={chosen.audioinput ?? ''} onChange={(event) => void pickDevice('audioinput', event.target.value)} disabled={!list('audioinput').length}>
                <option value="">{list('audioinput').length ? 'System default' : 'Not detected'}</option>
                {list('audioinput').filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
              </select>
              <MicLevel track={audio} enabled={micOn} />
            </div>
            <div className="flown-prejoin-device">
              <label htmlFor="prejoin-camera">Camera</label>
              <select id="prejoin-camera" value={chosen.videoinput ?? ''} onChange={(event) => void pickDevice('videoinput', event.target.value)} disabled={!list('videoinput').length || changingBackground}>
                <option value="">{list('videoinput').length ? 'System default' : 'Not detected'}</option>
                {list('videoinput').filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
              </select>
              <p className="flown-prejoin-status" data-state={cameraState}><span aria-hidden="true" />{cameraStatus}</p>
            </div>
          </div>
          <details className="flown-prejoin-advanced">
            <summary><Settings2 aria-hidden="true" /> Advanced device settings <ChevronDown aria-hidden="true" /></summary>
            <div className="flown-prejoin-devices">
              <div className="flown-prejoin-device">
                <label>Speaker
                  <select value={chosen.audiooutput ?? ''} onChange={(event) => void pickDevice('audiooutput', event.target.value)} disabled={!supportsSpeakerSelection() || !list('audiooutput').some((device) => device.deviceId !== 'default')}>
                    <option value="">System default</option>
                    {list('audiooutput').filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>)}
                  </select>
                </label>
                <SpeakerTest key={chosen.audiooutput ?? ''} speakerId={chosen.audiooutput} />
              </div>
              <div className="flown-prejoin-device">
                <label>Camera background
                  <select value={background} disabled={!video || changingBackground} onChange={(event) => void changeBackground(event.target.value as MeetingBackground)}>
                    <option value="none">None</option><option value="blur">Blur</option><option value="mountains">Flown mountains</option>
                  </select>
                </label>
                {!video && <small>Turn on your camera to choose an effect.</small>}
                {changingBackground && <small role="status">Applying background…</small>}
              </div>
            </div>
          </details>
          {deviceMessage && <p className="flown-prejoin-note" role="status">{deviceMessage}</p>}
          </section>
      </main>
    </div>
  );
};

export default JoinMeetingPage;
