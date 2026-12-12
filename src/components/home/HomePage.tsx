import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, CheckCircle2, Clock3, Eye, EyeOff, GripVertical, History, Settings2, Target, Flag, AlertTriangle, Inbox } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { EmptyState, Skeleton } from '../common/Feedback';
import { parseTaskDate } from '../programs/taskFields';
import { useActiveTicketCount } from '../../lib/useActiveTicketCount';
import { buildAttention, type AttentionItem, type AttentionSources, type AttentionTone } from './needsAttention';

type MyTask = { id: string; title: string; status: string; priority: string; due_date: string | null; source: 'program' | 'operations' };
type Activity = { id: string; entity_type: string; entity_id: string; action: string; detail: string | null; created_by: string | null; created_at: string; name?: string; path?: string };
const ACTIVITY_SOURCES: Record<string, { table: string; column: string; label: (row: Record<string, unknown>) => string; path: (id: string, row: Record<string, unknown>) => string }> = {
  task: { table: 'program_tasks', column: 'id,title', label: (row) => String(row.title || 'Task'), path: (id) => `/programs/task/${id}` },
  grant: { table: 'grants', column: 'id,name', label: (row) => String(row.name || 'Grant'), path: (id) => `/company/grants/${id}` },
  project: { table: 'eng_projects', column: 'id,name,discipline', label: (row) => String(row.name || 'Project'), path: (id, row) => `/engineering/${String(row.discipline || 'software')}/${id}` },
  ticket: { table: 'support_tickets', column: 'id,subject,ticket_number', label: (row) => `FL-${row.ticket_number ?? '?'} ${String(row.subject || 'Ticket')}`, path: (id) => `/help?ticket=${id}` },
};
const withActivityNames = async (items: Activity[]): Promise<Activity[]> => {
  const names = new Map<string, { name: string; path: string }>();
  await Promise.all(Object.entries(ACTIVITY_SOURCES).map(async ([type, source]) => {
    const ids = [...new Set(items.filter((item) => item.entity_type === type).map((item) => item.entity_id))];
    if (!ids.length) return;
    const { data, error } = await supabase.from(source.table).select(source.column).eq('is_test', false).in('id', ids);
    if (error) throw new Error(`${type} activity could not be loaded: ${error.message}`);
    ((data || []) as unknown as Record<string, unknown>[]).forEach((row) => names.set(`${type}:${row.id}`, { name: source.label(row), path: source.path(String(row.id), row) }));
  }));
  return items.filter((item) => !ACTIVITY_SOURCES[item.entity_type] || names.has(`${item.entity_type}:${item.entity_id}`))
    .map((item) => ({ ...item, ...names.get(`${item.entity_type}:${item.entity_id}`) }));
};
type Deadline = { id: string; title: string; date: string; kind: string; tab: 'programs' | 'company'; grantId?: string };

const WIDGETS = [
  ['tasks', 'My tasks'], ['events', 'Upcoming events'], ['deadlines', 'Deadlines'], ['activity', 'Recent activity'],
] as const;
type WidgetId = typeof WIDGETS[number][0];
const DEFAULT_ORDER: WidgetId[] = WIDGETS.map((item) => item[0]);
const STORAGE = 'flown-home-widgets-v2';
const DEFAULT_HIDDEN: WidgetId[] = [];

