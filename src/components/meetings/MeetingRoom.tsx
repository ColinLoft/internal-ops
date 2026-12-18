import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionQuality, ConnectionState, DisconnectReason, LocalAudioTrack, LocalVideoTrack, Participant, Room, RoomEvent, Track,
  type RemoteParticipant,
} from 'livekit-client';
import {
  Check, Circle, Copy, Ellipsis, Grid2x2, Hand, Lock, LockOpen, MessageSquare, Mic, MicOff, Monitor, MonitorOff,
  LoaderCircle, NotebookPen, PhoneOff, Pin, PinOff, Settings, Signal, Smile, Sparkles, UserMinus, Users, Video, VideoOff, X, LayoutPanelLeft,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  REACTIONS, callMeetingRoom, decodeRoomMessage, encodeRoomMessage, formatElapsed, gridColumns, initials,
  leaveOnUnload, meetingJoinUrl, type PublicMeeting,
} from '../../lib/meetingRoom';
import { setMeetingBackground, supportsSpeakerSelection, type MeetingBackground } from './meetingDevices';

export type DoneReason = 'left' | 'ended' | 'removed' | 'lost';

interface Props {
  meeting: PublicMeeting;
  isHost: boolean;
  canSeeNotes: boolean;
  selfUserId: string | null;
  connection: { serverUrl: string; token: string };
  participantId: string;
  secret?: string;
  tracks: { audio: LocalAudioTrack | null; video: LocalVideoTrack | null };
  micOn: boolean;
  camOn: boolean;
  background: MeetingBackground;
  microphoneId?: string;
  cameraId?: string;
  speakerId?: string;
  onDone: (reason: DoneReason) => void;
}

interface Tile {
  identity: string;
  name: string;
  isLocal: boolean;
  role: 'host' | 'member' | 'guest';
  avatar: string;
  participantId: string;
  camera?: Track;
  screen?: Track;
  micMuted: boolean;
  micSid?: string;
  speaking: boolean;
  hand: number;
}

interface ChatLine { id: string; identity: string; name: string; text: string; at: number; self: boolean }
interface Floating { key: number; identity: string; name: string; emoji: string }
interface Waiting { id: string; display_name: string; email: string | null; role: string; requested_at: string }
type Panel = 'people' | 'chat' | 'notes' | null;

const QUALITY_LABELS: Record<ConnectionQuality, string> = {
  [ConnectionQuality.Excellent]: 'Excellent',
  [ConnectionQuality.Good]: 'Good',
  [ConnectionQuality.Poor]: 'Poor',
  [ConnectionQuality.Lost]: 'Lost',
  [ConnectionQuality.Unknown]: 'Checking',
};

const metadataOf = (participant: Participant) => {
  try {
    const value = JSON.parse(participant.metadata || '{}') as { role?: Tile['role']; participantId?: string; avatar?: string };
    return { role: value.role ?? 'member', participantId: value.participantId ?? '', avatar: value.avatar ?? '' };
  } catch {
    return { role: 'member' as const, participantId: '', avatar: '' };
  }
};

const tileOf = (participant: Participant, isLocal: boolean): Tile => {
  const meta = metadataOf(participant);
  const mic = participant.getTrackPublication(Track.Source.Microphone);
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const screen = participant.getTrackPublication(Track.Source.ScreenShare);
  return {
    identity: participant.identity,
    name: participant.name || 'Guest',
    isLocal,
    role: meta.role,
    avatar: meta.avatar,
    participantId: meta.participantId,
    camera: camera && !camera.isMuted ? camera.track : undefined,
    screen: screen && !screen.isMuted ? screen.track : undefined,
    micMuted: !mic || mic.isMuted,
    micSid: mic?.trackSid,
    speaking: participant.isSpeaking,
    hand: Number(participant.attributes?.hand || 0),
  };
};

