import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  MapPin,
  Trash2,
  Video,
  X,
  Users,
  Repeat,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { navigate } from '../../lib/navigate';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { legalCalendarEntries, makeCalendarEntries, taskCalendarEntries, type CalendarEntry, type LegalDeadline, type MakeDeadline, type TaskDeadline } from './taskEvents';
import './calendar.css';

const toLocalDateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Compact time for month chips: 9a, 2:30p. */
const shortTime = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'a' : 'p'}`;
};

const EVERYONE_COLOR = '#2563EB';
const PERSONAL_COLOR = '#8B5CF6';
const MEETING_COLOR = '#0EA5E9';
const LEGAL_COLOR = '#B45309';
const eventGroup = (evt: CalendarEntry) => evt.makeHref ? { key: 'make', label: 'Make deadline', color: '#2563EB' } : evt.legalHref ? { key: 'legal', label: 'Legal deadline', color: LEGAL_COLOR } : evt.taskId ? { key: 'task', label: 'Task due', color: EVERYONE_COLOR } : evt.scope === 'personal'
  ? { key: 'personal', label: 'Only me', color: PERSONAL_COLOR }
  : evt.scope === 'invited' ? { key: 'meeting', label: 'Meeting', color: MEETING_COLOR }
  : { key: 'everyone', label: 'Everyone', color: EVERYONE_COLOR };

export const CalendarView: React.FC = () => {
  const {
    calendarEvents,
    deleteCalendarEvent,
    setIsAddEventOpen,
    startCall,
    currentUser,
    users,
  } = useWorkspace();

  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [selectedEvent, setSelectedEvent] = useState<CalendarEntry | null>(null);
  const [taskEvents, setTaskEvents] = useState<CalendarEntry[]>([]);
  const [taskError, setTaskError] = useState('');
  const generation = useRef(0);
  const loadTasks = useCallback(async () => {
    const run = ++generation.current;
    try {
      const tasks: TaskDeadline[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('program_tasks')
          .select('id,title,due_date,notes,assigned_ids,assignee_id')
          .not('due_date', 'is', null).order('id').range(offset, offset + 499);
        if (error) throw error;
        tasks.push(...(data || []) as TaskDeadline[]);
        if (!data || data.length < 500) break;
      }
      if (run !== generation.current) return;
      setTaskEvents(taskCalendarEntries(tasks));
      setTaskError('');
    } catch (error) {
      if (run === generation.current) setTaskError(`Task deadlines could not be loaded. ${userFacingError(error)}`);
    }
  }, []);
  useLiveRefresh(loadTasks, ['program_tasks']);
  useEffect(() => () => { generation.current++; }, []);
  const [legalEvents, setLegalEvents] = useState<CalendarEntry[]>([]);
  const loadLegal = useCallback(async () => {
    const { data, error } = await supabase.from('legal_deadlines').select('id,title,kind,due_on,owner_id,notes').eq('status', 'open').order('due_on').limit(1000);
    // Legal deadlines are an optional layer; people without Legal access simply see none.
    setLegalEvents(error ? [] : legalCalendarEntries((data || []) as LegalDeadline[]));
  }, []);
  useLiveRefresh(loadLegal, ['legal_deadlines']);
  const [makeEvents, setMakeEvents] = useState<CalendarEntry[]>([]);
  const loadMake = useCallback(async () => {
    const { data,error } = await supabase.from('make_calendar_deadlines').select('id,title,section,due_date,owner_id').order('due_date').limit(1000);
    if (error) {
      if (error.code !== 'PGRST205' && error.code !== '42P01') console.error('Make calendar deadlines could not be loaded:', error);
      setMakeEvents([]);
      return;
    }
    setMakeEvents(makeCalendarEntries((data ?? []) as MakeDeadline[]));
  }, []);
  useLiveRefresh(loadMake, ['make_jobs','make_work_orders','make_tests','make_test_results','make_maintenance','make_machines']);
  useEffect(() => {
    setSelectedEvent((event) => event?.taskId ? taskEvents.find((task) => task.id === event.id) || null
      : event?.legalHref ? legalEvents.find((item) => item.id === event.id) || null
        : event?.makeHref ? makeEvents.find((item) => item.id === event.id) || null : event);
  }, [taskEvents, legalEvents, makeEvents]);
  const [search] = useState('');

  const formatTime = (time: string) => {
    const [hours, minutes] = time.split(':').map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time;
    const date = new Date();
    date.setHours(hours, minutes, 0, 0);
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };

  // Format today's date string YYYY-MM-DD
  const todayStr = toLocalDateStr(new Date());

  // Filter events
  const filteredEvents = [...calendarEvents, ...taskEvents, ...legalEvents, ...makeEvents].filter((evt) => {
    const matchesSearch =
      evt.title.toLowerCase().includes(search.toLowerCase()) ||
      (evt.description && evt.description.toLowerCase().includes(search.toLowerCase()));

    return matchesSearch;
  });
  const nowDate = new Date();
  const nowTimeStr = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
  const upcomingEvents = filteredEvents
    .filter((evt) => evt.date > todayStr || (evt.date === todayStr && (evt.endTime || evt.startTime) >= nowTimeStr))
    .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const prevPeriod = () => {
    const next = new Date(currentDate);
    if (viewMode === 'month') next.setMonth(next.getMonth() - 1);
    else if (viewMode === 'week') next.setDate(next.getDate() - 7);
    else next.setDate(next.getDate() - 1);
    setCurrentDate(next);
  };

  const nextPeriod = () => {
    const next = new Date(currentDate);
    if (viewMode === 'month') next.setMonth(next.getMonth() + 1);
    else if (viewMode === 'week') next.setDate(next.getDate() + 7);
    else next.setDate(next.getDate() + 1);
    setCurrentDate(next);
  };

  const goToday = () => {
    setCurrentDate(new Date());
  };

  const eventTime = (event: CalendarEntry) => event.isAllDay ? 'All day' : `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`;

  // Month Grid
  const renderMonthGrid = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDay = new Date(year, month, 1);
    let startingDay = firstDay.getDay() - 1;
    if (startingDay === -1) startingDay = 6;

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const cells: { day: number; isCurrentMonth: boolean; dateStr: string }[] = [];

    // Prev month days
    for (let i = startingDay - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const prevMonth = month === 0 ? 12 : month;
      const prevYear = month === 0 ? year - 1 : year;
      const dateStr = `${prevYear}-${prevMonth.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
      cells.push({ day: d, isCurrentMonth: false, dateStr });
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = `${year}-${(month + 1).toString().padStart(2, '0')}-${i.toString().padStart(2, '0')}`;
      cells.push({ day: i, isCurrentMonth: true, dateStr });
    }

    // Next month days
    const totalRemaining = Math.ceil(cells.length / 7) * 7 - cells.length;
    for (let i = 1; i <= totalRemaining; i++) {
      const nextMonth = month + 2 > 12 ? 1 : month + 2;
      const nextYear = month + 2 > 12 ? year + 1 : year;
      const dateStr = `${nextYear}-${nextMonth.toString().padStart(2, '0')}-${i.toString().padStart(2, '0')}`;
      cells.push({ day: i, isCurrentMonth: false, dateStr });
    }

    return (
      <div className="flown-cal-surface flown-cal-month">
        <div className="flown-cal-weekdays" aria-hidden="true">
          {daysOfWeek.map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="flown-cal-cells">
        {cells.map((cell, idx) => {
          const dayEvents = filteredEvents.filter((e) => e.date === cell.dateStr);
          const isToday = cell.dateStr === todayStr;

          return (
            <div
              key={idx}
              className={`flown-cal-cell${isToday ? ' is-today' : ''}${cell.isCurrentMonth ? '' : ' is-outside'}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="flown-cal-date">{cell.day}</span>
              </div>

              {/* Event chips */}
              <div className="flown-cal-chips">
                {dayEvents.slice(0, 2).map((evt) => {
                  const group = eventGroup(evt);
                  return (
                    <button
                      type="button"
                      key={evt.id}
                      onClick={() => setSelectedEvent(evt)}
                      style={{ '--event-color': group.color } as React.CSSProperties}
                      className="flown-cal-chip"
                    >
                      <span className="flown-cal-dot" />
                      {!evt.isAllDay && <span className="flown-cal-chip-time">{shortTime(evt.startTime)}</span>}
                      <span className="flown-cal-chip-title">{evt.title}</span>
                    </button>
                  );
                })}
                {dayEvents.length > 2 && (
                  <button type="button" onClick={() => { setCurrentDate(new Date(`${cell.dateStr}T12:00:00`)); setViewMode('day'); }} className="flown-cal-more">
                    + {dayEvents.length - 2} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
        </div>
      </div>
    );
  };

  // Week View
  const renderWeekView = () => {
    const hours = Array.from({ length: 16 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);
    const curr = new Date(currentDate);
    const dayOfWeek = curr.getDay() || 7; // 1 = Monday
    curr.setDate(curr.getDate() - dayOfWeek + 1);

    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(curr);
      d.setDate(curr.getDate() + i);
      return {
        name: daysOfWeek[i],
        date: toLocalDateStr(d),
      };
    });

    return (
      <div className="flown-cal-surface flown-cal-week">
        <div className="flown-cal-weekhead">
          <div className="text-center text-slate-400">Time</div>
          {weekDays.map((d, i) => (
            <div key={i} className="text-center">
              <span>{d.name}</span>
              <span className="ml-1 text-xs text-slate-400 font-normal">{d.date.slice(8)}</span>
            </div>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-8 border-b border-slate-100">
            <div className="p-2 text-xs text-slate-500">All day</div>
            {weekDays.map((day) => <div key={day.date} className="space-y-1 border-r border-slate-100 p-1">
              {filteredEvents.filter((event) => event.date === day.date && event.isAllDay).map((event) => <button type="button" key={event.id} onClick={() => setSelectedEvent(event)} className="w-full rounded-lg bg-brand-50 p-2 text-left text-xs font-semibold text-slate-800">{event.title}</button>)}
            </div>)}
          </div>
          {hours.map((hr, idx) => (
            <div key={idx} className="grid grid-cols-8 min-h-[58px] border-b border-slate-100">
              <div className="text-center text-xs text-slate-400 font-semibold py-2 border-r border-slate-100">
                {formatTime(hr)}
              </div>
              {weekDays.map((day, dIdx) => {
                const hourEvents = filteredEvents.filter(
                  (e) => e.date === day.date && !e.isAllDay && e.startTime.startsWith(hr.slice(0, 2))
                );

                return (
                  <div key={dIdx} className="p-1 border-r border-slate-100 relative hover:bg-slate-50/50">
                    {hourEvents.map((evt) => {
                      const group = eventGroup(evt);
                      return (
                        <button
                          type="button"
                          key={evt.id}
                          onClick={() => setSelectedEvent(evt)}
                          style={{ '--event-color': group.color } as React.CSSProperties}
                          className="flown-cal-block"
                        >
                          <p className="truncate font-bold">{evt.title}</p>
                          <p className="text-xs opacity-75">{eventTime(evt)}</p>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Day View
  const renderDayView = () => {
    const selectedDateStr = toLocalDateStr(currentDate);
    const todayEvents = filteredEvents.filter((e) => e.date === selectedDateStr);

    return (
      <div className="flown-cal-surface flown-cal-day">
        <div className="flown-cal-dayhead">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {currentDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </h3>
            <p>{todayEvents.length} {todayEvents.length === 1 ? 'event' : 'events'}</p>
          </div>
          <button
            onClick={() => setIsAddEventOpen(true)}
            className="flown-cal-ghost"
          >
            <Plus className="w-4 h-4" /> Add event
          </button>
        </div>

        {todayEvents.length === 0 ? (
          <div className="flown-cal-empty">
            <div className="flown-cal-empty-icon">
              <CalendarIcon className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">No events for this date</h4>
            <button
              onClick={() => setIsAddEventOpen(true)}
              className="flown-cal-primary"
            >
              <Plus className="w-4 h-4" /> Add event
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {todayEvents.map((evt) => {
              const group = eventGroup(evt);
              return (
                <div
                  key={evt.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedEvent(evt)}
                  onKeyDown={(e) => { if (e.key === 'Enter') setSelectedEvent(evt); }}
                  style={{ '--event-color': group.color } as React.CSSProperties}
                  className="flown-cal-dayitem"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="flown-cal-tag">{group.label}</span>
                      <span className="text-xs font-bold text-slate-500">{eventTime(evt)}</span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">{evt.title}</h4>
                    {evt.description && <p className="text-xs text-slate-600 line-clamp-2">{evt.description}</p>}
                    {evt.location && (
                      <p className="text-xs text-slate-500 flex items-center gap-1 pt-1"><MapPin className="w-3.5 h-3.5 text-brand-600" /> {evt.location}</p>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-brand-600">Details</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const views = [['month', 'Month'], ['week', 'Week'], ['day', 'Day']] as const;
  return (
    <div className="flown-calendar">
      <aside className="flown-cal-side" aria-labelledby="calendar-upcoming">
        <h2 id="calendar-upcoming">Upcoming</h2>
        {upcomingEvents.length === 0 ? (
          <div className="flown-cal-side-empty">
            <p>Nothing scheduled.</p>
            <button type="button" onClick={() => setIsAddEventOpen(true)} className="flown-cal-link">
              <Plus className="w-4 h-4" /> Add event
            </button>
          </div>
        ) : (
          <ul className="flown-cal-upcoming">
            {upcomingEvents.slice(0, 6).map((evt) => {
              const group = eventGroup(evt);
              return (
                <li key={evt.id}>
                  <button type="button" onClick={() => setSelectedEvent(evt)} style={{ '--event-color': group.color } as React.CSSProperties}>
                    <span className="flown-cal-dot" />
                    <span className="flown-cal-upcoming-text">
                      <strong>{evt.title}</strong>
                      <span>
                        {new Date(`${evt.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                        {' · '}{evt.isAllDay ? 'All day' : formatTime(evt.startTime)}
                      </span>
                      <span className="flown-cal-upcoming-group">{group.label}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="flown-cal-main" aria-labelledby="calendar-title">
        {taskError && <p role="alert" className="flown-cal-error">{taskError} <button type="button" onClick={() => void loadTasks()} className="underline">Retry</button></p>}
        <div data-onboarding-target="calendar-controls" className="flown-cal-toolbar">
          <div className="flown-cal-title">
            <h1 id="calendar-title">{monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}</h1>
            <div className="flown-cal-nav">
              <button type="button" onClick={prevPeriod} title="Previous" aria-label="Previous"><ChevronLeft className="w-4 h-4" /></button>
              <button type="button" onClick={goToday} className="flown-cal-today-button">Today</button>
              <button type="button" onClick={nextPeriod} title="Next" aria-label="Next"><ChevronRight className="w-4 h-4" /></button>
            </div>
          </div>

          <div className="flown-cal-actions">
            <div className="flown-cal-views" role="group" aria-label="Calendar view">
              {views.map(([mode, label]) => (
                <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)}>{label}</button>
              ))}
            </div>
            <button type="button" onClick={() => setIsAddEventOpen(true)} className="flown-cal-primary">
              <Plus className="w-4 h-4" /> Add event
            </button>
          </div>
        </div>

        <div className={viewMode === 'day' ? 'flown-cal-stage' : 'flown-cal-stage is-scroll'}>
          {viewMode === 'month' && renderMonthGrid()}
          {viewMode === 'week' && renderWeekView()}
          {viewMode === 'day' && renderDayView()}
        </div>
      </section>

      {selectedEvent && (() => {
        const evt = selectedEvent;
        const group = eventGroup(evt);
        const creator = users.find((user) => user.id === evt.createdBy);
        const attendees = (evt.attendees || []).map((id) => users.find((user) => user.id === id)).filter(Boolean);
        const canDelete = !evt.taskId && !evt.legalHref && !evt.makeHref && (evt.createdBy === currentUser.id || currentUser.systemRole === 'admin');
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-2 backdrop-blur-sm md:p-4" onClick={() => setSelectedEvent(null)}>
            <div role="dialog" aria-label="Event details" onClick={(e) => e.stopPropagation()} className="max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-200/80 bg-white shadow-2xl">
              <div className="h-2 rounded-t-3xl" style={{ backgroundColor: group.color }} />
              <div className="space-y-4 p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-bold uppercase tracking-wider" style={{ color: group.color }}>{group.label}</span>
                    <h3 className="mt-1 text-lg font-bold text-slate-900">{evt.title}</h3>
                  </div>
                  <button type="button" onClick={() => setSelectedEvent(null)} aria-label="Close" className="-m-1.5 rounded-full p-2.5 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
                </div>
                <dl className="space-y-2.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2"><Clock className="h-4 w-4 text-brand-600" />{new Date(`${evt.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {eventTime(evt)}</div>
                  {evt.location && <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-brand-600" />{evt.location}</div>}
                  {evt.isCall && <div className="flex items-center gap-2"><Video className="h-4 w-4 text-brand-600" />Scheduled as a call</div>}
                  {evt.recurrenceId && <div className="flex items-center gap-2"><Repeat className="h-4 w-4 text-brand-600" />Part of a recurring series</div>}
                  <div className="flex items-center gap-2"><Users className="h-4 w-4 text-brand-600" />{evt.scope === 'personal' ? 'Only you' : evt.scope === 'invited' ? 'Invited people only' : 'Shared with everyone'}</div>
                  {creator && <div className="text-slate-500">Created by {creator.name}</div>}
                </dl>
                {evt.description && <p className="whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-xs text-slate-700">{evt.description}</p>}
                {attendees.length > 0 && evt.scope !== 'personal' && (
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-slate-700">{evt.taskId ? 'Assigned' : evt.legalHref || evt.makeHref ? 'Responsible' : 'Invited'} ({attendees.length})</p>
                    <div className="flex flex-wrap gap-1.5">
                      {attendees.map((user) => user && <span key={user.id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 py-0.5 pl-0.5 pr-2 text-xs text-slate-700"><img src={user.avatar} alt="" className="h-5 w-5 rounded-full object-cover" />{user.name}</span>)}
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  {evt.taskId && <button type="button" onClick={() => navigate(`/programs/task/${evt.taskId}`)} className="workspace-control bg-brand-600 px-4 text-sm font-semibold text-white">Open task</button>}
                  {evt.legalHref && <button type="button" onClick={() => navigate(evt.legalHref!)} className="workspace-control bg-brand-600 px-4 text-sm font-semibold text-white">Open in Legal</button>}
                  {evt.makeHref && <button type="button" onClick={() => navigate(evt.makeHref!)} className="workspace-control bg-brand-600 px-4 text-sm font-semibold text-white">Open in Make</button>}
                  {canDelete ? (
                    <button type="button" onClick={() => { void deleteCalendarEvent(evt.id); setSelectedEvent(null); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 md:min-h-0 md:py-2"><Trash2 className="h-4 w-4" />Delete</button>
                  ) : <span />}
                  {evt.isCall && (
                    <button type="button" onClick={() => { void startCall('video', undefined, evt.attendees); setSelectedEvent(null); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-700 md:min-h-0 md:py-2"><Video className="h-4 w-4" />Start call</button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
