import { serveWithCors } from '../_shared/cors.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  AccessToken,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  S3Upload,
} from 'npm:livekit-server-sdk@2';

type Json = Record<string, unknown>;
type Meeting = {
  id: string; topic: string; starts_at: string; ends_at: string; duration_minutes: number; time_zone: string;
  host_id: string; invitee_ids: string[]; passcode: string | null; chat_enabled: boolean; host_video: boolean;
  participant_video: boolean; join_code: string; waiting_room: boolean; locked: boolean; instant: boolean;
  live_started_at: string | null; live_ended_at: string | null;
};
type Participant = {
  id: string; meeting_id: string; user_id: string | null; display_name: string; email: string | null;
  role: 'host' | 'member' | 'guest'; status: 'waiting' | 'admitted' | 'denied' | 'removed' | 'left'; identity: string;
};
type Viewer = { id: string; name: string; email: string; avatar: string } | null;

const MAX_PEOPLE = 25;
const MAX_WAITING = 40;
const reply = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const clip = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const codePattern = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const roomName = (meeting: Meeting) => `meeting-${meeting.id}`;

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};
const randomSecret = () => {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

const liveKit = () => {
  const url = Deno.env.get('LIVEKIT_URL');
  const key = Deno.env.get('LIVEKIT_API_KEY');
  const secret = Deno.env.get('LIVEKIT_API_SECRET');
  if (!url || !key || !secret) return null;
  return { url, key, secret, http: url.replace(/^ws/, 'http') };
};

const publicMeeting = (meeting: Meeting, hostName: string, hostAvatar: string) => ({
  id: meeting.id,
  topic: meeting.topic,
  joinCode: meeting.join_code,
  hostName,
  hostAvatar,
  startsAt: meeting.starts_at,
  endsAt: meeting.ends_at,
  durationMinutes: meeting.duration_minutes,
  timeZone: meeting.time_zone,
  needsPasscode: Boolean(meeting.passcode),
  waitingRoom: meeting.waiting_room,
  locked: meeting.locked,
  live: Boolean(meeting.live_started_at && !meeting.live_ended_at),
  ended: Boolean(meeting.instant && meeting.live_ended_at),
  chatEnabled: meeting.chat_enabled,
  hostVideo: meeting.host_video,
  participantVideo: meeting.participant_video,
});

serveWithCors(async (request: Request) => {
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) return reply({ error: 'Meetings are not configured.' }, 503);
  const db = createClient(supabaseUrl, serviceKey);
  const payload = await request.json().catch(() => ({})) as Json;
  const action = clip(payload.action, 40);

  // Signed-in staff are recognised; everyone else is a guest.
  let viewer: Viewer = null;
  const authorization = request.headers.get('Authorization') || '';
  const bearer = authorization.replace(/^Bearer\s+/i, '');
  if (bearer && bearer !== anonKey) {
    const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: { user } } = await caller.auth.getUser().catch(() => ({ data: { user: null } }));
    if (user) {
      const { data: profile } = await db.from('profiles').select('name, email, avatar_url, account_status').eq('id', user.id).maybeSingle();
      if (profile && profile.account_status !== 'suspended') {
        viewer = {
          id: user.id,
          name: String(profile.name || user.user_metadata?.name || user.email?.split('@')[0] || 'Staff member').slice(0, 80),
          email: String(profile.email || user.email || ''),
          avatar: String(profile.avatar_url || ''),
        };
      }
    }
  }

  const loadMeeting = async (filter: { code?: string; id?: string }) => {
    if (!filter.code && !filter.id) return null;
    const query = db.from('meetings').select('*');
    const { data } = await (filter.code ? query.eq('join_code', filter.code) : query.eq('id', filter.id!)).maybeSingle();
    return data as Meeting | null;
  };

  const tokenFor = async (meeting: Meeting, participant: Participant, avatar = '') => {
    const config = liveKit();
    if (!config) throw new Error('LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.');
    const token = new AccessToken(config.key, config.secret, {
      identity: participant.identity,
      name: participant.display_name,
      metadata: JSON.stringify({ role: participant.role, participantId: participant.id, avatar }),
      ttl: '15m',
    });
    token.addGrant({
      roomJoin: true,
      room: roomName(meeting),
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: true,
    });
    return { serverUrl: config.url, token: await token.toJwt() };
  };

  const markLive = async (meeting: Meeting) => {
    if (meeting.live_started_at && !meeting.live_ended_at) return;
    await db.from('meetings').update({ live_started_at: new Date().toISOString(), live_ended_at: null }).eq('id', meeting.id);
    const config = liveKit();
    if (config) {
      await new RoomServiceClient(config.http, config.key, config.secret)
        .createRoom({ name: roomName(meeting), maxParticipants: MAX_PEOPLE, emptyTimeout: 600 })
        .catch(() => undefined);
    }
  };

  const admittedCount = async (meeting: Meeting) => {
    const { count } = await db.from('meeting_participants').select('id', { count: 'exact', head: true })
      .eq('meeting_id', meeting.id).eq('status', 'admitted').is('left_at', null);
    return count ?? 0;
  };

  const hostProfile = async (meeting: Meeting) => {
    const { data } = await db.from('profiles').select('name, avatar_url').eq('id', meeting.host_id).maybeSingle();
    return { name: String(data?.name || 'A Flown teammate'), avatar: String(data?.avatar_url || '') };
  };

  // A participant may act on their own request: staff by their session, guests by the secret they were given.
  const ownParticipant = async () => {
    const id = clip(payload.participantId, 40);
    if (!id) return null;
    const { data } = await db.from('meeting_participants').select('*').eq('id', id).maybeSingle();
    const participant = data as Participant | null;
    if (!participant) return null;
    if (participant.user_id && viewer?.id === participant.user_id) return participant;
    const secret = clip(payload.secret, 100);
    if (!secret) return null;
    const { data: stored } = await db.from('meeting_guest_secrets').select('secret_hash').eq('participant_id', id).maybeSingle();
    return stored?.secret_hash === await sha256(secret) ? participant : null;
  };

  if (action === 'lookup') {
    const code = clip(payload.code, 20).toLowerCase();
    if (!codePattern.test(code)) return reply({ error: 'That meeting link is not valid.' }, 404);
    const meeting = await loadMeeting({ code });
    if (!meeting) return reply({ error: 'This meeting does not exist or was cancelled.' }, 404);
    const host = await hostProfile(meeting);
    return reply({
      meeting: publicMeeting(meeting, host.name, host.avatar),
      viewer: viewer && {
        name: viewer.name,
        avatar: viewer.avatar,
        isHost: viewer.id === meeting.host_id,
        isInvited: meeting.invitee_ids.includes(viewer.id),
      },
    });
  }

  if (action === 'join') {
    const code = clip(payload.code, 20).toLowerCase();
    const meeting = codePattern.test(code) ? await loadMeeting({ code }) : null;
    if (!meeting) return reply({ error: 'This meeting does not exist or was cancelled.' }, 404);
    const isHost = viewer?.id === meeting.host_id;
    if (meeting.instant && meeting.live_ended_at && !isHost) return reply({ error: 'This meeting has ended.' }, 410);
    if (meeting.locked && !isHost) return reply({ error: 'The host has locked this meeting.' }, 423);
    if (!isHost && meeting.passcode && clip(payload.passcode, 20) !== meeting.passcode) {
      return reply({ error: 'That passcode is not right.' }, 403);
    }
    if (!isHost && await admittedCount(meeting) >= MAX_PEOPLE) return reply({ error: `This meeting is full (${MAX_PEOPLE} people).` }, 409);

    if (viewer) {
      const role = isHost ? 'host' : 'member';
      const identity = `u-${viewer.id}`;
      const invited = isHost || meeting.invitee_ids.includes(viewer.id);
      const status = invited || !meeting.waiting_room ? 'admitted' : 'waiting';
      // One open visit per person: a refresh or a second tab picks the existing one back up.
      const { data: open } = await db.from('meeting_participants').select('*')
        .eq('meeting_id', meeting.id).eq('identity', identity).in('status', ['waiting', 'admitted']).is('left_at', null)
        .order('requested_at', { ascending: false }).limit(1).maybeSingle();
      let participant = open as Participant | null;
      if (!participant) {
        const { data, error } = await db.from('meeting_participants').insert({
          meeting_id: meeting.id, user_id: viewer.id, display_name: viewer.name, email: viewer.email || null,
          role, status, identity, joined_at: status === 'admitted' ? new Date().toISOString() : null,
        }).select('*').single();
        if (error || !data) return reply({ error: 'You could not join right now. Try again.' }, 500);
        participant = data as Participant;
      }
      if (participant.status === 'admitted') {
        if (isHost) await markLive(meeting);
        return reply({ participantId: participant.id, status: 'admitted', ...await tokenFor(meeting, participant, viewer.avatar) });
      }
      return reply({ participantId: participant.id, status: participant.status });
    }

    const name = clip(payload.name, 80);
    const email = clip(payload.email, 320).toLowerCase();
    if (!name) return reply({ error: 'Enter your name so the host knows who is joining.' }, 400);
    if (email && !emailPattern.test(email)) return reply({ error: 'Check your email address.' }, 400);
    const { count: waiting } = await db.from('meeting_participants').select('id', { count: 'exact', head: true })
      .eq('meeting_id', meeting.id).eq('status', 'waiting');
    if ((waiting ?? 0) >= MAX_WAITING) return reply({ error: 'Too many people are waiting to join. Try again shortly.' }, 429);

    const status = meeting.waiting_room ? 'waiting' : 'admitted';
    const id = crypto.randomUUID();
    const { data, error } = await db.from('meeting_participants').insert({
      id, meeting_id: meeting.id, display_name: name, email: email || null, role: 'guest', status,
      identity: `g-${id}`, joined_at: status === 'admitted' ? new Date().toISOString() : null,
    }).select('*').single();
    if (error || !data) return reply({ error: 'You could not join right now. Try again.' }, 500);
    const secret = randomSecret();
    await db.from('meeting_guest_secrets').insert({ participant_id: id, secret_hash: await sha256(secret) });
    const participant = data as Participant;
    if (status === 'admitted') return reply({ participantId: id, secret, status, ...await tokenFor(meeting, participant) });
    return reply({ participantId: id, secret, status });
  }

  if (action === 'status' || action === 'leave') {
    const participant = await ownParticipant();
    if (!participant) return reply({ error: 'This join request was not found.' }, 404);
    if (action === 'leave') {
      if (participant.status === 'admitted' || participant.status === 'waiting') {
        await db.from('meeting_participants').update({ status: 'left', left_at: new Date().toISOString() }).eq('id', participant.id);
      }
      return reply({ ok: true });
    }
    if (participant.status !== 'admitted') return reply({ status: participant.status });
    const meeting = await loadMeeting({ id: participant.meeting_id });
    if (!meeting) return reply({ error: 'This meeting was cancelled.' }, 404);
    if (participant.role === 'host') await markLive(meeting);
    return reply({ status: 'admitted', ...await tokenFor(meeting, participant, participant.user_id === viewer?.id ? viewer?.avatar : '') });
  }

  // Everything below needs a signed-in teammate; most of it needs the host.
  if (!viewer) return reply({ error: 'Sign in to manage this meeting.' }, 401);
  const meeting = await loadMeeting({ id: clip(payload.meetingId, 40) });
  if (!meeting) return reply({ error: 'This meeting was not found.' }, 404);
  const canView = viewer.id === meeting.host_id || meeting.invitee_ids.includes(viewer.id);

  if (action === 'recording-url') {
    if (!canView) return reply({ error: 'You are not invited to this meeting.' }, 403);
    const { data: recording } = await db.from('meeting_recordings').select('*').eq('id', clip(payload.recordingId, 40)).eq('meeting_id', meeting.id).maybeSingle();
    if (!recording?.file_path || recording.status !== 'ready') return reply({ error: 'This recording is not ready yet.' }, 409);
    const { data, error } = await db.storage.from('meeting-recordings').createSignedUrl(recording.file_path, 60 * 60);
    if (error || !data) return reply({ error: 'The recording could not be opened.' }, 500);
    return reply({ url: data.signedUrl });
  }

  if (viewer.id !== meeting.host_id) return reply({ error: 'Only the host can do that.' }, 403);
  const config = liveKit();
  const rooms = config ? new RoomServiceClient(config.http, config.key, config.secret) : null;
  const now = new Date().toISOString();

  if (action === 'admit' || action === 'deny' || action === 'remove') {
    const ids = Array.isArray(payload.participantIds)
      ? payload.participantIds.map((id) => clip(id, 40)).slice(0, MAX_WAITING)
      : [clip(payload.participantId, 40)];
    const { data: rows } = await db.from('meeting_participants').select('*').eq('meeting_id', meeting.id).in('id', ids);
    const targets = (rows ?? []) as Participant[];
    if (action === 'admit') {
      const space = MAX_PEOPLE - await admittedCount(meeting);
      const waiting = targets.filter((item) => item.status === 'waiting').slice(0, Math.max(0, space));
      if (!waiting.length) return reply({ error: space <= 0 ? `The meeting is full (${MAX_PEOPLE} people).` : 'Nobody is waiting.' }, 409);
      await db.from('meeting_participants').update({ status: 'admitted', joined_at: now, decided_by: viewer.id }).in('id', waiting.map((item) => item.id));
      return reply({ ok: true, admitted: waiting.length });
    }
    if (action === 'deny') {
      await db.from('meeting_participants').update({ status: 'denied', decided_by: viewer.id, left_at: now })
        .in('id', targets.filter((item) => item.status === 'waiting').map((item) => item.id));
      return reply({ ok: true });
    }
    const target = targets.find((item) => item.role !== 'host');
    if (!target) return reply({ error: 'That person cannot be removed.' }, 400);
    await db.from('meeting_participants').update({ status: 'removed', decided_by: viewer.id, left_at: now })
      .eq('meeting_id', meeting.id).eq('identity', target.identity).in('status', ['waiting', 'admitted']);
    await rooms?.removeParticipant(roomName(meeting), target.identity).catch(() => undefined);
    return reply({ ok: true });
  }

  if (action === 'mute') {
    if (!rooms) return reply({ error: 'LiveKit is not configured.' }, 503);
    const identity = clip(payload.identity, 80);
    const trackSid = clip(payload.trackSid, 80);
    if (!identity || !trackSid) return reply({ error: 'Pick who to mute.' }, 400);
    await rooms.mutePublishedTrack(roomName(meeting), identity, trackSid, true);
    return reply({ ok: true });
  }

  if (action === 'lock') {
    const locked = Boolean(payload.locked);
    await db.from('meetings').update({ locked }).eq('id', meeting.id);
    return reply({ ok: true, locked });
  }

  if (action === 'settings') {
    const update: Json = {};
    if (typeof payload.waitingRoom === 'boolean') update.waiting_room = payload.waitingRoom;
    if (Object.keys(update).length) await db.from('meetings').update(update).eq('id', meeting.id);
    return reply({ ok: true });
  }

  if (action === 'end') {
    await rooms?.deleteRoom(roomName(meeting)).catch(() => undefined);
    await db.from('meetings').update({ live_ended_at: now, locked: false }).eq('id', meeting.id);
    await db.from('meeting_participants').update({ status: 'left', left_at: now }).eq('meeting_id', meeting.id).eq('status', 'admitted').is('left_at', null);
    await db.from('meeting_participants').update({ status: 'denied', left_at: now }).eq('meeting_id', meeting.id).eq('status', 'waiting');
    return reply({ ok: true });
  }

  if (action === 'record-start' || action === 'record-stop' || action === 'record-refresh') {
    if (!config) return reply({ error: 'LiveKit is not configured.' }, 503);
    const egress = new EgressClient(config.http, config.key, config.secret);
    if (action === 'record-start') {
      const accessKey = Deno.env.get('RECORDING_S3_ACCESS_KEY');
      const secret = Deno.env.get('RECORDING_S3_SECRET_KEY');
      if (!accessKey || !secret) {
        return reply({ error: 'Recording needs storage first. An admin adds the Supabase Storage S3 keys as RECORDING_S3_ACCESS_KEY and RECORDING_S3_SECRET_KEY.' }, 503);
      }
      const { data: active } = await db.from('meeting_recordings').select('id').eq('meeting_id', meeting.id).eq('status', 'recording').limit(1);
      if (active?.length) return reply({ error: 'This meeting is already being recorded.' }, 409);
      const filePath = `${meeting.id}/${now.replace(/[:.]/g, '-')}.mp4`;
      const output = new EncodedFileOutput({
        fileType: EncodedFileType.MP4,
        filepath: filePath,
        output: {
          case: 's3',
          value: new S3Upload({
            accessKey,
            secret,
            bucket: 'meeting-recordings',
            region: Deno.env.get('RECORDING_S3_REGION') || 'us-east-1',
            endpoint: Deno.env.get('RECORDING_S3_ENDPOINT') || `${supabaseUrl}/storage/v1/s3`,
            forcePathStyle: true,
          }),
        },
      });
      const info = await egress.startRoomCompositeEgress(roomName(meeting), output, { layout: 'speaker' });
      const { data, error } = await db.from('meeting_recordings').insert({
        meeting_id: meeting.id, egress_id: info.egressId, file_path: filePath, started_by: viewer.id,
      }).select('*').single();
      if (error) return reply({ error: 'The recording started but could not be saved.' }, 500);
      return reply({ recording: data });
    }

    const { data: recordings } = await db.from('meeting_recordings').select('*').eq('meeting_id', meeting.id).in('status', ['recording', 'processing']);
    for (const recording of recordings ?? []) {
      if (action === 'record-stop' && recording.status === 'recording') {
        await egress.stopEgress(recording.egress_id).catch(() => undefined);
        await db.from('meeting_recordings').update({ status: 'processing', ended_at: now }).eq('id', recording.id);
        continue;
      }
      const [info] = await egress.listEgress({ egressId: recording.egress_id }).catch(() => []);
      // EgressStatus: 3 complete, 4 failed, 5 aborted, 6 limit reached.
      const state = Number(info?.status ?? -1);
      if (state === 3 || state === 6) {
        const duration = Number(info?.fileResults?.[0]?.duration ?? 0) / 1e9;
        await db.from('meeting_recordings').update({ status: 'ready', ended_at: recording.ended_at || now, duration_seconds: Math.round(duration) || null }).eq('id', recording.id);
      } else if (state === 4 || state === 5) {
        await db.from('meeting_recordings').update({ status: 'failed', ended_at: recording.ended_at || now }).eq('id', recording.id);
      }
    }
    return reply({ ok: true });
  }

  return reply({ error: 'Unknown meeting action.' }, 400);
});