const VideoView = React.memo(function VideoView({ track, mirror, contain }: { track: Track; mirror?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className="flown-tile-video" data-mirror={mirror || undefined} data-contain={contain || undefined} />;
});

const AudioOut: React.FC<{ track: Track; speakerId?: string }> = ({ track, speakerId }) => {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  useEffect(() => {
    const element = ref.current;
    if (speakerId !== undefined && element && 'setSinkId' in element) {
      void element.setSinkId(speakerId).catch((error: unknown) => console.warn('Could not route meeting audio to the selected speaker.', error));
    }
  }, [speakerId]);
  return <audio ref={ref} autoPlay />;
};

const Avatar: React.FC<{ name: string; src?: string; size?: 'sm' | 'lg' }> = ({ name, src, size = 'lg' }) => (
  src ? <img className="flown-room-avatar" data-size={size} src={src} alt="" />
    : <span className="flown-room-avatar" data-size={size} aria-hidden="true">{initials(name)}</span>
);

export const MeetingRoom: React.FC<Props> = ({
  meeting, isHost, canSeeNotes, selfUserId, connection, participantId, secret, tracks, micOn: initialMic, camOn: initialCam,
  background: initialBackground, microphoneId, cameraId, speakerId: initialSpeaker, onDone,
}) => {
  // A fresh Room per connection: a disconnected Room cannot be connected again.
  const [room, setRoom] = useState(() => new Room({ adaptiveStream: true, dynacast: true }));
  const [state, setState] = useState<ConnectionState>(ConnectionState.Connecting);
  const [quality, setQuality] = useState(ConnectionQuality.Unknown);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [remoteAudio, setRemoteAudio] = useState<Track[]>([]);
  const [micOn, setMicOn] = useState(initialMic);
  const [camOn, setCamOn] = useState(initialCam);
  const [background, setBackground] = useState(initialBackground);
  const [changingBackground, setChangingBackground] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [layout, setLayout] = useState<'auto' | 'speaker' | 'grid'>('auto');
  const [pinned, setPinned] = useState<string | null>(null);
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [visitedPanels, setVisitedPanels] = useState<ReadonlySet<NonNullable<Panel>>>(() => new Set());
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [unread, setUnread] = useState(0);
  const [floating, setFloating] = useState<Floating[]>([]);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [locked, setLocked] = useState(meeting.locked);
  const [waitingRoom, setWaitingRoom] = useState(meeting.waitingRoom);
  const [recording, setRecording] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string; action?: { label: string; run: () => void } }[]>([]);
  const [menu, setMenu] = useState<'react' | 'more' | 'leave' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [speakerId, setSpeakerId] = useState(initialSpeaker);
  const stageRef = useRef<HTMLElement>(null);
  const [stageSize, setStageSize] = useState({ width: 1200, height: 700 });
  const doneRef = useRef(false);
  const accessToken = useRef<string | undefined>(undefined);
  const knownWaiting = useRef<Set<string>>(new Set());
  const toastId = useRef(0);
  const floatId = useRef(0);
  const panelRef = useRef<Panel>(null);
  panelRef.current = panel;

  const toast = useCallback((text: string, action?: { label: string; run: () => void }) => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, text, action }]);
    window.setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), action ? 9000 : 4000);
  }, []);

  const finish = useCallback((reason: DoneReason) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(reason);
  }, [onDone]);

  const refresh = useCallback((target: Room) => {
    const local = tileOf(target.localParticipant, true);
    const remotes = Array.from(target.remoteParticipants.values(), (participant: RemoteParticipant) => tileOf(participant, false));
    setTiles([local, ...remotes]);
    setMicOn(!local.micMuted);
    setCamOn(target.localParticipant.isCameraEnabled);
    setQuality(target.localParticipant.connectionQuality);
    setRemoteAudio(Array.from(target.remoteParticipants.values()).flatMap((participant) => participant.getTrackPublications()
      .filter((publication) => publication.kind === Track.Kind.Audio && publication.track)
      .map((publication) => publication.track as Track)));
    setSharing(target.localParticipant.isScreenShareEnabled);
    const speaker = target.activeSpeakers.find((participant) => participant.identity !== target.localParticipant.identity);
    if (speaker) setLastSpeaker(speaker.identity);
  }, []);

  useEffect(() => {
    const liveRoom = new Room({ adaptiveStream: true, dynacast: true });
    setRoom(liveRoom);
    const update = () => refresh(liveRoom);
    void supabase.auth.getSession().then(({ data }) => { accessToken.current = data.session?.access_token; });
    const events = [
      RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
      RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
      RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ParticipantAttributesChanged, RoomEvent.ParticipantNameChanged, RoomEvent.ParticipantMetadataChanged,
    ] as const;
    events.forEach((event) => liveRoom.on(event, update));
    liveRoom.on(RoomEvent.ConnectionStateChanged, setState);
    liveRoom.on(RoomEvent.ConnectionQualityChanged, (value, participant) => {
      if (participant === liveRoom.localParticipant) setQuality(value);
    });
    liveRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!liveRoom.canPlaybackAudio));
    liveRoom.on(RoomEvent.RecordingStatusChanged, setRecording);
    liveRoom.on(RoomEvent.ParticipantConnected, (participant) => {
      if (participant.identity.startsWith('g-') || participant.identity.startsWith('u-')) toast(`${participant.name || 'Someone'} joined`);
    });
    liveRoom.on(RoomEvent.DataReceived, (payload, participant) => {
      const message = decodeRoomMessage(payload);
      if (!message || !participant) return;
      if (message.type === 'chat') {
        setChat((list) => list.some((line) => line.id === message.id) ? list : [...list.slice(-299), {
          id: message.id, identity: participant.identity, name: participant.name || 'Guest', text: message.text, at: message.at, self: false,
        }]);
        if (panelRef.current !== 'chat') setUnread((count) => count + 1);
      } else {
        const key = ++floatId.current;
        setFloating((list) => [...list.slice(-11), { key, identity: participant.identity, name: participant.name || 'Guest', emoji: message.emoji }]);
        window.setTimeout(() => setFloating((list) => list.filter((item) => item.key !== key)), 4200);
      }
    });
    liveRoom.on(RoomEvent.Disconnected, (reason) => {
      if (doneRef.current) return;
      if (reason === DisconnectReason.PARTICIPANT_REMOVED) finish('removed');
      else if (reason === DisconnectReason.ROOM_DELETED) finish('ended');
      else if (reason !== DisconnectReason.CLIENT_INITIATED) finish('lost');
    });

    let cancelled = false;
    void (async () => {
      try {
        await liveRoom.connect(connection.serverUrl, connection.token, { autoSubscribe: true });
        if (cancelled) return;
        if (tracks.audio) {
          if (!initialMic) await tracks.audio.mute();
          await liveRoom.localParticipant.publishTrack(tracks.audio, { source: Track.Source.Microphone });
        }
        if (tracks.video) {
          await liveRoom.localParticipant.publishTrack(tracks.video, { source: Track.Source.Camera, simulcast: true });
          if (!initialCam) await tracks.video.mute();
        }
        setRecording(liveRoom.isRecording);
        setAudioBlocked(!liveRoom.canPlaybackAudio);
        update();
      } catch {
        if (!cancelled) finish('lost');
      }
    })();

    const onHide = () => leaveOnUnload(participantId, secret, accessToken.current);
    window.addEventListener('pagehide', onHide);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onHide);
      liveRoom.removeAllListeners();
      void liveRoom.disconnect();
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const element = stageRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The host sees who is in the waiting room as soon as they arrive.
  useEffect(() => {
    if (!isHost) return undefined;
    const load = async () => {
      const { data } = await supabase.from('meeting_participants')
        .select('id, display_name, email, role, requested_at')
        .eq('meeting_id', meeting.id).eq('status', 'waiting').order('requested_at');
      const list = (data ?? []) as Waiting[];
      list.filter((item) => !knownWaiting.current.has(item.id)).forEach((item) => {
        toast(`${item.display_name} is waiting to join`, { label: 'Admit', run: () => void admit([item.id]) });
      });
      knownWaiting.current = new Set(list.map((item) => item.id));
      setWaiting(list);
    };
    void load();
    const channel = supabase.channel(`meeting-waiting-${meeting.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meeting_participants', filter: `meeting_id=eq.${meeting.id}` }, () => void load())
      .subscribe();
    const poll = window.setInterval(() => void load(), 15_000);
    return () => { window.clearInterval(poll); void supabase.removeChannel(channel); };
  }, [isHost, meeting.id, toast]);

  const admit = async (ids: string[]) => {
    try {
      await callMeetingRoom('admit', { meetingId: meeting.id, participantIds: ids });
      setWaiting((list) => list.filter((item) => !ids.includes(item.id)));
    } catch (error) { toast(error instanceof Error ? error.message : 'They could not be admitted.'); }
  };
  const deny = async (ids: string[]) => {
    try {
      await callMeetingRoom('deny', { meetingId: meeting.id, participantIds: ids });
      setWaiting((list) => list.filter((item) => !ids.includes(item.id)));
    } catch (error) { toast(error instanceof Error ? error.message : 'That did not work.'); }
  };

  const toggleMic = useCallback(async () => {
    if (room.state !== ConnectionState.Connected) return;
    const next = !room.localParticipant.isMicrophoneEnabled;
    setMicOn(next);
    const deviceId = room.getActiveDevice('audioinput') || microphoneId;
    try { await room.localParticipant.setMicrophoneEnabled(next, { deviceId, echoCancellation: true, noiseSuppression: true, autoGainControl: true }); }
    catch { setMicOn(!next); toast('Your microphone could not be turned on. Check the browser permission.'); }
  }, [microphoneId, room, toast]);

  const toggleCam = useCallback(async () => {
    if (room.state !== ConnectionState.Connected || changingBackground) return;
    const next = !room.localParticipant.isCameraEnabled;
    setCamOn(next);
    try {
      await room.localParticipant.setCameraEnabled(next, { deviceId: room.getActiveDevice('videoinput') || cameraId });
      const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
      if (next && background !== 'none' && track instanceof LocalVideoTrack && !track.getProcessor()) {
        if (!(await setMeetingBackground(track, background))) {
          setBackground('none');
          toast('Could not apply the camera effect.');
        }
      }
    } catch { setCamOn(!next); toast('Your camera could not be turned on. Check the browser permission.'); }
  }, [background, cameraId, changingBackground, room, toast]);

  const toggleShare = async () => {
    try {
      await room.localParticipant.setScreenShareEnabled(!sharing, { audio: true, selfBrowserSurface: 'exclude', surfaceSwitching: 'include', contentHint: 'detail' });
      refresh(room);
    } catch (error) {
      if (!(error instanceof Error && error.name === 'NotAllowedError')) toast('Screen sharing did not start.');
    }
  };

  const changeBackground = async (next: MeetingBackground) => {
    const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if (changingBackground) return;
    if (!(track instanceof LocalVideoTrack)) { setBackground(next); return; }
    setChangingBackground(true);
    if (await setMeetingBackground(track, next)) setBackground(next);
    else toast('Could not apply that background. Camera effects may not be supported in this browser.');
    setChangingBackground(false);
  };

  const toggleHand = async () => {
    const raised = Number(room.localParticipant.attributes?.hand || 0) > 0;
    try {
      await room.localParticipant.setAttributes({ hand: raised ? '' : String(Date.now()) });
      refresh(room);
    } catch { toast('Your hand could not be raised.'); }
  };

  const react = async (emoji: string) => {
    setMenu(null);
    const key = ++floatId.current;
    setFloating((list) => [...list.slice(-11), { key, identity: room.localParticipant.identity, name: 'You', emoji }]);
    window.setTimeout(() => setFloating((list) => list.filter((item) => item.key !== key)), 4200);
    await room.localParticipant.publishData(encodeRoomMessage({ type: 'reaction', emoji }), { reliable: false }).catch(() => undefined);
  };

  const sendChat = async (text: string) => {
    const line: ChatLine = { id: crypto.randomUUID(), identity: room.localParticipant.identity, name: 'You', text: text.slice(0, 2000), at: Date.now(), self: true };
    setChat((list) => [...list, line]);
    try {
      await room.localParticipant.publishData(encodeRoomMessage({ type: 'chat', id: line.id, text: line.text, at: line.at }), { reliable: true, topic: 'chat' });
    } catch { toast('Your message was not sent.'); }
  };

  const leave = async () => {
    setMenu(null);
    doneRef.current = true;
    await room.disconnect();
    await callMeetingRoom('leave', { participantId, secret }).catch(() => undefined);
    onDone('left');
  };

  const endForAll = async () => {
    setMenu(null);
    if (!window.confirm('End the meeting for everyone?')) return;
    doneRef.current = true;
    await callMeetingRoom('end', { meetingId: meeting.id }).catch(() => undefined);
    await room.disconnect();
    onDone('ended');
  };

  const toggleLock = async () => {
    const next = !locked;
    setLocked(next);
    try { await callMeetingRoom('lock', { meetingId: meeting.id, locked: next }); toast(next ? 'Meeting locked. Nobody new can join.' : 'Meeting unlocked.'); }
    catch { setLocked(!next); toast('The meeting could not be locked.'); }
  };

  const toggleWaitingRoom = async () => {
    const next = !waitingRoom;
    setWaitingRoom(next);
    try { await callMeetingRoom('settings', { meetingId: meeting.id, waitingRoom: next }); }
    catch { setWaitingRoom(!next); toast('The waiting room could not be changed.'); }
  };

  const toggleRecording = async () => {
    setMenu(null);
    try {
      if (recording) {
        await callMeetingRoom('record-stop', { meetingId: meeting.id });
        toast('Recording stopped. It will appear under Past meetings when it is ready.');
      } else {
        await callMeetingRoom('record-start', { meetingId: meeting.id });
        toast('Recording started. Everyone can see that this meeting is being recorded.');
      }
    } catch (error) { toast(error instanceof Error ? error.message : 'Recording could not be changed.'); }
  };

  const muteParticipant = async (tile: Tile) => {
    if (!tile.micSid) return;
    try { await callMeetingRoom('mute', { meetingId: meeting.id, identity: tile.identity, trackSid: tile.micSid }); toast(`${tile.name} was muted.`); }
    catch (error) { toast(error instanceof Error ? error.message : 'They could not be muted.'); }
  };

  const removeParticipant = async (tile: Tile) => {
    if (!window.confirm(`Remove ${tile.name} from the meeting? They will not be able to rejoin.`)) return;
    try { await callMeetingRoom('remove', { meetingId: meeting.id, participantId: tile.participantId }); toast(`${tile.name} was removed.`); }
    catch (error) { toast(error instanceof Error ? error.message : 'They could not be removed.'); }
  };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(meetingJoinUrl(meeting.joinCode)); toast('Invite link copied.'); }
    catch { toast(meetingJoinUrl(meeting.joinCode)); }
  };

  const openPanel = (next: Panel) => {
    if (next) setVisitedPanels((current) => current.has(next) ? current : new Set([...current, next]));
    setPanel((current) => current === next ? null : next);
    if (next === 'chat') setUnread(0);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'd') { event.preventDefault(); void toggleMic(); }
      if (key === 'e') { event.preventDefault(); void toggleCam(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMic, toggleCam]);

  useEffect(() => {
    if (!menu) return undefined;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !(event.target as HTMLElement).closest('[data-room-menu]')) setMenu(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close); };
  }, [menu]);

  const local = tiles.find((tile) => tile.isLocal);
  const handRaised = Boolean(local?.hand);
  const screenTile = tiles.find((tile) => tile.screen && tile.identity === pinned) ?? tiles.find((tile) => tile.screen && !tile.isLocal) ?? tiles.find((tile) => tile.screen);
  const focus = screenTile
    ? { tile: screenTile, screen: true }
    : (() => {
      const chosen = tiles.find((tile) => tile.identity === pinned)
        ?? tiles.find((tile) => tile.identity === lastSpeaker)
        ?? tiles.find((tile) => !tile.isLocal)
        ?? local;
      return chosen ? { tile: chosen, screen: false } : null;
    })();
  const strip = focus ? tiles.filter((tile) => focus.screen || tile.identity !== focus.tile.identity) : [];
  const gridTiles = useMemo(() => [
    ...tiles.filter((tile) => tile.screen).map((tile) => ({ tile, screen: true })),
    ...tiles.map((tile) => ({ tile, screen: false })),
  ], [tiles]);
  const columns = gridColumns(gridTiles.length, stageSize.width, stageSize.height);
  const raised = tiles.filter((tile) => tile.hand).sort((a, b) => a.hand - b.hand);
  const peopleCount = tiles.length;
  const visibleLayout = layout === 'auto' ? (screenTile || pinned ? 'speaker' : 'grid') : layout;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const connecting = state === ConnectionState.Connecting || state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting;
  const connected = state === ConnectionState.Connected;

  const tileView = (tile: Tile, screen: boolean, size: 'focus' | 'strip' | 'grid', gridStart?: number) => (
    <div
      key={`${tile.identity}-${screen ? 'screen' : 'cam'}-${size}`}
      className="flown-tile"
      data-size={size}
      data-speaking={!screen && tile.speaking && !tile.micMuted ? '' : undefined}
      data-screen={screen || undefined}
      style={gridStart ? { gridColumn: `${gridStart} / span 2` } : undefined}
    >
      {screen && tile.screen ? <VideoView track={tile.screen} contain />
        : tile.camera ? <VideoView track={tile.camera} mirror={tile.isLocal} />
          : <div className="flown-tile-empty"><Avatar name={tile.name} src={tile.avatar} size={size === 'strip' ? 'sm' : 'lg'} />{size !== 'strip' && <span>Camera off</span>}</div>}
      <div className="flown-tile-label">
        {!screen && tile.micMuted && <MicOff aria-label="Muted" />}
        <span>{screen ? `${tile.isLocal ? 'You are' : `${tile.name} is`} presenting` : tile.isLocal ? `${tile.name} (you)` : tile.name}</span>
        {tile.role === 'host' && !screen && <small>Host</small>}
      </div>
      {!screen && tile.hand > 0 && <span className="flown-tile-hand" aria-label="Hand raised"><Hand aria-hidden="true" /></span>}
      {!screen && floating.filter((item) => item.identity === tile.identity).slice(-1).map((item) => (
        <span key={item.key} className="flown-tile-reaction" aria-hidden="true">{item.emoji}</span>
      ))}
      <div className="flown-tile-actions">
        <button type="button" onClick={() => {
          setPinned(pinned === tile.identity ? null : tile.identity);
          if (pinned !== tile.identity) setLayout('speaker');
        }} aria-label={pinned === tile.identity ? `Unpin ${tile.name}` : `Pin ${tile.name}`} title={pinned === tile.identity ? 'Unpin' : 'Pin'}>
          {pinned === tile.identity ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        </button>
        {isHost && !tile.isLocal && !screen && (
          <>
            {!tile.micMuted && <button type="button" onClick={() => void muteParticipant(tile)} aria-label={`Mute ${tile.name}`} title="Mute"><MicOff aria-hidden="true" /></button>}
            <button type="button" onClick={() => void removeParticipant(tile)} aria-label={`Remove ${tile.name}`} title="Remove"><UserMinus aria-hidden="true" /></button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="flown-room" data-panel={panel || undefined}>
      <header className="flown-room-bar">
        <img className="flown-room-mark" src="/flown-wordmark.png" alt="Flown" width="615" height="145" />
        <div className="flown-room-title">
          <h1>{meeting.topic}</h1>
          <p>
            <span className="flown-room-clock">{formatElapsed(now - startedAt)}</span>
            {recording && <span className="flown-room-rec"><Circle aria-hidden="true" /> Recording</span>}
            {locked && <span className="flown-room-flag"><Lock aria-hidden="true" /> Locked</span>}
            {!connected && <span className="flown-room-flag">{connecting ? (state === ConnectionState.Connecting ? 'Connecting…' : 'Reconnecting…') : 'Disconnected'}</span>}
          </p>
        </div>
        <div className="flown-room-bar-actions">
          <span className="flown-room-quality" data-quality={quality} data-connected={connected || undefined} title={connected ? `Connected · ${QUALITY_LABELS[quality]} connection` : connecting ? 'Meeting connection in progress' : 'Meeting disconnected'}>
            <Signal aria-hidden="true" /> <span>{connected ? 'Connected' : connecting ? 'Connecting' : 'Disconnected'}</span>
          </span>
          {peopleCount > 0 && <span className="flown-room-count" aria-label={`${peopleCount} participants`} title={`${peopleCount} participants`}><Users aria-hidden="true" /> {peopleCount}</span>}
          <button type="button" className="flown-room-ghost" aria-label="Copy invite link" onClick={() => void copyLink()}><Copy aria-hidden="true" /> <span>Copy invite link</span></button>
          <button
            type="button"
            className="flown-room-icon"
            onClick={() => setLayout(visibleLayout === 'speaker' ? (screenTile || pinned ? 'grid' : 'auto') : 'speaker')}
            aria-label={visibleLayout === 'speaker' ? 'Switch to grid view' : 'Switch to speaker view'}
            title={visibleLayout === 'speaker' ? 'Grid view' : 'Speaker view'}
          >
            {visibleLayout === 'speaker' ? <Grid2x2 aria-hidden="true" /> : <LayoutPanelLeft aria-hidden="true" />}
          </button>
        </div>
      </header>

      <div className="flown-room-body">
        <section className="flown-room-stage" ref={stageRef} data-layout={visibleLayout} aria-label="Meeting video">
          {audioBlocked && (
            <button type="button" className="flown-room-audio" onClick={() => void room.startAudio().then(() => setAudioBlocked(false))}>
              Click to turn on meeting sound
            </button>
          )}
          {tiles.length === 0 ? (
            <div className="flown-room-connecting" role="status"><LoaderCircle className="flown-spin" aria-hidden="true" /> Connecting to the meeting…</div>
          ) : visibleLayout === 'grid' || !focus ? (
            <div className="flown-room-grid" data-count={gridTiles.length} style={{ '--cols': columns * 2 } as React.CSSProperties}>
              {gridTiles.map(({ tile, screen }, index) => {
                const remainder = gridTiles.length % columns;
                const gridStart = remainder && index === gridTiles.length - remainder ? columns - remainder + 1 : undefined;
                return tileView(tile, screen, 'grid', gridStart);
              })}
            </div>
          ) : (
            <div className="flown-room-speaker" data-alone={strip.length === 0 || undefined}>
              <div className="flown-room-focus">{tileView(focus.tile, focus.screen, 'focus')}</div>
              {strip.length > 0 && <div className="flown-room-strip">{strip.map((tile) => tileView(tile, false, 'strip'))}</div>}
            </div>
          )}
          {peopleCount === 1 && !connecting && raised.length === 0 && (
            <div className="flown-room-alone">
              <p>{isHost ? 'You’re the first one here. Share the invite link to bring others in.' : 'You’re the first one here. Others will appear as they join.'}</p>
            </div>
          )}
          {raised.length > 0 && (
            <div className="flown-room-hands" role="status">
              <Hand aria-hidden="true" /> {raised.map((tile) => tile.isLocal ? 'You' : tile.name.split(' ')[0]).join(', ')} {raised.length === 1 ? 'raised a hand' : 'raised hands'}
            </div>
          )}
        </section>

        {(panel || visitedPanels.size > 0) && (
          <aside className="flown-room-panel" aria-label="Meeting tools" hidden={!panel}>
            <div className="flown-room-panel-head">
              <h2>{panel === 'people' ? 'People' : panel === 'chat' ? 'Chat' : 'Notes'}</h2>
              <button type="button" className="flown-room-icon" onClick={() => setPanel(null)} aria-label="Close panel"><X aria-hidden="true" /></button>
            </div>
            <nav className="flown-room-panel-nav" aria-label="Meeting tools views">
              <button type="button" aria-pressed={panel === 'people'} onClick={() => { if (panel !== 'people') openPanel('people'); }}>Participants</button>
              {meeting.chatEnabled && <button type="button" aria-pressed={panel === 'chat'} onClick={() => { if (panel !== 'chat') openPanel('chat'); }}>Chat{unread > 0 ? ` (${unread})` : ''}</button>}
              {canSeeNotes && <button type="button" aria-pressed={panel === 'notes'} onClick={() => { if (panel !== 'notes') openPanel('notes'); }}>Notes</button>}
            </nav>
            {panel === 'people' && (
              <PeoplePanel
                tiles={tiles}
                waiting={waiting}
                isHost={isHost}
                locked={locked}
                waitingRoom={waitingRoom}
                onAdmit={(ids) => void admit(ids)}
                onDeny={(ids) => void deny(ids)}
                onMute={(tile) => void muteParticipant(tile)}
                onRemove={(tile) => void removeParticipant(tile)}
                onLock={() => void toggleLock()}
                onWaitingRoom={() => void toggleWaitingRoom()}
                onCopy={() => void copyLink()}
              />
            )}
            {visitedPanels.has('chat') && <div className="flown-room-panel-view" hidden={panel !== 'chat'}><ChatPanel lines={chat} onSend={(text) => void sendChat(text)} /></div>}
            {visitedPanels.has('notes') && <div className="flown-room-panel-view" hidden={panel !== 'notes'}><NotesPanel meetingId={meeting.id} userId={selfUserId} /></div>}
          </aside>
        )}
      </div>

      <footer className="flown-room-controls">
        <div className="flown-room-controls-side">
          <span className="flown-room-code">{meeting.joinCode}</span>
        </div>
        <div className="flown-room-controls-main">
          <button type="button" className="flown-control" data-off={!micOn || undefined} onClick={() => void toggleMic()} aria-pressed={!micOn} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'} title={`${micOn ? 'Mute' : 'Unmute'} (Ctrl+D)`} disabled={!connected}>
            {micOn ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}<span>{micOn ? 'Mic on' : 'Mic off'}</span>
          </button>
          <button type="button" className="flown-control" data-off={!camOn || undefined} onClick={() => void toggleCam()} aria-pressed={!camOn} aria-label={camOn ? 'Stop video' : 'Start video'} title={`${camOn ? 'Stop' : 'Start'} video (Ctrl+E)`} disabled={!connected || changingBackground}>
            {camOn ? <Video aria-hidden="true" /> : <VideoOff aria-hidden="true" />}<span>{camOn ? 'Video on' : 'Video off'}</span>
          </button>
          <span className="flown-control-gap" aria-hidden="true" />
          {canShare && (
            <button type="button" className="flown-control is-phone-secondary" data-on={sharing || undefined} onClick={() => void toggleShare()} aria-pressed={sharing} title={sharing ? 'Stop sharing' : 'Share screen'}>
              {sharing ? <MonitorOff aria-hidden="true" /> : <Monitor aria-hidden="true" />}<span>{sharing ? 'Stop share' : 'Share'}</span>
            </button>
          )}
          <div className="flown-control-wrap is-wide-only" data-room-menu>
            <button type="button" className="flown-control" onClick={() => setMenu(menu === 'react' ? null : 'react')} aria-expanded={menu === 'react'} aria-haspopup="true" title="Reactions">
              <Smile aria-hidden="true" /><span>React</span>
            </button>
            {menu === 'react' && (
              <div className="flown-room-menu flown-room-reactions" role="menu">
                {REACTIONS.map((emoji) => <button key={emoji} type="button" role="menuitem" onClick={() => void react(emoji)} aria-label={`React ${emoji}`}>{emoji}</button>)}
              </div>
            )}
          </div>
          <button type="button" className="flown-control is-wide-only" data-on={handRaised || undefined} onClick={() => void toggleHand()} aria-pressed={handRaised} title={handRaised ? 'Lower hand' : 'Raise hand'}>
            <Hand aria-hidden="true" /><span>{handRaised ? 'Lower' : 'Raise'}</span>
          </button>
          <span className="flown-control-gap is-wide-only" aria-hidden="true" />
          {meeting.chatEnabled && (
            <button type="button" className="flown-control is-phone-secondary" data-on={panel === 'chat' || undefined} onClick={() => openPanel('chat')} aria-pressed={panel === 'chat'} title="Chat">
              <MessageSquare aria-hidden="true" /><span>Chat</span>{unread > 0 && <b className="flown-control-badge">{unread > 9 ? '9+' : unread}</b>}
            </button>
          )}
          <button type="button" className="flown-control is-phone-secondary" data-on={panel === 'people' || undefined} onClick={() => openPanel('people')} aria-pressed={panel === 'people'} aria-label="Participants" title="Participants">
            <Users aria-hidden="true" /><span>People</span>{isHost && waiting.length > 0 && <b className="flown-control-badge">{waiting.length}</b>}
          </button>
          {canSeeNotes && (
            <button type="button" className="flown-control is-phone-secondary" data-on={panel === 'notes' || undefined} onClick={() => openPanel('notes')} aria-pressed={panel === 'notes'} title="Notes">
              <NotebookPen aria-hidden="true" /><span>Notes</span>
            </button>
          )}
          <div className="flown-control-wrap" data-room-menu>
            <button type="button" className="flown-control" onClick={() => setMenu(menu === 'more' ? null : 'more')} aria-expanded={menu === 'more'} aria-haspopup="true" title="More">
              <Ellipsis aria-hidden="true" /><span>More</span>
            </button>
            {menu === 'more' && (
              <div className="flown-room-menu" role="menu">
                <div className="flown-room-reactions is-phone-only" role="group" aria-label="Reactions">
                  {REACTIONS.map((emoji) => <button key={emoji} type="button" role="menuitem" onClick={() => void react(emoji)} aria-label={`React ${emoji}`}>{emoji}</button>)}
                </div>
                <button type="button" role="menuitemcheckbox" aria-checked={handRaised} className="is-phone-only" onClick={() => { setMenu(null); void toggleHand(); }}>
                  <Hand aria-hidden="true" /> {handRaised ? 'Lower hand' : 'Raise hand'}
                </button>
                {canShare && <button type="button" role="menuitemcheckbox" aria-checked={sharing} className="is-phone-only" onClick={() => { setMenu(null); void toggleShare(); }}>
                  {sharing ? <MonitorOff aria-hidden="true" /> : <Monitor aria-hidden="true" />} {sharing ? 'Stop sharing' : 'Share screen'}
                </button>}
                {meeting.chatEnabled && <button type="button" role="menuitem" className="is-phone-only" onClick={() => { setMenu(null); openPanel('chat'); }}>
                  <MessageSquare aria-hidden="true" /> Chat
                </button>}
                <button type="button" role="menuitem" className="is-phone-only" onClick={() => { setMenu(null); openPanel('people'); }}>
                  <Users aria-hidden="true" /> People
                </button>
                {canSeeNotes && <button type="button" role="menuitem" className="is-phone-only" onClick={() => { setMenu(null); openPanel('notes'); }}>
                  <NotebookPen aria-hidden="true" /> Notes
                </button>}
                <button type="button" role="menuitemcheckbox" aria-checked={background === 'blur'} disabled={changingBackground} onClick={() => { setMenu(null); void changeBackground(background === 'blur' ? 'none' : 'blur'); }}>
                  <Sparkles aria-hidden="true" /> Blur my background {background === 'blur' && <Check className="flown-menu-check" aria-hidden="true" />}
                </button>
                {isHost && (
                  <button type="button" role="menuitem" onClick={() => void toggleRecording()}>
                    <Circle aria-hidden="true" /> {recording ? 'Stop recording' : 'Record meeting'}
                  </button>
                )}
                {isHost && (
                  <button type="button" role="menuitemcheckbox" aria-checked={locked} onClick={() => { setMenu(null); void toggleLock(); }}>
                    {locked ? <LockOpen aria-hidden="true" /> : <Lock aria-hidden="true" />} {locked ? 'Unlock meeting' : 'Lock meeting'}
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSettingsOpen(true); }}>
                  <Settings aria-hidden="true" /> Audio and video settings
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="flown-room-controls-side is-end" data-room-menu>
          <button type="button" className="flown-leave" aria-label={isHost ? 'End meeting options' : 'Leave meeting'} onClick={() => (isHost ? setMenu(menu === 'leave' ? null : 'leave') : void leave())} aria-expanded={isHost ? menu === 'leave' : undefined}>
            <PhoneOff aria-hidden="true" /> <span>{isHost ? 'End' : 'Leave'}</span>
          </button>
          {menu === 'leave' && (
            <div className="flown-room-menu is-end" role="menu">
              <button type="button" role="menuitem" className="is-danger" onClick={() => void endForAll()}>End meeting for everyone</button>
              <button type="button" role="menuitem" onClick={() => void leave()}>Leave, keep it going</button>
            </div>
          )}
        </div>
      </footer>

      {remoteAudio.map((track) => <AudioOut key={track.sid || track.mediaStreamTrack.id} track={track} speakerId={speakerId} />)}

      <div className="flown-room-toasts" role="status" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className="flown-room-toast">
            <span>{item.text}</span>
            {item.action && <button type="button" onClick={() => { item.action?.run(); setToasts((list) => list.filter((entry) => entry.id !== item.id)); }}>{item.action.label}</button>}
          </div>
        ))}
      </div>

      {settingsOpen && (
        <DeviceSettings
          room={room}
          speakerId={speakerId}
          onSpeaker={setSpeakerId}
          background={background}
          changingBackground={changingBackground}
          onBackground={(next) => void changeBackground(next)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};

const PeoplePanel: React.FC<{
  tiles: Tile[]; waiting: Waiting[]; isHost: boolean; locked: boolean; waitingRoom: boolean;
  onAdmit: (ids: string[]) => void; onDeny: (ids: string[]) => void; onMute: (tile: Tile) => void; onRemove: (tile: Tile) => void;
  onLock: () => void; onWaitingRoom: () => void; onCopy: () => void;
}> = ({ tiles, waiting, isHost, locked, waitingRoom, onAdmit, onDeny, onMute, onRemove, onLock, onWaitingRoom, onCopy }) => (
  <div className="flown-room-panel-body">
    <button type="button" className="flown-room-ghost is-wide" onClick={onCopy}><Copy aria-hidden="true" /> Copy invite link</button>
    {isHost && waiting.length > 0 && (
      <section className="flown-people-group" aria-label="Waiting to join">
        <div className="flown-people-head">
          <h3>Waiting to join ({waiting.length})</h3>
          {waiting.length > 1 && <button type="button" className="flown-room-link" onClick={() => onAdmit(waiting.map((item) => item.id))}>Admit all</button>}
        </div>
        <ul>
          {waiting.map((item) => (
            <li key={item.id} className="flown-person">
              <Avatar name={item.display_name} size="sm" />
              <span className="flown-person-name">{item.display_name}<small>{item.role === 'guest' ? item.email || 'Guest' : 'Flown teammate'}</small></span>
              <button type="button" className="flown-room-small" onClick={() => onDeny([item.id])}>Deny</button>
              <button type="button" className="flown-room-small is-primary" onClick={() => onAdmit([item.id])}>Admit</button>
            </li>
          ))}
        </ul>
      </section>
    )}
    <section className="flown-people-group" aria-label="In the meeting">
      <div className="flown-people-head"><h3>In the meeting ({tiles.length})</h3></div>
      <ul>
        {tiles.map((tile) => (
          <li key={tile.identity} className="flown-person">
            <Avatar name={tile.name} src={tile.avatar} size="sm" />
            <span className="flown-person-name">
              {tile.name}{tile.isLocal && ' (you)'}
              <small>{tile.role === 'host' ? 'Host' : tile.role === 'guest' ? 'Guest' : 'Flown teammate'}</small>
            </span>
            {tile.hand > 0 && <Hand className="flown-person-icon is-hand" aria-label="Hand raised" />}
            {tile.micMuted ? <MicOff className="flown-person-icon" aria-label="Muted" /> : <Mic className="flown-person-icon" aria-label="Unmuted" />}
            {isHost && !tile.isLocal && (
              <span className="flown-person-actions">
                {!tile.micMuted && <button type="button" onClick={() => onMute(tile)} aria-label={`Mute ${tile.name}`} title="Mute"><MicOff aria-hidden="true" /></button>}
                <button type="button" onClick={() => onRemove(tile)} aria-label={`Remove ${tile.name}`} title="Remove"><UserMinus aria-hidden="true" /></button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
    {isHost && (
      <section className="flown-people-group flown-people-settings" aria-label="Meeting controls">
        <div className="flown-people-head"><h3>Host controls</h3></div>
        <label className="flown-room-toggle">
          <span>Waiting room<small>{waitingRoom ? 'You admit people who are not invited.' : 'Anyone with the link joins straight away.'}</small></span>
          <button type="button" role="switch" aria-checked={waitingRoom} onClick={onWaitingRoom} className="flown-switch"><span /></button>
        </label>
        <label className="flown-room-toggle">
          <span>Lock meeting<small>{locked ? 'Nobody new can join.' : 'New people can still join.'}</small></span>
          <button type="button" role="switch" aria-checked={locked} onClick={onLock} className="flown-switch"><span /></button>
        </label>
      </section>
    )}
  </div>
);

const ChatPanel: React.FC<{ lines: ChatLine[]; onSend: (text: string) => void }> = ({ lines, onSend }) => {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [lines.length]);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  };
  return (
    <div className="flown-room-panel-body is-chat">
      {lines.length === 0 ? (
        <p className="flown-room-empty">Messages are seen by everyone in the meeting and are not saved after it ends.</p>
      ) : (
        <ol className="flown-chat-lines" ref={listRef}>
          {lines.map((line, index) => {
            const grouped = index > 0 && lines[index - 1].identity === line.identity && line.at - lines[index - 1].at < 120_000;
            return (
              <li key={line.id} data-self={line.self || undefined} data-grouped={grouped || undefined}>
                {!grouped && <p className="flown-chat-meta"><strong>{line.name}</strong> <time>{new Date(line.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></p>}
                <p className="flown-chat-text">{line.text}</p>
              </li>
            );
          })}
        </ol>
      )}
      <form className="flown-chat-form" onSubmit={submit}>
        <textarea
          aria-label="Message everyone"
          placeholder="Message everyone"
          value={draft}
          rows={1}
          maxLength={2000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(event); } }}
        />
        <button type="submit" disabled={!draft.trim()} aria-label="Send message">Send</button>
      </form>
    </div>
  );
};

const NotesPanel: React.FC<{ meetingId: string; userId: string | null }> = ({ meetingId, userId }) => {
  const [body, setBody] = useState<string | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void supabase.from('meeting_notes').select('body').eq('meeting_id', meetingId).maybeSingle().then(({ data }) => {
      if (active) setBody((data as { body?: string } | null)?.body ?? '');
    });
    return () => { active = false; window.clearTimeout(timer.current); };
  }, [meetingId]);

  const change = (value: string) => {
    setBody(value);
    setSaved('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const { error } = await supabase.from('meeting_notes').upsert({ meeting_id: meetingId, body: value, updated_by: userId, updated_at: new Date().toISOString() });
      setSaved(error ? 'error' : 'saved');
    }, 700);
  };

  return (
    <div className="flown-room-panel-body is-notes">
      {body === null ? <div className="flown-room-skeleton" aria-label="Loading notes" /> : (
        <textarea
          className="flown-notes-input"
          aria-label="Meeting notes"
          placeholder="Decisions, action items, anything worth keeping. Teammates in this meeting see the same notes; guests do not."
          value={body}
          maxLength={50000}
          onChange={(event) => change(event.target.value)}
        />
      )}
      <p className="flown-room-saved" role="status">
        {saved === 'saving' ? 'Saving…' : saved === 'saved' ? 'Saved to the meeting' : saved === 'error' ? 'Not saved. Check your connection.' : 'Notes are kept with the meeting.'}
      </p>
    </div>
  );
};

const DeviceSettings: React.FC<{
  room: Room;
  speakerId?: string;
  onSpeaker: (id: string) => void;
  background: MeetingBackground;
  changingBackground: boolean;
  onBackground: (effect: MeetingBackground) => void;
  onClose: () => void;
}> = ({ room, speakerId, onSpeaker, background, changingBackground, onBackground, onClose }) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceError, setDeviceError] = useState('');
  const [active, setActive] = useState({ audioinput: room.getActiveDevice('audioinput') ?? '', videoinput: room.getActiveDevice('videoinput') ?? '' });
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    void navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => setDeviceError('Could not list your audio and video devices.'));
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
  }, []);
  const choose = async (kind: 'audioinput' | 'videoinput', id: string) => {
    setDeviceError('');
    try {
      if (!(await room.switchActiveDevice(kind, id || 'default'))) throw new Error('Device unavailable');
      setActive((current) => ({ ...current, [kind]: id }));
    } catch {
      setDeviceError('Could not switch devices. Check the connection and permissions.');
    }
  };
  const list = (kind: MediaDeviceKind) => devices.filter((device) => device.kind === kind && device.deviceId);
  return (
    <dialog ref={dialogRef} className="flown-room-dialog" onClose={onClose} onCancel={onClose} aria-labelledby="room-settings-title">
      <div className="flown-room-panel-head">
        <h2 id="room-settings-title">Audio and video</h2>
        <button type="button" className="flown-room-icon" onClick={() => { dialogRef.current?.close(); onClose(); }} aria-label="Close"><X aria-hidden="true" /></button>
      </div>
      <div className="flown-room-dialog-body">
        <label>Microphone
          <select value={active.audioinput} onChange={(event) => void choose('audioinput', event.target.value)}>
            <option value="">System default</option>
            {list('audioinput').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
          </select>
        </label>
        <label>Camera
          <select value={active.videoinput} onChange={(event) => void choose('videoinput', event.target.value)}>
            <option value="">System default</option>
            {list('videoinput').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
          </select>
        </label>
        {supportsSpeakerSelection() && list('audiooutput').length > 0 && (
          <label>Speaker
            <select value={speakerId ?? ''} onChange={(event) => onSpeaker(event.target.value)}>
              <option value="">System default</option>
              {list('audiooutput').filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>)}
            </select>
          </label>
        )}
        <label>Camera background
          <select value={background} disabled={changingBackground} onChange={(event) => onBackground(event.target.value as MeetingBackground)}>
            <option value="none">None</option><option value="blur">Blur</option><option value="mountains">Flown mountains</option>
          </select>
        </label>
        {deviceError && <p className="flown-prejoin-error" role="status">{deviceError}</p>}
      </div>
    </dialog>
  );
};
