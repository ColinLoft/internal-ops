import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronDown, Copy, History, KeyRound, Link2, LoaderCircle, NotebookPen, Play, Plus, Sparkles, Trash2, Video, X, Zap } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import {
  MAX_MEETING_PEOPLE, RECURRENCE_LABELS, generatePasscode, nextOccurrence, occurrenceStarts, parseEmails,
  isFinished, isLive, recurrenceDays, wallClock, zonedTimeToUtc, type Meeting, type MeetingRecurrence, type SummaryAudience,
} from '../../lib/meetings';
import {
  callMeetingRoom, generateJoinCode, meetingJoinUrl, summarizeAttendance, type AttendanceRow,
} from '../../lib/meetingRoom';
import type { User } from '../../types';
import './meetings.css';

type Tab = 'meetings' | 'notes' | 'past';
const TABS = [
  { id: 'meetings', label: 'Meetings', icon: CalendarDays },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'past', label: 'Past', icon: History },
] as const;

type MeetingRow = {
  id: string; topic: string; starts_at: string; ends_at: string; duration_minutes: number; time_zone: string;
  recurrence: MeetingRecurrence; occurrences: number; host_id: string; invitee_ids: string[] | null; invitee_emails: string[] | null;
  passcode: string | null; ai_notes: boolean; ai_summary_to: SummaryAudience; ai_action_items: boolean; chat_enabled: boolean;
  host_video: boolean; participant_video: boolean; calendar_event_ids: string[] | null;
  join_code: string; waiting_room: boolean | null; locked: boolean | null; instant: boolean | null;
  live_started_at: string | null; live_ended_at: string | null;
};

const fromRow = (row: MeetingRow): Meeting => ({
  id: row.id, topic: row.topic, startsAt: row.starts_at, endsAt: row.ends_at, durationMinutes: row.duration_minutes,
  timeZone: row.time_zone, recurrence: row.recurrence, occurrences: row.occurrences, hostId: row.host_id,
  inviteeIds: row.invitee_ids ?? [], inviteeEmails: row.invitee_emails ?? [], passcode: row.passcode,
  aiNotes: row.ai_notes, aiSummaryTo: row.ai_summary_to, aiActionItems: row.ai_action_items, chatEnabled: row.chat_enabled,
  hostVideo: row.host_video, participantVideo: row.participant_video, calendarEventIds: row.calendar_event_ids ?? [],
  joinCode: row.join_code, waitingRoom: row.waiting_room ?? true, locked: Boolean(row.locked), instant: Boolean(row.instant),
  liveStartedAt: row.live_started_at, liveEndedAt: row.live_ended_at,
});

