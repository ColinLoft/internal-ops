import { describe, expect, it } from 'vitest';
import {
  decodeRoomMessage, encodeRoomMessage, generateJoinCode, gridColumns, isJoinCode, joinCodeFromPath, summarizeAttendance,
  type AttendanceRow,
} from './meetingRoom';

const row = (overrides: Partial<AttendanceRow>): AttendanceRow => ({
  id: crypto.randomUUID(), identity: 'g-1', display_name: 'Ana Ruiz', email: null, role: 'guest', status: 'left',
  user_id: null, requested_at: '2026-12-16T18:00:00Z', joined_at: '2026-12-16T18:00:00Z', left_at: '2026-12-16T18:30:00Z',
  ...overrides,
});

describe('meeting links', () => {
  it('makes codes the database accepts and reads them back from a join path', () => {
    const code = generateJoinCode();
    expect(isJoinCode(code)).toBe(true);
    expect(joinCodeFromPath(`/join/${code.toUpperCase()}/`)).toBe(code);
    expect(joinCodeFromPath('/join/not-a-code')).toBeNull();
    expect(joinCodeFromPath('/meetings')).toBeNull();
  });
});

describe('room messages', () => {
  it('round-trips chat and drops malformed or unknown messages', () => {
    const chat = { type: 'chat' as const, id: 'm1', text: 'Site visit moved to 3pm', at: 1 };
    expect(decodeRoomMessage(encodeRoomMessage(chat))).toEqual(chat);
    expect(decodeRoomMessage(new TextEncoder().encode('{"type":"reaction","emoji":"💣"}'))).toBeNull();
    expect(decodeRoomMessage(new TextEncoder().encode('{"type":"chat","id":"x","text":"   ","at":1}'))).toBeNull();
    expect(decodeRoomMessage(new TextEncoder().encode('not json'))).toBeNull();
  });
});

describe('summarizeAttendance', () => {
  it('adds up repeat visits, ends open visits at the meeting end and skips people who never got in', () => {
    const people = summarizeAttendance([
      row({ identity: 'u-host', user_id: 'host', display_name: 'Colin', role: 'host', joined_at: '2026-12-16T17:55:00Z', left_at: null }),
      row({ identity: 'g-1' }),
      row({ identity: 'g-2', display_name: 'Ana Ruiz', joined_at: '2026-12-16T18:40:00Z', left_at: '2026-12-16T18:50:00Z' }),
      row({ identity: 'u-host', user_id: 'host', display_name: 'Colin', role: 'host', joined_at: '2026-12-16T18:20:00Z', left_at: '2026-12-16T18:25:00Z' }),
      row({ identity: 'g-3', display_name: 'Waited only', status: 'denied', joined_at: null, left_at: '2026-12-16T18:05:00Z' }),
    ], new Date('2026-12-16T19:00:00Z'));

    expect(people.map((person) => person.name)).toEqual(['Colin', 'Ana Ruiz', 'Ana Ruiz']);
    expect(people[0]).toMatchObject({ minutes: 70, visits: 2, role: 'host' });
    expect(people[1].minutes).toBe(30);
  });
});

describe('gridColumns', () => {
  it('keeps tiles large on a wide screen and stacks them on a tall one', () => {
    expect(gridColumns(1, 1200, 700)).toBe(1);
    expect(gridColumns(4, 1600, 900)).toBe(2);
    expect(gridColumns(2, 1600, 600)).toBe(2);
    expect(gridColumns(2, 390, 700)).toBe(1);
  });
});