const statusPill: Record<string, string> = { not_started: 'bg-slate-100 text-slate-600', in_progress: 'bg-brand-50 text-brand-700', blocked: 'bg-rose-50 text-rose-700', completed: 'bg-emerald-50 text-emerald-700', planned: 'bg-slate-100 text-slate-600', in_review: 'bg-amber-50 text-amber-700' };
const toneStyle: Record<AttentionTone, { label: string; className: string }> = {
  overdue: { label: 'Overdue', className: 'bg-rose-50 text-rose-700' },
  blocked: { label: 'Blocked', className: 'bg-rose-50 text-rose-700' },
  waiting: { label: 'Waiting', className: 'bg-amber-50 text-amber-800' },
  soon: { label: 'Coming up', className: 'bg-slate-100 text-slate-700' },
};
const ATTENTION_PREVIEW = 8;
const go = (path: string) => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); };
const priorityBar: Record<string, string> = { high: 'bg-rose-400', medium: 'bg-amber-300', low: 'bg-slate-200', urgent: 'bg-rose-500' };

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const formatTime = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  if (Number.isNaN(hours)) return time;
  return `${hours % 12 || 12}:${String(minutes || 0).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
};
const relative = (value: string) => {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
};
const loadConfig = (): { order: WidgetId[]; hidden: WidgetId[] } => {
  try {
    const stored = localStorage.getItem(STORAGE);
    if (!stored) return { order: DEFAULT_ORDER, hidden: DEFAULT_HIDDEN };
    const parsed = JSON.parse(stored);
    const order = [...(parsed.order || []).filter((id: WidgetId) => DEFAULT_ORDER.includes(id)), ...DEFAULT_ORDER.filter((id) => !(parsed.order || []).includes(id))];
    return { order, hidden: (parsed.hidden || []).filter((id: WidgetId) => DEFAULT_ORDER.includes(id)) };
  } catch { return { order: DEFAULT_ORDER, hidden: DEFAULT_HIDDEN }; }
};

export const HomePage: React.FC = () => {
  const { currentUser, users, calendarEvents, setActiveTab, setIsAddEventOpen } = useWorkspace();
  const [myTasks, setMyTasks] = useState<MyTask[]>([]);
  const [taskCount, setTaskCount] = useState<number | null>(null);
  const [overdueCount, setOverdueCount] = useState<number | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [attentionSources, setAttentionSources] = useState<AttentionSources>({ grants: [], reports: [], tasks: [], requests: [], tickets: [] });
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [approvals, setApprovals] = useState<number | null>(null);
  const [grantCount, setGrantCount] = useState<number | null>(null);
  const [sourceErrors, setSourceErrors] = useState<string[]>([]);
  const { count: openSupport, error: ticketCountError } = useActiveTicketCount();
  const [loading, setLoading] = useState(true);
  const [showAllAttention, setShowAllAttention] = useState(false);
  const [config, setConfig] = useState(loadConfig);
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState<WidgetId | null>(null);

  const goTasks = useCallback(() => {
    window.history.pushState({}, '', '/programs/tasks');
    setActiveTab('programs');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, [setActiveTab]);

  const save = useCallback((next: { order: WidgetId[]; hidden: WidgetId[] }) => { setConfig(next); localStorage.setItem(STORAGE, JSON.stringify(next)); }, []);

  useEffect(() => {
    let active = true;
    let generation = 0;
    const load = async (request: number) => {
      const today = iso(new Date());
      const horizon = iso(new Date(Date.now() + 14 * 86400000));
      const open = '(completed,done,cancelled)';
      const [programs, operations, feed, reports, approvalRows, attentionGrants, requests, overduePrograms, overdueOperations, attentionTasks, newTickets, trackedGrants] = await Promise.all([
        supabase.from('program_tasks').select('id,title,status,priority,due_date', { count: 'exact' }).or(`assignee_id.eq.${currentUser.id},assigned_ids.cs.{${currentUser.id}}`).not('status', 'in', open).order('due_date', { nullsFirst: false }),
        supabase.from('operation_tasks').select('id,title,status,priority,due_date', { count: 'exact' }).eq('assignee_id', currentUser.id).not('status', 'in', open).order('due_date', { nullsFirst: false }),
        supabase.from('entity_activity').select('id,entity_type,entity_id,action,detail,created_by,created_at').eq('is_test', false).order('created_at', { ascending: false }).limit(8),
        supabase.from('grant_reports').select('id,grant_id,title,due_date,status').eq('is_test', false).in('status', ['upcoming', 'overdue']).lte('due_date', horizon).order('due_date', { ascending: true }).limit(20),
        supabase.from('operation_approvals').select('id', { count: 'exact', head: true }).eq('reviewer_id', currentUser.id).in('status', ['pending', 'requested']),
        supabase.from('grants').select('id,name,owner_id,next_action,next_follow_up_at,decision_due_at,term_end,stage').eq('is_test', false).not('stage', 'in', '(declined,closed,closed_out)').or(`next_follow_up_at.lte.${horizon},decision_due_at.lte.${horizon},term_end.lte.${horizon}`).limit(200),
        supabase.from('flown_records').select('id,title,created_by,created_at,due_at', { count: 'exact' }).eq('module_key', 'requests').eq('owner_id', currentUser.id).eq('status', 'requested').eq('is_test', false).is('archived_at', null).is('deleted_at', null).limit(50),
        supabase.from('program_tasks').select('id', { count: 'exact', head: true }).or(`assignee_id.eq.${currentUser.id},assigned_ids.cs.{${currentUser.id}}`).not('status', 'in', open).lt('due_date', today),
        supabase.from('operation_tasks').select('id', { count: 'exact', head: true }).eq('assignee_id', currentUser.id).not('status', 'in', open).lt('due_date', today),
        supabase.from('program_tasks').select('id,title,status,due_date,assignee_id,assigned_ids,notes,updated_at').eq('is_test', false).or(`status.eq.blocked,and(due_date.lt.${today},status.not.in.${open})`).limit(200),
        supabase.from('support_tickets').select('id,ticket_number,subject,organization_name,assignee_id,created_at').eq('is_test', false).eq('status', 'new').order('created_at').limit(50),
        supabase.from('grants').select('id', { count: 'exact', head: true }).eq('is_test', false).not('stage', 'in', '(declined,closed,closed_out)'),
      ]);
      if (!active || request !== generation) return;
      const namedActivity = await withActivityNames((feed.data || []) as Activity[]);
      if (!active || request !== generation) return;
      setSourceErrors([
        ...[['Tasks', programs.error], ['Operations tasks', operations.error], ['Activity', feed.error], ['Grant reports', reports.error], ['Approvals', approvalRows.error], ['Grants', attentionGrants.error], ['Requests', requests.error], ['Overdue tasks', overduePrograms.error], ['Overdue operations tasks', overdueOperations.error], ['Blocked and overdue team tasks', attentionTasks.error], ['Support tickets', newTickets.error], ['Grants tracked', trackedGrants.error]]
          .flatMap(([label, error]) => error ? [`${label} could not be loaded: ${(error as { message: string }).message}`] : []),
        ...([programs, operations, overduePrograms, overdueOperations, approvalRows, requests].some((result) => result.count == null && !result.error) ? ['Some record counts could not be verified.'] : []),
      ]);
      setTaskCount(typeof programs.count === 'number' && typeof operations.count === 'number' ? programs.count + operations.count : null);
      setOverdueCount(typeof overduePrograms.count === 'number' && typeof overdueOperations.count === 'number' ? overduePrograms.count + overdueOperations.count : null);
      setGrantCount(typeof trackedGrants.count === 'number' ? trackedGrants.count : null);
      setApprovals(typeof approvalRows.count === 'number' && typeof requests.count === 'number' ? approvalRows.count + requests.count : null);
      setAttentionSources({
        grants: (attentionGrants.data || []) as AttentionSources['grants'],
        reports: (reports.data || []) as AttentionSources['reports'],
        tasks: (attentionTasks.data || []) as AttentionSources['tasks'],
        requests: (requests.data || []) as AttentionSources['requests'],
        tickets: (newTickets.data || []) as AttentionSources['tickets'],
      });
      setMyTasks([
        ...((programs.data || []) as Omit<MyTask, 'source'>[]).map((task) => ({ ...task, source: 'program' as const })),
        ...((operations.data || []) as Omit<MyTask, 'source'>[]).map((task) => ({ ...task, source: 'operations' as const })),
      ].sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')));
      setActivity(namedActivity);
      setDeadlines(((reports.data || []) as { id: string; grant_id: string; title: string; due_date: string }[]).map((report) => ({ id: report.id, title: report.title, date: report.due_date, kind: 'Grants · Report', tab: 'company' as const, grantId: report.grant_id })));
      setLoading(false);
    };
    const refresh = () => { const request = ++generation; void load(request).catch((error: unknown) => { if (active && request === generation) { setSourceErrors([error instanceof Error ? error.message : 'Home could not be loaded.']); setLoading(false); } }); };
    refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', onVisible);
    return () => {
      active = false;
      window.removeEventListener('focus', onVisible);
    };
  }, [currentUser.id]);

  const today = iso(new Date());
  const weekEnd = iso(new Date(Date.now() + 7 * 86400000));
  const nameOf = useCallback((id: string | null) => (id === currentUser.id ? 'You' : users.find((user) => user.id === id)?.name || null), [users, currentUser.id]);
  const attentionItems: AttentionItem[] = useMemo(() => buildAttention(attentionSources, today, currentUser.id, nameOf), [attentionSources, today, currentUser.id, nameOf]);
  const urgent = attentionItems.filter((item) => item.tone !== 'soon').length;
  const shownAttention = showAllAttention ? attentionItems : attentionItems.slice(0, ATTENTION_PREVIEW);
  const upcoming = useMemo(() => {
    const nowTime = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
    return calendarEvents.filter((event) => event.date > today || (event.date === today && (event.endTime || event.startTime) >= nowTime)).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  }, [calendarEvents, today]);
  const allDeadlines = useMemo(() => [
    ...myTasks.filter((task) => task.due_date).map((task) => ({ id: `t-${task.id}`, title: task.title, date: task.due_date as string, kind: task.source === 'program' ? 'Program task' : 'Operations task', tab: 'programs' as Deadline['tab'], grantId: undefined as string | undefined })),
    ...deadlines,
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6), [myTasks, deadlines]);

  const firstName = currentUser.name?.split(' ')[0] || 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const userName = (id: string | null) => users.find((user) => user.id === id)?.name || 'Someone';
  const unknown = loading || sourceErrors.length > 0;

  const stats: { name: string; value: number | null; go: () => void; alert?: boolean }[] = [
    { name: 'Open tasks', value: taskCount, go: goTasks },
    { name: 'Overdue tasks', value: overdueCount, go: goTasks, alert: true },
    { name: 'Waiting on your approval', value: approvals, go: () => go('/engineering/flown/requests') },
    { name: 'Active tickets', value: openSupport ?? null, go: () => go('/customers/support') },
  ];
  const goGrants = () => go('/company/grants');
  const overdueFollowUps = attentionSources.grants.filter((grant) => grant.next_follow_up_at && grant.next_follow_up_at.slice(0, 10) < today).length;
  const deadlinesThisWeek = [...myTasks.map((task) => task.due_date), ...deadlines.map((item) => item.date)].filter((date): date is string => Boolean(date) && (date as string) >= today && (date as string) <= weekEnd).length;
  const strip: { name: string; value: number | null; go: () => void; tone?: 'alert' | 'brand' }[] = [
    { name: 'Overdue follow-ups', value: loading || sourceErrors.length ? null : overdueFollowUps, go: goGrants, tone: 'alert' },
    { name: 'Grants tracked', value: grantCount, go: goGrants, tone: 'brand' },
    { name: 'Upcoming events', value: upcoming.length, go: () => setActiveTab('calendar') },
    { name: 'Deadlines this week', value: loading || sourceErrors.length ? null : deadlinesThisWeek, go: goTasks },
  ];
  const shownStats = stats.filter((stat) => stat.value !== 0);

  const row = 'flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left transition-colors duration-150 hover:bg-slate-50';
  const body = (id: WidgetId): React.ReactNode => {
    if (loading && ['tasks', 'deadlines', 'activity'].includes(id)) return <div className="space-y-1.5">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-6 w-full" />)}</div>;
    switch (id) {
      case 'tasks': return !myTasks.length && sourceErrors.length ? <EmptyState icon={AlertTriangle} text="Your task list could not be verified. See the loading errors." action="Open tasks" onClick={goTasks} /> : myTasks.length ? myTasks.slice(0, 5).map((task) => (
        <button key={`${task.source}-${task.id}`} type="button" onClick={goTasks} className={row}>
          <span className={`h-4 w-[3px] shrink-0 rounded-full ${priorityBar[task.priority] || 'bg-slate-200'}`} title={`${task.priority} priority`} />
          <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{task.title}</span>
          <span className={`shrink-0 rounded px-1.5 py-px text-xs capitalize ${statusPill[task.status] || statusPill.not_started}`}>{task.status.replace(/_/g, ' ')}</span>
          <span className={`w-14 shrink-0 text-right text-xs tabular-nums ${task.due_date && task.due_date < today ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>{parseTaskDate(task.due_date)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) || '—'}</span>
        </button>
      )) : <EmptyState icon={Target} text="No tasks are assigned to you." action="Open tasks" onClick={goTasks} />;
      case 'events': return upcoming.length ? upcoming.slice(0, 4).map((event) => (
        <button key={event.id} type="button" onClick={() => setActiveTab('calendar')} className={row}>
          <span className="w-10 shrink-0 rounded-md bg-brand-100 py-0.5 text-center text-[10px] font-bold uppercase leading-tight text-brand-700"><span className="block text-sm">{new Date(`${event.date}T12:00:00`).getDate()}</span>{new Date(`${event.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm text-slate-800">{event.title}</span><span className="block truncate text-xs text-slate-500"><Clock3 className="mr-1 inline h-3 w-3" />{formatTime(event.startTime)} · {event.location || 'Calendar meeting'}</span></span>
        </button>
      )) : <EmptyState compact icon={CalendarDays} text="No upcoming meetings." action="Open calendar" onClick={() => setActiveTab('calendar')} />;
      case 'deadlines': return !allDeadlines.length && sourceErrors.length ? <EmptyState compact icon={AlertTriangle} text="Deadlines could not be verified. See the loading errors." /> : allDeadlines.length ? allDeadlines.map((item) => {
        const late = item.date < today;
        const soon = !late && item.date <= weekEnd;
        const date = parseTaskDate(item.date) || new Date();
        return (
          <button key={item.id} type="button" onClick={() => (item.grantId ? go(`/company/grants/${item.grantId}`) : setActiveTab(item.tab))} className={row}>
            <span className={`flex w-10 shrink-0 flex-col items-center rounded-md py-0.5 text-[9px] font-bold uppercase leading-tight ${late ? 'bg-rose-50 text-rose-600' : soon ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500'}`}><span className="text-sm leading-none">{date.getDate()}</span>{date.toLocaleDateString(undefined, { month: 'short' })}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm text-slate-800">{item.title}</span><span className="block truncate text-xs text-slate-500">{item.kind}</span></span>
            {late && <span className="shrink-0 rounded bg-rose-50 px-1.5 py-px text-xs font-semibold text-rose-600">Overdue</span>}
          </button>
        );
      }) : <EmptyState compact icon={Flag} text="No deadlines coming up." />;
      case 'activity': return activity.length ? activity.map((item) => (
        <button key={item.id} type="button" onClick={() => { if (item.path) go(item.path); }} className="flex w-full items-start gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-slate-50">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500">{userName(item.created_by).slice(0, 1)}</span>
          <span className="min-w-0 flex-1 text-sm text-slate-600"><b className="font-semibold text-slate-800">{userName(item.created_by)}</b> {item.action.toLowerCase()} <span className="font-semibold text-slate-800">{item.name || `a ${item.entity_type}`}</span>{item.detail ? <span className="block truncate text-xs text-slate-500">{item.detail}</span> : null}</span>
          <span className="shrink-0 text-xs text-slate-500">{relative(item.created_at)}</span>
        </button>
      )) : <EmptyState icon={History} text="Activity from projects, tasks, grants and tickets shows up here." />;
    }
  };

  const viewAll: Partial<Record<WidgetId, { label: string; go: () => void }>> = {
    tasks: { label: 'View all', go: goTasks },
    events: { label: 'Add event', go: () => { setActiveTab('calendar'); setIsAddEventOpen(true); } },
    deadlines: { label: 'View all', go: goTasks },
  };
  const icons: Record<WidgetId, React.ElementType> = { tasks: Target, events: CalendarDays, deadlines: Flag, activity: History };
  const visible = config.order.filter((id) => !config.hidden.includes(id));
  const move = (id: WidgetId, delta: number) => {
    const index = config.order.indexOf(id);
    const target = index + delta;
    if (target < 0 || target >= config.order.length) return;
    const order = config.order.slice();
    [order[index], order[target]] = [order[target], order[index]];
    save({ ...config, order });
  };
  const dropOn = (target: WidgetId) => {
    if (!dragId || dragId === target) return;
    const order = config.order.filter((id) => id !== dragId);
    order.splice(order.indexOf(target), 0, dragId);
    save({ ...config, order });
    setDragId(null);
  };
  const toggleHidden = (id: WidgetId) => save({ ...config, hidden: config.hidden.includes(id) ? config.hidden.filter((item) => item !== id) : [...config.hidden, id] });

  return (
    <main data-onboarding-target="home-overview" className="flown-home min-w-0 flex-1 overflow-y-auto bg-[#f4f7fb]">
      <div className="workspace-page-body mx-auto max-w-7xl space-y-4">
        <section aria-label="At a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {strip.map((stat) => <button key={stat.name} type="button" onClick={stat.go} className="flown-stat text-left">
            <span className={`block text-[28px] font-bold leading-none tabular-nums ${stat.value == null ? 'text-slate-500' : stat.tone === 'alert' && stat.value > 0 ? 'is-alert' : stat.tone === 'brand' ? 'is-brand' : 'text-slate-900'}`}>{stat.value == null ? (loading ? '…' : 'Unknown') : stat.value}</span>
            <span className="mt-2 block text-xs text-slate-600">{stat.name}</span>
          </button>)}
        </section>

        <section aria-labelledby="needs-attention-title" className="flown-hero rounded-2xl bg-white p-4 sm:p-6">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <h1 id="needs-attention-title" className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Needs attention</h1>
              <p className="mt-1 text-base text-slate-700">{greeting}, {firstName}. {loading ? 'Checking grants, tasks, requests and support…' : sourceErrors.length ? 'Some sources could not be checked, so this list may be incomplete.' : attentionItems.length ? `${urgent} need action now${attentionItems.length > urgent ? `, ${attentionItems.length - urgent} coming up in the next two weeks` : ''}.` : 'Nothing is overdue, blocked or waiting on anyone.'}</p>
            </div>
          </header>
          {loading ? <div className="space-y-2">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-16 w-full" />)}</div> : attentionItems.length ? (
            <>
              <ul className="divide-y divide-slate-100">{shownAttention.map((item) => (
                <li key={item.id}>
                  <a href={item.href} onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) { event.preventDefault(); go(item.href); } }} className="grid gap-x-4 gap-y-1 rounded-lg px-2 py-3 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)]">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2"><span className={`shrink-0 rounded px-1.5 py-px text-xs font-semibold ${toneStyle[item.tone].className}`}>{toneStyle[item.tone].label}</span><span className="text-xs text-slate-500">{item.kind}</span></span>
                      <span className="mt-1 block font-semibold text-slate-900">{item.title}</span>
                      <span className="block text-sm text-slate-700">{item.happened}</span>
                    </span>
                    <span className="text-sm text-slate-700"><span className="text-slate-500">Handling: </span><span className={item.owner === 'Nobody yet' ? 'font-semibold text-rose-700' : 'font-semibold text-slate-900'}>{item.owner}</span></span>
                    <span className="text-sm text-slate-800"><span className="text-slate-500">Next: </span>{item.next}</span>
                  </a>
                </li>
              ))}</ul>
              {attentionItems.length > ATTENTION_PREVIEW && <button type="button" onClick={() => setShowAllAttention((value) => !value)} className="mt-2 min-h-11 px-2 text-sm font-semibold text-brand-700">{showAllAttention ? 'Show fewer' : `Show all ${attentionItems.length}`}</button>}
            </>
          ) : <EmptyState compact icon={sourceErrors.length ? AlertTriangle : CheckCircle2} text={sourceErrors.length ? 'Attention items could not be verified. See the loading errors below.' : 'All clear in the records you can access.'} />}
        </section>

        {sourceErrors.map((error) => <p key={error} role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>)}

        <section aria-label="Key metrics" className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-sm text-slate-600">
          {shownStats.map((stat) => <button key={stat.name} type="button" onClick={stat.go} className="min-h-11 text-left hover:text-slate-900 sm:min-h-0"><span className={`mr-1 font-semibold tabular-nums ${stat.alert && stat.value ? 'text-rose-700' : 'text-slate-900'}`}>{unknown && stat.value === null ? 'Unknown' : stat.value ?? 'Unknown'}</span>{stat.name}</button>)}
          {ticketCountError && <span className="text-xs text-slate-500">{ticketCountError}</span>}
          <button type="button" onClick={() => setEditing((value) => !value)} aria-pressed={editing} className="ml-auto inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 sm:min-h-0"><Settings2 className="h-3.5 w-3.5" />{editing ? 'Done' : 'Customize'}</button>
        </section>

        {editing && config.hidden.length > 0 && (
          <div className="flown-empty flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Hidden widgets:
            {config.hidden.map((id) => <button key={id} type="button" onClick={() => toggleHidden(id)} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 hover:bg-brand-50 hover:text-brand-700"><Eye className="h-3 w-3" />{WIDGETS.find((item) => item[0] === id)?.[1]}</button>)}
          </div>
        )}

        <div className="grid gap-3 lg:grid-cols-2">
          {visible.map((id) => {
            const Icon = icons[id];
            const title = WIDGETS.find((item) => item[0] === id)?.[1];
            return (
              <article key={id} draggable={editing} onDragStart={() => setDragId(id)} onDragOver={(event) => { if (editing) event.preventDefault(); }} onDrop={() => dropOn(id)} className={`rounded-2xl border bg-white p-4 ${editing ? 'border-dashed border-brand-300' : 'border-slate-200/70'}`}>
                <header className="mb-2 flex items-center gap-2">
                  {editing && <GripVertical className="h-4 w-4 cursor-grab text-slate-300" aria-hidden />}
                  <Icon className="h-4 w-4 text-slate-500" />
                  <h2 className="flex-1 text-sm font-semibold text-slate-800">{title}</h2>
                  {!editing && viewAll[id] && <button type="button" onClick={viewAll[id]?.go} className="rounded-md px-1.5 py-0.5 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-50">{viewAll[id]?.label}</button>}
                  {editing && <>
                    <button type="button" onClick={() => move(id, -1)} aria-label={`Move ${title} earlier`} className="rounded p-1 text-slate-400 hover:bg-slate-100"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => move(id, 1)} aria-label={`Move ${title} later`} className="rounded p-1 text-slate-400 hover:bg-slate-100"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => toggleHidden(id)} aria-label={`Hide ${title}`} className="rounded p-1 text-slate-400 hover:bg-slate-100"><EyeOff className="h-3.5 w-3.5" /></button>
                  </>}
                </header>
                <div className="space-y-0.5">{body(id)}</div>
              </article>
            );
          })}
        </div>
        {visible.length === 0 && <EmptyState icon={Inbox} text="All widgets are hidden." action="Customize" onClick={() => setEditing(true)} />}
      </div>
    </main>
  );
};
