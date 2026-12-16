export type MeetingRecurrence = 'none' | 'daily' | 'weekdays' | 'weekly';
export type SummaryAudience = 'host' | 'everyone';

export interface Meeting {
  id: string;
  topic: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  timeZone: string;
  recurrence: MeetingRecurrence;
  occurrences: number;
  hostId: string;
  inviteeIds: string[];
  inviteeEmails: string[];
  passcode: string | null;
  aiNotes: boolean;
  aiSummaryTo: SummaryAudience;
  aiActionItems: boolean;
  chatEnabled: boolean;
  hostVideo: boolean;
  participantVideo: boolean;
  calendarEventIds: string[];
  joinCode: string;
  waitingRoom: boolean;
  locked: boolean;
  instant: boolean;
  liveStartedAt: string | null;
  liveEndedAt: string | null;
}

/** Live while the host has it open; an instant meeting is over once the host ends it. */
export const isLive = (meeting: Pick<Meeting, 'liveStartedAt' | 'liveEndedAt'>) => Boolean(meeting.liveStartedAt && !meeting.liveEndedAt);
export const isFinished = (meeting: Pick<Meeting, 'instant' | 'liveEndedAt'>) => meeting.instant && Boolean(meeting.liveEndedAt);

export const MAX_MEETING_PEOPLE = 25;
export const RECURRENCE_LABELS: Record<MeetingRecurrence, string> = {
  none: 'Does not repeat', daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week',
};

const pad = (value: number) => String(value).padStart(2, '0');
const dateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Weekdays (0 = Sunday) a repeating meeting falls on. */
export const recurrenceDays = (recurrence: MeetingRecurrence, startDay: number): number[] => (
  recurrence === 'daily' ? [0, 1, 2, 3, 4, 5, 6]
    : recurrence === 'weekdays' ? [1, 2, 3, 4, 5]
      : recurrence === 'weekly' ? [startDay] : []
);

/** Dates of each occurrence: the start date, then following dates on the repeat days. Mirrors the calendar's recurrence. */
export const occurrenceDates = (date: string, recurrence: MeetingRecurrence, count: number): string[] => {
  const [y, m, d] = date.split('-').map(Number);
  const cursor = new Date(y, m - 1, d);
  const dates = [date];
  const days = recurrenceDays(recurrence, cursor.getDay());
  if (!days.length) return dates;
  for (let guard = 0; dates.length < Math.min(count, 60) && guard < 800; guard += 1) {
    cursor.setDate(cursor.getDate() + 1);
    if (days.includes(cursor.getDay())) dates.push(dateKey(cursor));
  }
  return dates;
};

const zoneParts = (instant: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') };
};

const zoneOffset = (instant: number, timeZone: string) => {
  const p = zoneParts(new Date(instant), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
};

/** The instant a wall-clock date and time happen in a time zone. */
export const zonedTimeToUtc = (date: string, time: string, timeZone: string): Date => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  const naive = Date.UTC(y, m - 1, d, h, min);
  const first = naive - zoneOffset(naive, timeZone);
  return new Date(naive - zoneOffset(first, timeZone));
};

/** Wall-clock date (YYYY-MM-DD) and time (HH:mm) of an instant in a time zone. */
export const wallClock = (instant: Date, timeZone: string) => {
  const p = zoneParts(instant, timeZone);
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
};

/** Start instant of every occurrence, at the same wall-clock time in the meeting's time zone. */
export const occurrenceStarts = (startsAt: Date, timeZone: string, recurrence: MeetingRecurrence, count: number): Date[] => {
  const { date, time } = wallClock(startsAt, timeZone);
  return occurrenceDates(date, recurrence, count).map((day) => zonedTimeToUtc(day, time, timeZone));
};

/** The occurrence happening now or next; null when the meeting is over. */
export const nextOccurrence = (meeting: Pick<Meeting, 'startsAt' | 'timeZone' | 'recurrence' | 'occurrences' | 'durationMinutes'>, now = new Date()) => {
  const starts = occurrenceStarts(new Date(meeting.startsAt), meeting.timeZone, meeting.recurrence, meeting.occurrences);
  const start = starts.find((item) => item.getTime() + meeting.durationMinutes * 60_000 > now.getTime());
  return start ? { start, end: new Date(start.getTime() + meeting.durationMinutes * 60_000) } : null;
};

export const generatePasscode = () => {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return String(values[0] % 1_000_000).padStart(6, '0');
};

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
/** Splits a typed list of emails; returns the valid ones and anything that is not an email. */
export const parseEmails = (text: string) => {
  const items = [...new Set(text.split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).filter(Boolean))];
  return { valid: items.filter((item) => EMAIL.test(item)), invalid: items.filter((item) => !EMAIL.test(item)) };
};
