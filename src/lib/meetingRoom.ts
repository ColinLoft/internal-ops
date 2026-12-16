import { supabase } from './supabase';

export interface PublicMeeting {
  id: string;
  topic: string;
  joinCode: string;
  hostName: string;
  hostAvatar: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  timeZone: string;
  needsPasscode: boolean;
  waitingRoom: boolean;
  locked: boolean;
  live: boolean;
  ended: boolean;
  chatEnabled: boolean;
  hostVideo: boolean;
  participantVideo: boolean;
}

export interface MeetingViewer {
  name: string;
  avatar: string;
  isHost: boolean;
  isInvited: boolean;
}

export type JoinStatus = 'waiting' | 'admitted' | 'denied' | 'removed' | 'left';

export interface JoinResult {
  participantId: string;
  secret?: string;
  status: JoinStatus;
  serverUrl?: string;
  token?: string;
}

export interface AttendanceRow {
  id: string;
  identity: string;
  display_name: string;
  email: string | null;
  role: 'host' | 'member' | 'guest';
  status: JoinStatus;
  user_id: string | null;
  requested_at: string;
  joined_at: string | null;
  left_at: string | null;
}

const CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz';

export const isJoinCode = (value: string) => CODE.test(value);

/** A fresh join code in the same shape the database makes: abc-defg-hij. */
export const generateJoinCode = () => {
  const values = new Uint32Array(10);
  crypto.getRandomValues(values);
  const letters = Array.from(values, (value) => LETTERS[value % LETTERS.length]).join('');
  return `${letters.slice(0, 3)}-${letters.slice(3, 7)}-${letters.slice(7)}`;
};

export const joinCodeFromPath = (path: string) => {
  const match = path.match(/^\/join\/([A-Za-z-]+)\/?$/);
  const code = match?.[1].toLowerCase() ?? '';
  return isJoinCode(code) ? code : null;
};

export const meetingJoinUrl = (code: string, origin = typeof window === 'undefined' ? 'https://ops.flown.org' : window.location.origin) => `${origin}/join/${code}`;

export class MeetingRoomError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export const callMeetingRoom = async <T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await supabase.functions.invoke('meeting-room', { body: { action, ...body } });
  if (error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      const payload: unknown = await context.clone().json().catch(() => null);
      const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string' ? payload.error : '';
      throw new MeetingRoomError(message || 'The meeting service did not respond. Try again.', context.status);
    }
    throw new MeetingRoomError('The meeting service could not be reached. Check your connection.');
  }
  return data as T;
};

/** Best-effort leave when the tab closes; a normal request would be cancelled by the browser. */
export const leaveOnUnload = (participantId: string, secret?: string, accessToken?: string) => {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return;
  void fetch(`${url}/functions/v1/meeting-room`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${accessToken || key}` },
    body: JSON.stringify({ action: 'leave', participantId, secret }),
  }).catch(() => undefined);
};

const guestKey = (code: string) => `flown-meeting:${code}`;
export const rememberGuest = (code: string, value: { participantId: string; secret?: string; name?: string }) => {
  try { sessionStorage.setItem(guestKey(code), JSON.stringify(value)); } catch { /* private mode */ }
};
export const recalledGuest = (code: string): { participantId: string; secret?: string; name?: string } | null => {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(guestKey(code)) || 'null');
    if (value && typeof value === 'object' && 'participantId' in value && typeof value.participantId === 'string') {
      return value as { participantId: string; secret?: string; name?: string };
    }
  } catch { /* ignore */ }
  return null;
};
export const forgetGuest = (code: string) => {
  try { sessionStorage.removeItem(guestKey(code)); } catch { /* ignore */ }
};

export const REACTIONS = ['👍', '👏', '❤️', '😂', '😮', '🎉'] as const;

export type RoomMessage =
  | { type: 'chat'; id: string; text: string; at: number }
  | { type: 'reaction'; emoji: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const encodeRoomMessage = (message: RoomMessage) => encoder.encode(JSON.stringify(message));

/** Reads a message from another participant, dropping anything malformed or oversized. */
export const decodeRoomMessage = (bytes: Uint8Array): RoomMessage | null => {
  if (bytes.byteLength > 8_000) return null;
  try {
    const value: unknown = JSON.parse(decoder.decode(bytes));
    if (!value || typeof value !== 'object' || !('type' in value)) return null;
    if (value.type === 'chat' && 'text' in value && typeof value.text === 'string' && value.text.trim()
      && 'id' in value && typeof value.id === 'string' && 'at' in value && typeof value.at === 'number') {
      return { type: 'chat', id: value.id.slice(0, 64), text: value.text.slice(0, 2000), at: value.at };
    }
    if (value.type === 'reaction' && 'emoji' in value && (REACTIONS as readonly unknown[]).includes(value.emoji)) {
      return { type: 'reaction', emoji: value.emoji as string };
    }
  } catch { /* ignore */ }
  return null;
};

export const formatElapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
};

/** Columns for a grid of tiles that keeps each tile close to 16:9 in the space available. */
export const gridColumns = (count: number, width: number, height: number) => {
  if (count <= 1) return 1;
  let best = 1;
  let bestArea = 0;
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const tileWidth = Math.min(width / columns, (height / rows) * (16 / 9));
    const area = tileWidth * tileWidth * (9 / 16);
    if (area > bestArea) { bestArea = area; best = columns; }
  }
  return best;
};

export interface AttendanceSummary {
  key: string;
  name: string;
  email: string | null;
  role: 'host' | 'member' | 'guest';
  firstJoined: Date;
  minutes: number;
  visits: number;
}

/**
 * One line per person who got in, with their total time. Visits with no recorded leave end when the
 * meeting ended (or now, if it is still going); people who only waited or were turned away are left out.
 */
export const summarizeAttendance = (rows: AttendanceRow[], endedAt: Date | null, now = new Date()): AttendanceSummary[] => {
  const people = new Map<string, AttendanceSummary>();
  rows.forEach((row) => {
    if (!row.joined_at) return;
    const start = new Date(row.joined_at);
    const end = row.left_at ? new Date(row.left_at) : endedAt ?? now;
    const minutes = Math.max(0, (end.getTime() - start.getTime()) / 60_000);
    const key = row.user_id ? `u-${row.user_id}` : row.identity;
    const entry = people.get(key);
    if (entry) {
      entry.minutes += minutes;
      entry.visits += 1;
      if (start < entry.firstJoined) entry.firstJoined = start;
    } else {
      people.set(key, { key, name: row.display_name, email: row.email, role: row.role, firstJoined: start, minutes, visits: 1 });
    }
  });
  return [...people.values()].sort((a, b) => a.firstJoined.getTime() - b.firstJoined.getTime());
};

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