const goTo = (path: string) => {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const timeZones = (() => {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  const zones = supported ? supported('timeZone') : [];
  return zones.includes(browserZone()) ? zones : [browserZone(), ...zones];
})();
const zoneName = (timeZone: string, at = new Date()) => (
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(at).find((part) => part.type === 'timeZoneName')?.value ?? timeZone
);
const formatTime = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayLabel = (date: Date, now = new Date()) => {
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = Math.round((start(date) - start(now)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return date.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};

/** Twelve-hour clock times in 15-minute steps: 12:00, 12:15 … 11:45. */
const CLOCK_TIMES = Array.from({ length: 48 }, (_, index) => `${Math.floor(index / 4) === 0 ? 12 : Math.floor(index / 4)}:${String((index % 4) * 15).padStart(2, '0')}`);
const to24 = (clock: string, meridiem: 'AM' | 'PM') => {
  const [h, m] = clock.split(':').map(Number);
  return `${String((h % 12) + (meridiem === 'PM' ? 12 : 0)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const defaultStart = (timeZone: string) => {
  const next = new Date(Math.ceil((Date.now() + 60_000) / 1_800_000) * 1_800_000);
  const { date, time } = wallClock(next, timeZone);
  const [h, m] = time.split(':').map(Number);
  return { date, clock: `${h % 12 === 0 ? 12 : h % 12}:${String(m - (m % 15)).padStart(2, '0')}`, meridiem: (h >= 12 ? 'PM' : 'AM') as 'AM' | 'PM' };
};

const inviteText = (meeting: Meeting, host?: User) => {
  const next = nextOccurrence(meeting) ?? { start: new Date(meeting.startsAt), end: new Date(meeting.endsAt) };
  const when = `${next.start.toLocaleString([], { timeZone: meeting.timeZone, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ${zoneName(meeting.timeZone, next.start)}`;
  return [
    `${host?.name ?? 'A teammate'} invited you to a Flown meeting.`,
    '',
    `Topic: ${meeting.topic}`,
    `When: ${when} (${meeting.durationMinutes} min)`,
    `Join: ${meetingJoinUrl(meeting.joinCode)}`,
    meeting.recurrence !== 'none' ? `Repeats: ${RECURRENCE_LABELS[meeting.recurrence].toLowerCase()}, ${meeting.occurrences} times` : '',
    meeting.passcode ? `Passcode: ${meeting.passcode}` : '',
  ].filter((line, index) => line || index === 1).join('\n');
};

export const MeetingsPage: React.FC = () => {
  const { currentUser, users } = useWorkspace();
  const [tab, setTab] = useState<Tab>('meetings');
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let active = true;
    const load = () => supabase.from('meetings').select('*').order('starts_at', { ascending: true }).then(({ data, error }) => {
      if (!active) return;
      if (error) { setLoadError('Meetings could not be loaded. Refresh to try again.'); setMeetings((list) => list ?? []); return; }
      setLoadError('');
      setMeetings((data as MeetingRow[]).map(fromRow));
    });
    void load();
    // Live status changes when people start and end meetings, so the list keeps itself current.
    const timer = window.setInterval(() => { setNow(new Date()); void load(); }, 30_000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const upcoming = useMemo(() => (meetings ?? [])
    .filter((meeting) => !isFinished(meeting) && !(meeting.recurrence === 'none' && meeting.liveEndedAt))
    .map((meeting) => ({ meeting, next: nextOccurrence(meeting, now) ?? (isLive(meeting) ? { start: new Date(meeting.liveStartedAt as string), end: now } : null) }))
    .filter((item): item is { meeting: Meeting; next: { start: Date; end: Date } } => Boolean(item.next))
    .sort((a, b) => a.next.start.getTime() - b.next.start.getTime()), [meetings, now]);
  const upcomingIds = useMemo(() => new Set(upcoming.map((item) => item.meeting.id)), [upcoming]);
  const past = useMemo(() => (meetings ?? [])
    .filter((meeting) => !upcomingIds.has(meeting.id))
    .map((meeting) => {
      if (meeting.instant || (meeting.recurrence === 'none' && meeting.liveEndedAt)) {
        return { meeting, next: { start: new Date(meeting.liveStartedAt ?? meeting.startsAt), end: new Date(meeting.liveEndedAt ?? meeting.endsAt) } };
      }
      const starts = occurrenceStarts(new Date(meeting.startsAt), meeting.timeZone, meeting.recurrence, meeting.occurrences);
      const start = starts[starts.length - 1];
      return { meeting, next: { start, end: new Date(start.getTime() + meeting.durationMinutes * 60_000) } };
    })
    .sort((a, b) => b.next.end.getTime() - a.next.end.getTime()), [meetings, upcomingIds]);

  const userById = useMemo(() => new Map(users.map((user) => [user.id, user])), [users]);

  const removeMeeting = (id: string) => setMeetings((list) => (list ?? []).filter((item) => item.id !== id));
  const listProps = { now, userById, currentUserId: currentUser.id, onRemoved: removeMeeting, onNotice: setNotice };

  const startNow = async () => {
    if (starting) return;
    setStarting(true);
    const start = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    const firstName = currentUser.name.split(' ')[0] || 'Flown';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data, error } = await supabase.from('meetings').insert({
        topic: `${firstName}'s meeting`,
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + 60 * 60_000).toISOString(),
        duration_minutes: 60,
        time_zone: browserZone(),
        host_id: currentUser.id,
        instant: true,
        waiting_room: true,
        join_code: generateJoinCode(),
      }).select('join_code').single();
      if (!error && data) { goTo(`/join/${(data as { join_code: string }).join_code}`); return; }
      if (error?.code !== '23505') break;
    }
    setStarting(false);
    setNotice('');
    setLoadError('The meeting could not be started. Try again.');
  };

  const openTab = (next: Tab) => { setTab(next); setScheduling(false); };
  const onTabKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const index = TABS.findIndex((item) => item.id === tab);
    const next = TABS[(index + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    openTab(next.id);
    document.getElementById(`meetings-tab-${next.id}`)?.focus();
  };

  const actions = (
    <div className="flown-meetings-actions">
      <button type="button" className="flown-secondary" onClick={() => void startNow()} disabled={starting} aria-busy={starting}>
        {starting ? <LoaderCircle className="flown-meetings-spin" aria-hidden="true" /> : <Zap aria-hidden="true" />} Start now
      </button>
      <button type="button" className="flown-meetings-primary" onClick={() => { setTab('meetings'); setScheduling(true); }}>
        <Plus aria-hidden="true" /> Schedule meeting
      </button>
    </div>
  );

  return (
    <main className="flown-meetings min-w-0 flex-1 overflow-y-auto">
      <div className="flown-meetings-frame">
        <header className="flown-meetings-head">
          <div>
            <h1>Meetings</h1>
            <p>Meet with your team or invite guests to join from their browser.</p>
          </div>
          {!scheduling && actions}
        </header>

        <div className="flown-meetings-tabs" role="tablist" aria-label="Meetings views" onKeyDown={onTabKey}>
          {TABS.map((item) => (
            <button
              key={item.id}
              id={`meetings-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls="meetings-panel"
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => openTab(item.id)}
            >
              <item.icon size={16} aria-hidden="true" /> {item.label}
            </button>
          ))}
        </div>

        {notice && <p className="flown-meetings-notice" role="status"><Check aria-hidden="true" /> {notice}</p>}
        {loadError && <p className="flown-meetings-error" role="alert">{loadError}</p>}

        <section id="meetings-panel" role="tabpanel" aria-labelledby={`meetings-tab-${tab}`} className="flown-meetings-panel">
          {meetings === null ? (
            <div className="flown-meetings-loading" aria-label="Loading meetings" />
          ) : tab === 'meetings' ? (
            scheduling ? (
              <ScheduleMeeting
                users={users.filter((user) => user.id !== currentUser.id && user.accountStatus !== 'suspended')}
                onCancel={() => setScheduling(false)}
                onScheduled={(meeting, joinNow) => {
                  if (joinNow) { goTo(`/join/${meeting.joinCode}`); return; }
                  setMeetings((list) => [...(list ?? []), meeting]);
                  setScheduling(false);
                  setNotice('Meeting scheduled and added to the calendar.');
                }}
              />
            ) : (
              <div className="flown-meetings-agenda">
                <section aria-labelledby="meetings-upcoming-title">
                  <div className="flown-meetings-section-head"><h2 id="meetings-upcoming-title">Upcoming meetings</h2></div>
                  {upcoming.length ? <MeetingList items={upcoming} {...listProps} />
                    : !loadError && <p className="flown-meetings-empty"><CalendarDays aria-hidden="true" /> <span><strong>Nothing on the calendar</strong>Schedule a meeting to pick a time and invite people, or start one now and share its link.</span></p>}
                </section>
                <section aria-labelledby="meetings-recent-title">
                  <div className="flown-meetings-section-head">
                    <h2 id="meetings-recent-title">Recent meetings</h2>
                    {past.length > 3 && <button type="button" className="flown-text-button" onClick={() => {
                      openTab('past');
                      document.getElementById('meetings-tab-past')?.focus();
                    }}>View all past meetings</button>}
                  </div>
                  {past.length ? <MeetingList items={past.slice(0, 3)} {...listProps} past />
                    : !loadError && <p className="flown-meetings-empty"><History aria-hidden="true" /> <span>Attendance, notes and available recordings appear here after meetings.</span></p>}
                </section>
              </div>
            )
          ) : tab === 'notes' ? (
            <NotesList meetings={meetings} />
          ) : past.length === 0 ? (
            <div className="flown-meetings-welcome">
              <span className="flown-meetings-icon"><Video aria-hidden="true" strokeWidth={1.75} /></span>
              <h2>No past meetings</h2>
              <p>Meetings move here once they have ended, with who attended and any recordings.</p>
            </div>
          ) : (
            <MeetingList key="past" items={past} {...listProps} past />
          )}
        </section>
      </div>
    </main>
  );
};

const MeetingList: React.FC<{
  items: { meeting: Meeting; next: { start: Date; end: Date } }[];
  now: Date;
  userById: Map<string, User>;
  currentUserId: string;
  onRemoved: (id: string) => void;
  onNotice: (text: string) => void;
  past?: boolean;
}> = ({ items, now, userById, currentUserId, onRemoved, onNotice, past }) => {
  const { deleteCalendarEvent } = useWorkspace();
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const groups = useMemo(() => {
    const out: { label: string; items: typeof items }[] = [];
    items.forEach((item) => {
      const label = dayLabel(item.next.start, now);
      const group = out.find((entry) => entry.label === label);
      if (group) group.items.push(item); else out.push({ label, items: [item] });
    });
    return out;
  }, [items, now]);

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotice(done);
    } catch {
      onNotice('That could not be copied.');
    }
  };

  const cancel = async (meeting: Meeting) => {
    if (!window.confirm(`Cancel "${meeting.topic}"? It will be removed from everyone's calendar and its link will stop working.`)) return;
    setBusy(meeting.id);
    const { error } = await supabase.from('meetings').delete().eq('id', meeting.id);
    setBusy('');
    if (error) { onNotice('The meeting could not be cancelled. Try again.'); return; }
    meeting.calendarEventIds.forEach((id) => deleteCalendarEvent(id));
    onRemoved(meeting.id);
    onNotice('Meeting cancelled.');
  };

  return (
    <div className="flown-meetings-days">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label}>
          <p className="flown-meetings-day">{group.label}</p>
          <ul className="flown-meetings-list">
            {group.items.map(({ meeting, next }) => {
              const live = !past && isLive(meeting);
              const soon = !past && next.start.getTime() - now.getTime() < 15 * 60_000;
              const ids = [...new Set([meeting.hostId, ...meeting.inviteeIds])];
              const people = ids.map((id) => userById.get(id)).filter((user): user is User => Boolean(user));
              const plannedCount = ids.length + meeting.inviteeEmails.length;
              const peopleLabel = `${plannedCount} ${plannedCount === 1 ? 'person' : 'people'} including the host`;
              const host = meeting.hostId === currentUserId;
              const details = [
                meeting.instant && 'Instant',
                meeting.recurrence !== 'none' && RECURRENCE_LABELS[meeting.recurrence],
                meeting.passcode && 'Passcode',
                meeting.waitingRoom && 'Waiting room',
                meeting.aiNotes && 'AI notes',
                !meeting.chatEnabled && 'Chat off',
                !meeting.participantVideo && 'Participant video off',
                meeting.inviteeEmails.length > 0 && `${meeting.inviteeEmails.length} guest${meeting.inviteeEmails.length === 1 ? '' : 's'}`,
              ].filter(Boolean) as string[];
              const expanded = open === meeting.id;
              return (
                <li key={meeting.id} className="flown-meeting-item">
                  <div className="flown-meeting" data-live={live || undefined}>
                    <div className="flown-meeting-time">
                      <strong>{formatTime(next.start)}</strong>
                      <span>{formatTime(next.end)}</span>
                    </div>
                    <div className="flown-meeting-body">
                      <h3>{meeting.topic}</h3>
                      <p>
                        {live && <span className="flown-meeting-live">Live now</span>}
                        {meeting.instant ? 'Started instantly' : `${meeting.durationMinutes} min · ${zoneName(meeting.timeZone, next.start)}`}
                        {host ? ' · You are hosting' : ` · Hosted by ${userById.get(meeting.hostId)?.name ?? 'a teammate'}`}
                      </p>
                      {details.length > 0 && (
                        <ul className="flown-meeting-tags" aria-label="Meeting settings">
                          {details.map((detail) => <li key={detail}>{detail}</li>)}
                        </ul>
                      )}
                    </div>
                    <div className="flown-meeting-people" title={[...people.map((user) => user.name), peopleLabel].join(', ')}>
                      <div aria-hidden="true">{people.slice(0, 3).map((user) => user.avatar
                        ? <img key={user.id} src={user.avatar} alt="" />
                        : <span key={user.id}>{user.name.trim().slice(0, 1).toUpperCase()}</span>)}</div>
                      <small aria-label={peopleLabel}>{plannedCount} on invite</small>
                    </div>
                    <div className="flown-meeting-actions">
                      {!past && (
                        <button
                          type="button"
                          className={`flown-meeting-join${live || soon ? ' is-now' : ''}`}
                          onClick={() => goTo(`/join/${meeting.joinCode}`)}
                          aria-label={`${host ? (live ? 'Rejoin' : 'Start') : 'Join'} ${meeting.topic}`}
                        >
                          <Play aria-hidden="true" /> {host ? (live ? 'Rejoin' : 'Start') : 'Join'}
                        </button>
                      )}
                      <button type="button" onClick={() => void copy(meetingJoinUrl(meeting.joinCode), 'Meeting link copied.')} aria-label={`Copy link for ${meeting.topic}`} title="Copy link"><Link2 aria-hidden="true" /></button>
                      <button type="button" onClick={() => void copy(inviteText(meeting, userById.get(meeting.hostId)), 'Invitation copied.')} aria-label={`Copy invitation for ${meeting.topic}`} title="Copy invitation"><Copy aria-hidden="true" /></button>
                      {past && (
                        <button type="button" onClick={() => setOpen(expanded ? null : meeting.id)} aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} attendance for ${meeting.topic}`} title="Attendance and recordings">
                          <ChevronDown aria-hidden="true" className={expanded ? 'is-open' : undefined} />
                        </button>
                      )}
                      {host && !past && (
                        <button type="button" onClick={() => void cancel(meeting)} disabled={busy === meeting.id} aria-label={`Cancel ${meeting.topic}`} title="Cancel meeting"><Trash2 aria-hidden="true" /></button>
                      )}
                    </div>
                  </div>
                  {expanded && <MeetingHistory meeting={meeting} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
};

type RecordingRow = { id: string; status: 'recording' | 'processing' | 'ready' | 'failed'; started_at: string; duration_seconds: number | null };

const MeetingHistory: React.FC<{ meeting: Meeting }> = ({ meeting }) => {
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [recordings, setRecordings] = useState<RecordingRow[]>([]);
  const [notes, setNotes] = useState('');
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      const [attendance, recorded, saved] = await Promise.all([
        supabase.from('meeting_participants')
          .select('id, identity, display_name, email, role, status, user_id, requested_at, joined_at, left_at')
          .eq('meeting_id', meeting.id).order('requested_at'),
        supabase.from('meeting_recordings').select('id, status, started_at, duration_seconds').eq('meeting_id', meeting.id).order('started_at'),
        supabase.from('meeting_notes').select('body').eq('meeting_id', meeting.id).maybeSingle(),
      ]);
      if (!active) return;
      setRows((attendance.data ?? []) as AttendanceRow[]);
      setRecordings((recorded.data ?? []) as RecordingRow[]);
      setNotes((saved.data as { body?: string } | null)?.body ?? '');
      if ((recorded.data ?? []).some((item) => (item as RecordingRow).status !== 'ready' && (item as RecordingRow).status !== 'failed')) {
        void callMeetingRoom('record-refresh', { meetingId: meeting.id }).catch(() => undefined);
      }
    })();
    return () => { active = false; };
  }, [meeting.id]);

  const people = rows ? summarizeAttendance(rows, meeting.liveEndedAt ? new Date(meeting.liveEndedAt) : null) : [];

  const play = async (recording: RecordingRow) => {
    setOpening(recording.id);
    setError('');
    try {
      const { url } = await callMeetingRoom<{ url: string }>('recording-url', { meetingId: meeting.id, recordingId: recording.id });
      window.open(url, '_blank', 'noopener');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The recording could not be opened.');
    } finally {
      setOpening('');
    }
  };

  if (!rows) return <div className="flown-meeting-history"><div className="flown-meetings-loading is-small" aria-label="Loading attendance" /></div>;

  return (
    <div className="flown-meeting-history">
      <section aria-label="Attendance">
        <h4>Attendance</h4>
        {people.length === 0 ? <p className="flown-hint">Nobody joined this meeting.</p> : (
          <table className="flown-attendance">
            <thead><tr><th scope="col">Name</th><th scope="col">Joined</th><th scope="col">Time in meeting</th></tr></thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.key}>
                  <td>{person.name}<small>{person.role === 'host' ? 'Host' : person.role === 'guest' ? person.email || 'Guest' : 'Teammate'}</small></td>
                  <td>{person.firstJoined.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                  <td>{person.minutes < 1 ? 'Under a minute' : `${Math.round(person.minutes)} min`}{person.visits > 1 ? ` over ${person.visits} visits` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {recordings.length > 0 && (
        <section aria-label="Recordings">
          <h4>Recordings</h4>
          <ul className="flown-recordings">
            {recordings.map((recording) => (
              <li key={recording.id}>
                <span>
                  {new Date(recording.started_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  {recording.duration_seconds ? ` · ${Math.max(1, Math.round(recording.duration_seconds / 60))} min` : ''}
                </span>
                {recording.status === 'ready' ? (
                  <button type="button" className="flown-text-button" onClick={() => void play(recording)} disabled={opening === recording.id}><Play aria-hidden="true" /> {opening === recording.id ? 'Opening…' : 'Watch'}</button>
                ) : <span className="flown-hint">{recording.status === 'failed' ? 'Recording failed' : 'Processing'}</span>}
              </li>
            ))}
          </ul>
          {error && <p className="flown-meetings-error" role="alert">{error}</p>}
        </section>
      )}
      {notes.trim() && (
        <section aria-label="Notes">
          <h4>Notes</h4>
          <p className="flown-meeting-notes-text">{notes}</p>
        </section>
      )}
    </div>
  );
};

const NotesList: React.FC<{ meetings: Meeting[] }> = ({ meetings }) => {
  const [notes, setNotes] = useState<{ meeting_id: string; body: string; updated_at: string }[] | null>(null);
  useEffect(() => {
    let active = true;
    void supabase.from('meeting_notes').select('meeting_id, body, updated_at').order('updated_at', { ascending: false }).then(({ data }) => {
      if (active) setNotes(((data ?? []) as { meeting_id: string; body: string; updated_at: string }[]).filter((item) => item.body.trim()));
    });
    return () => { active = false; };
  }, []);
  const byId = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  if (!notes) return <div className="flown-meetings-loading" aria-label="Loading notes" />;
  if (!notes.length) {
    return (
      <div className="flown-meetings-welcome">
        <span className="flown-meetings-icon"><Sparkles aria-hidden="true" strokeWidth={1.75} /></span>
        <h2>No meeting notes yet</h2>
        <p>Open Notes during a meeting to write them with your team. They are saved with the meeting and appear here.</p>
      </div>
    );
  }
  return (
    <ul className="flown-notes-list">
      {notes.map((item) => {
        const meeting = byId.get(item.meeting_id);
        return (
          <li key={item.meeting_id}>
            <h3>{meeting?.topic ?? 'Meeting'}</h3>
            <p className="flown-hint">Updated {new Date(item.updated_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
            <p className="flown-meeting-notes-text">{item.body}</p>
          </li>
        );
      })}
    </ul>
  );
};

const Switch: React.FC<{ checked: boolean; onChange: (value: boolean) => void; label: string; id: string }> = ({ checked, onChange, label, id }) => (
  <button type="button" role="switch" id={id} aria-checked={checked} aria-label={label} className="flown-switch" onClick={() => onChange(!checked)}>
    <span />
  </button>
);

const Segmented: React.FC<{ value: boolean; onChange: (value: boolean) => void; label: string }> = ({ value, onChange, label }) => (
  <div className="flown-segmented" role="radiogroup" aria-label={label}>
    {[true, false].map((option) => (
      <button key={String(option)} type="button" role="radio" aria-checked={value === option} onClick={() => onChange(option)}>
        {option ? 'On' : 'Off'}
      </button>
    ))}
  </div>
);

const ScheduleMeeting: React.FC<{ users: User[]; onCancel: () => void; onScheduled: (meeting: Meeting, joinNow: boolean) => void }> = ({ users, onCancel, onScheduled }) => {
  const { currentUser, createCalendarEvent, deleteCalendarEvent } = useWorkspace();
  const [timeZone, setTimeZone] = useState(browserZone);
  const initial = useMemo(() => defaultStart(browserZone()), []);
  const [topic, setTopic] = useState('');
  const [startNow, setStartNow] = useState(false);
  const [date, setDate] = useState(initial.date);
  const [clock, setClock] = useState(initial.clock);
  const [meridiem, setMeridiem] = useState<'AM' | 'PM'>(initial.meridiem);
  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(30);
  const [recurring, setRecurring] = useState(false);
  const [recurrence, setRecurrence] = useState<Exclude<MeetingRecurrence, 'none'>>('weekly');
  const [occurrences, setOccurrences] = useState(4);
  const [invitees, setInvitees] = useState<User[]>([]);
  const [query, setQuery] = useState('');
  const [emails, setEmails] = useState('');
  const [usePasscode, setUsePasscode] = useState(true);
  const [passcode, setPasscode] = useState(generatePasscode);
  const [aiNotes, setAiNotes] = useState(true);
  const [summaryTo, setSummaryTo] = useState<SummaryAudience>('host');
  const [actionItems, setActionItems] = useState(true);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [hostVideo, setHostVideo] = useState(true);
  const [participantVideo, setParticipantVideo] = useState(true);
  const [waitingRoom, setWaitingRoom] = useState(true);
  const [joinCode] = useState(generateJoinCode);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const topicRef = useRef<HTMLInputElement>(null);

  useEffect(() => { topicRef.current?.focus(); }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return users
      .filter((user) => !invitees.some((item) => item.id === user.id))
      .filter((user) => user.name.toLowerCase().includes(q) || user.email.toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, users, invitees]);

  const addInvitee = (user: User) => { setInvitees((list) => [...list, user]); setQuery(''); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const duration = hours * 60 + minutes;
    const guestList = parseEmails(emails);
    if (!topic.trim()) { setError('Add a topic.'); topicRef.current?.focus(); return; }
    if (duration < 5) { setError('Set a duration of at least 5 minutes.'); return; }
    if (guestList.invalid.length) { setError(`Check these emails: ${guestList.invalid.join(', ')}`); return; }
    if (1 + invitees.length + guestList.valid.length > MAX_MEETING_PEOPLE) { setError(`A meeting can have up to ${MAX_MEETING_PEOPLE} people, including you.`); return; }
    if (usePasscode && !/^[A-Za-z0-9]{4,10}$/.test(passcode)) { setError('The passcode must be 4 to 10 letters or numbers.'); return; }

    const start = startNow ? new Date(Math.floor(Date.now() / 60_000) * 60_000) : zonedTimeToUtc(date, to24(clock, meridiem), timeZone);
    if (!startNow && start.getTime() < Date.now() - 60_000) { setError('That time has passed. Pick a later time or start now.'); return; }
    const rule: MeetingRecurrence = recurring && !startNow ? recurrence : 'none';
    const count = rule === 'none' ? 1 : occurrences;
    const starts = occurrenceStarts(start, timeZone, rule, count);
    const end = new Date(starts[starts.length - 1].getTime() + duration * 60_000);

    // The calendar keeps local wall-clock times, so the event is written in this browser's time.
    const localStart = wallClock(start, browserZone());
    const localEnd = wallClock(new Date(start.getTime() + duration * 60_000), browserZone());
    const [y, m, d] = localStart.date.split('-').map(Number);

    setSaving(true);
    let created: { id: string }[] = [];
    try {
      created = await createCalendarEvent({
        title: topic.trim(),
        description: `Flown meeting. Join: ${meetingJoinUrl(joinCode)}`,
        date: localStart.date,
        startTime: localStart.time,
        endTime: localEnd.date === localStart.date ? localEnd.time : '23:59',
        scope: 'invited',
        category: 'community',
        location: meetingJoinUrl(joinCode),
        attendees: invitees.map((user) => user.id),
        isCall: true,
      }, rule === 'none' ? undefined : { days: recurrenceDays(rule, new Date(y, m - 1, d).getDay()), count });
      const { data, error: insertError } = await supabase.from('meetings').insert({
        topic: topic.trim(),
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        duration_minutes: duration,
        time_zone: timeZone,
        recurrence: rule,
        occurrences: count,
        host_id: currentUser.id,
        invitee_ids: invitees.map((user) => user.id),
        invitee_emails: guestList.valid,
        passcode: usePasscode ? passcode : null,
        ai_notes: aiNotes,
        ai_summary_to: summaryTo,
        ai_action_items: aiNotes && actionItems,
        chat_enabled: chatEnabled,
        host_video: hostVideo,
        participant_video: participantVideo,
        calendar_event_ids: created.map((item) => item.id),
        join_code: joinCode,
        waiting_room: waitingRoom,
      }).select('*').single();
      if (insertError || !data) throw new Error(insertError?.message ?? 'No meeting returned');
      onScheduled(fromRow(data as MeetingRow), startNow);
    } catch (failure) {
      created.forEach((item) => deleteCalendarEvent(item.id));
      setError(failure instanceof Error && failure.message.startsWith('The event') ? failure.message : 'The meeting could not be scheduled. Try again.');
      setSaving(false);
    }
  };

  return (
    <form className="flown-schedule" onSubmit={(event) => void submit(event)} noValidate>
      <div className="flown-schedule-head">
        <h2>Schedule a meeting</h2>
        <button type="button" className="flown-icon-button" onClick={onCancel} aria-label="Close"><X aria-hidden="true" /></button>
      </div>

      <div className="flown-field">
        <label htmlFor="meeting-topic">Topic</label>
        <div className="flown-field-control">
          <input ref={topicRef} id="meeting-topic" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="What is this meeting about?" maxLength={200} />
        </div>
      </div>

      <div className="flown-field">
        <span className="flown-field-label" id="meeting-when">When</span>
        <div className="flown-field-control" role="group" aria-labelledby="meeting-when">
          {startNow ? (
            <div className="flown-row">
              <p className="flown-now"><Zap aria-hidden="true" /> Starts as soon as you confirm</p>
              <button type="button" className="flown-text-button" onClick={() => setStartNow(false)}>Pick a time instead</button>
            </div>
          ) : (
            <>
              <div className="flown-row">
                <input type="date" aria-label="Date" value={date} min={wallClock(new Date(), timeZone).date} onChange={(event) => setDate(event.target.value)} />
                <select aria-label="Time" value={clock} onChange={(event) => setClock(event.target.value)}>
                  {CLOCK_TIMES.map((time) => <option key={time} value={time}>{time}</option>)}
                </select>
                <select aria-label="AM or PM" value={meridiem} onChange={(event) => setMeridiem(event.target.value as 'AM' | 'PM')}>
                  <option>AM</option>
                  <option>PM</option>
                </select>
                <span className="flown-or">or</span>
                <button type="button" className="flown-secondary" onClick={() => { setStartNow(true); setRecurring(false); }}><Zap aria-hidden="true" /> Start now</button>
              </div>
              <div className="flown-booking">
                <label className="flown-check is-disabled">
                  <input type="checkbox" disabled /> Let your invitee pick a time instead
                </label>
                <button type="button" className="flown-text-button" disabled aria-describedby="booking-soon"><Link2 aria-hidden="true" /> Share booking link</button>
                <span id="booking-soon" className="flown-hint">Coming soon</span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="flown-field">
        <span className="flown-field-label" id="meeting-duration">Duration</span>
        <div className="flown-field-control">
          <div className="flown-row" role="group" aria-labelledby="meeting-duration">
            <select aria-label="Hours" value={hours} onChange={(event) => setHours(Number(event.target.value))}>
              {Array.from({ length: 9 }, (_, value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <span className="flown-unit">hr</span>
            <select aria-label="Minutes" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
              {[0, 15, 30, 45].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <span className="flown-unit">min</span>
          </div>
        </div>
      </div>

      <div className="flown-field">
        <label htmlFor="meeting-zone">Time zone</label>
        <div className="flown-field-control">
          <select id="meeting-zone" className="flown-wide" value={timeZone} onChange={(event) => setTimeZone(event.target.value)}>
            {timeZones.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')} ({zoneName(zone)})</option>)}
          </select>
        </div>
      </div>

      {!startNow && (
        <div className="flown-field">
          <label htmlFor="meeting-recurring">Recurring</label>
          <div className="flown-field-control">
            <div className="flown-row">
              <Switch id="meeting-recurring" checked={recurring} onChange={setRecurring} label="Recurring meeting" />
              {recurring && (
                <>
                  <select aria-label="Repeat" value={recurrence} onChange={(event) => setRecurrence(event.target.value as Exclude<MeetingRecurrence, 'none'>)}>
                    {(['daily', 'weekdays', 'weekly'] as const).map((rule) => <option key={rule} value={rule}>{RECURRENCE_LABELS[rule]}</option>)}
                  </select>
                  <span className="flown-unit">ends after</span>
                  <input type="number" aria-label="Number of meetings" className="flown-narrow" min={2} max={60} value={occurrences} onChange={(event) => setOccurrences(Math.min(60, Math.max(2, Number(event.target.value) || 2)))} />
                  <span className="flown-unit">meetings</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="flown-field">
        <label htmlFor="meeting-invitees">Invitees</label>
        <div className="flown-field-control">
          {invitees.length > 0 && (
            <ul className="flown-chips" aria-label="Invited people">
              {invitees.map((user) => (
                <li key={user.id}>
                  <img src={user.avatar} alt="" />
                  {user.name}
                  <button type="button" aria-label={`Remove ${user.name}`} onClick={() => setInvitees((list) => list.filter((item) => item.id !== user.id))}><X aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flown-combo">
            <input
              id="meeting-invitees"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && matches[0]) { event.preventDefault(); addInvitee(matches[0]); } }}
              placeholder="Add people from Flown"
              autoComplete="off"
              role="combobox"
              aria-expanded={matches.length > 0}
              aria-controls="meeting-invitee-options"
            />
            {matches.length > 0 && (
              <ul id="meeting-invitee-options" role="listbox" className="flown-options">
                {matches.map((user) => (
                  <li key={user.id} role="option" aria-selected={false}>
                    <button type="button" onClick={() => addInvitee(user)}>
                      <img src={user.avatar} alt="" />
                      <span>{user.name}<small>{user.email}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <input
            aria-label="Guest emails"
            aria-describedby="meeting-guest-hint"
            className="flown-guests"
            value={emails}
            onChange={(event) => setEmails(event.target.value)}
            placeholder="Guest emails, separated by commas"
            inputMode="email"
          />
          <p id="meeting-guest-hint" className="flown-hint">Anyone you send the link to can join from their browser. Up to {MAX_MEETING_PEOPLE} people, including you.</p>
          <div className="flown-link-row">
            <span>{meetingJoinUrl(joinCode)}</span>
            <button type="button" className="flown-text-button" onClick={() => void navigator.clipboard?.writeText(meetingJoinUrl(joinCode)).catch(() => undefined)}><Copy aria-hidden="true" /> Copy link</button>
          </div>
        </div>
      </div>

      <div className="flown-field">
        <label htmlFor="meeting-waiting">Waiting room</label>
        <div className="flown-field-control">
          <div className="flown-row">
            <Switch id="meeting-waiting" checked={waitingRoom} onChange={setWaitingRoom} label="Waiting room" />
            <span className="flown-hint">{waitingRoom ? 'People you did not invite wait until you let them in.' : 'Anyone with the link joins straight away.'}</span>
          </div>
        </div>
      </div>

      <div className="flown-field">
        <label htmlFor="meeting-passcode-on">Passcode</label>
        <div className="flown-field-control">
          <div className="flown-row">
            <Switch id="meeting-passcode-on" checked={usePasscode} onChange={setUsePasscode} label="Require a passcode" />
            {usePasscode && (
              <>
                <input aria-label="Passcode" className="flown-code" value={passcode} onChange={(event) => setPasscode(event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 10))} />
                <button type="button" className="flown-text-button" onClick={() => setPasscode(generatePasscode())}><KeyRound aria-hidden="true" /> New code</button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flown-field">
        <label htmlFor="meeting-ai">Flown AI notes</label>
        <div className="flown-field-control">
          <div className="flown-row">
            <Switch id="meeting-ai" checked={aiNotes} onChange={setAiNotes} label="Flown AI notes" />
            <span className="flown-hint">Writes a summary and action items after the meeting.</span>
          </div>
          {aiNotes && (
            <div className="flown-suboptions">
              <div className="flown-row" role="radiogroup" aria-label="Send the summary to">
                <span className="flown-unit">Send the summary to</span>
                <div className="flown-segmented">
                  {([['host', 'Only me'], ['everyone', 'Everyone invited']] as const).map(([value, label]) => (
                    <button key={value} type="button" role="radio" aria-checked={summaryTo === value} onClick={() => setSummaryTo(value)}>{label}</button>
                  ))}
                </div>
              </div>
              <label className="flown-check">
                <input type="checkbox" checked={actionItems} onChange={(event) => setActionItems(event.target.checked)} />
                Suggest tasks from action items (you approve each one)
              </label>
            </div>
          )}
        </div>
      </div>

      <div className="flown-field">
        <label htmlFor="meeting-chat">Meeting chat</label>
        <div className="flown-field-control">
          <div className="flown-row">
            <Switch id="meeting-chat" checked={chatEnabled} onChange={setChatEnabled} label="Meeting chat" />
            <span className="flown-hint">{chatEnabled ? 'People can message during the meeting.' : 'Chat is off for this meeting.'}</span>
          </div>
        </div>
      </div>

      <div className="flown-field">
        <span className="flown-field-label">Video</span>
        <div className="flown-field-control">
          <div className="flown-video">
            <div className="flown-row"><span className="flown-unit">Host</span><Segmented value={hostVideo} onChange={setHostVideo} label="Host video" /></div>
            <div className="flown-row"><span className="flown-unit">Participants</span><Segmented value={participantVideo} onChange={setParticipantVideo} label="Participant video" /></div>
          </div>
        </div>
      </div>

      {error && <p className="flown-meetings-error" role="alert">{error}</p>}

      <div className="flown-schedule-foot">
        <button type="button" className="flown-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="flown-meetings-primary" disabled={saving} aria-busy={saving}>
          {saving ? (startNow ? 'Starting…' : 'Scheduling…') : startNow ? 'Start meeting' : 'Confirm'}
        </button>
      </div>
    </form>
  );
};
