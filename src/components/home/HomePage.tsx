import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, CheckCircle2, Clock3, Eye, EyeOff, GripVertical, Headset, History, MessageSquare, Settings2, Sparkles, Target, Users, Flag } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { EmptyState, ProvenanceBadge, Skeleton } from '../common/Feedback';
import { parseTaskDate } from '../programs/taskFields';
import { useActiveTicketCount } from '../../lib/useActiveTicketCount';
import { useAppAccess } from '../../lib/useAppAccess';
import { userFacingError } from '../../lib/userFacingError';
import { complianceDeadlineWindows, pipelineFollowUps, pipelineHomeStats, upcomingPipelineFollowUps, type CompanyFollowUp, type ComplianceDeadline as ComplianceDeadlineRecord, type PipelineGrant } from './homePipelineModel';
import { StatusPill } from '../common/StatusPill';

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
    const { data } = await supabase.from(source.table).select(source.column).in('id', ids);
    ((data || []) as unknown as Record<string, unknown>[]).forEach((row) => names.set(`${type}:${row.id}`, { name: source.label(row), path: source.path(String(row.id), row) }));
  }));
  return items.map((item) => ({ ...item, ...names.get(`${item.entity_type}:${item.entity_id}`) }));
};
type Deadline = { id: string; title: string; date: string; kind: string; tab: 'programs' | 'company' };

const complianceKind = (type: string) => ({
  sponsor_report: 'Sponsor report',
  renewal: 'Renewal',
  event: 'Compliance event',
}[type] || 'Compliance deadline');

const WIDGETS = [
  ['next', 'Suggested next actions'], ['events', 'Upcoming events'],
  ['attention', 'Needs attention'], ['mentions', 'Mentions & messages'], ['activity', 'Recent activity'],
] as const;
type WidgetId = typeof WIDGETS[number][0];
type FixedWidgetId = 'tasks' | 'deadlines';
const DEFAULT_ORDER: WidgetId[] = WIDGETS.map((item) => item[0]);
const WIDE: WidgetId[] = ['next', 'mentions'];
const STORAGE = 'flown-home-widgets-v2';
const DEFAULT_HIDDEN: WidgetId[] = ['activity', 'mentions'];

const priorityBar: Record<string, string> = { high: 'bg-rose-400', medium: 'bg-amber-300', low: 'bg-slate-200', urgent: 'bg-rose-500' };
const severity: Record<string, { rank: number; dot: string; label: string }> = {
  call: { rank: 0, dot: 'bg-rose-500', label: 'Urgent' }, mention: { rank: 0, dot: 'bg-rose-500', label: 'Urgent' },
  announcement: { rank: 1, dot: 'bg-amber-400', label: 'Important' }, calendar: { rank: 1, dot: 'bg-amber-400', label: 'Important' },
  message: { rank: 2, dot: 'bg-brand-400', label: 'New' },
};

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
  const { currentUser, users, calendarEvents, conversations, channels, messages, notifications, setActiveTab, setActiveConversationId, setActiveChannelId, setIsAddEventOpen } = useWorkspace();
  const [myTasks, setMyTasks] = useState<MyTask[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [complianceDeadlines, setComplianceDeadlines] = useState<ComplianceDeadlineRecord[]>([]);
  const [deadlineError, setDeadlineError] = useState('');
  const [pipelineGrants, setPipelineGrants] = useState<PipelineGrant[]>([]);
  const [companyFollowUps, setCompanyFollowUps] = useState<CompanyFollowUp[]>([]);
  const [pipelineLoading, setPipelineLoading] = useState(true);
  const [pipelineErrors, setPipelineErrors] = useState<string[]>([]);
  const financeAccess = useAppAccess('finance');
  const companyAccess = useAppAccess('customers');
  const { count: openSupport } = useActiveTicketCount();
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState(loadConfig);
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState<WidgetId | null>(null);
  const today = iso(new Date());
  const weekEndDate = new Date();
  weekEndDate.setDate(weekEndDate.getDate() + 7);
  const weekEnd = iso(weekEndDate);
  const weekEndCutoff = new Date(`${weekEnd}T23:59:59`).toISOString();

  const goTasks = useCallback(() => {
    window.history.pushState({}, '', '/programs/tasks');
    setActiveTab('programs');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, [setActiveTab]);

  const save = useCallback((next: { order: WidgetId[]; hidden: WidgetId[] }) => { setConfig(next); localStorage.setItem(STORAGE, JSON.stringify(next)); }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [programs, operations, feed, reports, complianceResult] = await Promise.all([
        currentUser.id ? supabase.from('program_tasks').select('id,title,status,priority,due_date').contains('assigned_ids', [currentUser.id]).neq('status', 'completed') : Promise.resolve({ data: [] }),
        currentUser.id ? supabase.from('operation_tasks').select('id,title,status,priority,due_date').eq('assignee_id', currentUser.id).not('status', 'in', '(completed,cancelled)') : Promise.resolve({ data: [] }),
        supabase.from('entity_activity').select('id,entity_type,entity_id,action,detail,created_by,created_at').order('created_at', { ascending: false }).limit(8),
        financeAccess.loaded && financeAccess.canView
          ? supabase.from('grant_reports').select('id,title,due_date,status').in('status', ['upcoming', 'overdue']).order('due_date', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        financeAccess.loaded && financeAccess.canView
          ? supabase.from('compliance_deadlines').select('id,title,deadline_type,due_date,status').eq('status', 'open').order('due_date', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      setMyTasks([
        ...((programs.data || []) as Omit<MyTask, 'source'>[]).map((task) => ({ ...task, source: 'program' as const })),
        ...((operations.data || []) as Omit<MyTask, 'source'>[]).map((task) => ({ ...task, source: 'operations' as const })),
      ].sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')));
      setActivity(await withActivityNames((feed.data || []) as Activity[]));
      if (!active) return;
      setDeadlines(((reports.data || []) as { id: string; title: string; due_date: string }[]).map((report) => ({ id: report.id, title: report.title, date: report.due_date, kind: 'Grants · Report', tab: 'company' as const })));
      setComplianceDeadlines((complianceResult.data || []) as ComplianceDeadlineRecord[]);
      setDeadlineError([
        financeAccess.error,
        reports.error && userFacingError(reports.error, 'Grant report deadlines could not be loaded.'),
        complianceResult.error && userFacingError(complianceResult.error, 'Compliance deadlines could not be loaded.'),
      ].filter(Boolean).join(' '));
      setLoading(false);
    };
    void load();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('focus', onVisible);
    return () => {
      active = false;
      window.removeEventListener('focus', onVisible);
    };
  }, [currentUser.id, financeAccess.loaded, financeAccess.canView, financeAccess.error]);

  useEffect(() => {
    let active = true;
    if (!financeAccess.loaded || !companyAccess.loaded) {
      if (financeAccess.error || companyAccess.error) {
        setPipelineErrors([financeAccess.error, companyAccess.error].filter(Boolean));
        setPipelineLoading(false);
      }
      return () => { active = false; };
    }

    setPipelineLoading(true);
    setPipelineErrors([]);
    void (async () => {
      try {
        const [grantsResult, companiesResult, notificationResult, complianceNotificationResult] = await Promise.all([
          financeAccess.canView
            ? supabase.from('grants').select('id,name,funder_name,stage,amount_awarded,grant_type,in_kind_awarded,in_kind_requested,next_follow_up_at,next_action')
            : Promise.resolve({ data: [], error: null }),
          companyAccess.canView
            ? supabase.from('crm_interactions')
              .select('id,organization_id,subject,follow_up_at,organization:crm_organizations!inner(id,name)')
              .eq('follow_up_done', false)
              .not('follow_up_at', 'is', null)
              .lte('follow_up_at', weekEndCutoff)
            : Promise.resolve({ data: [], error: null }),
          financeAccess.canView || companyAccess.canView
            ? supabase.rpc('notify_overdue_pipeline_followups')
            : Promise.resolve({ error: null }),
          financeAccess.canView
            ? supabase.rpc('notify_overdue_compliance_deadlines')
            : Promise.resolve({ error: null }),
        ]);
        if (!active) return;
        const errors = [
          grantsResult.error && `Grant pipeline: ${userFacingError(grantsResult.error, 'Could not load grants.')}`,
          companiesResult.error && `Company follow-ups: ${userFacingError(companiesResult.error, 'Could not load company follow-ups.')}`,
          notificationResult.error && `Follow-up notifications: ${userFacingError(notificationResult.error, 'Could not create overdue notifications.')}`,
          complianceNotificationResult.error && `Compliance notifications: ${userFacingError(complianceNotificationResult.error, 'Could not create overdue deadline notifications.')}`,
        ].filter((message): message is string => Boolean(message));
        setPipelineErrors(errors);
        setPipelineGrants((grantsResult.data || []) as PipelineGrant[]);
        setCompanyFollowUps(((companiesResult.data || []) as {
          id: string;
          organization_id: string;
          subject: string;
          follow_up_at: string;
          organization: { id: string; name: string };
        }[]).map((item) => ({
          id: item.id,
          organization_id: item.organization_id,
          organization_name: item.organization.name,
          subject: item.subject,
          follow_up_at: item.follow_up_at,
        })));
      } catch (cause) {
        if (active) setPipelineErrors([userFacingError(cause, 'Pipeline data could not be loaded.')]);
      } finally {
        if (active) setPipelineLoading(false);
      }
    })();

    return () => { active = false; };
  }, [currentUser.id, financeAccess.loaded, financeAccess.canView, financeAccess.error, companyAccess.loaded, companyAccess.canView, companyAccess.error, weekEndCutoff]);

  const overdueTasks = myTasks.filter((task) => task.due_date && task.due_date < today);
  const upcoming = useMemo(() => {
    const nowTime = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
    return calendarEvents.filter((event) => event.date > today || (event.date === today && (event.endTime || event.startTime) >= nowTime)).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  }, [calendarEvents, today]);
  const overdueFollowUps = useMemo(() => pipelineFollowUps(pipelineGrants, companyFollowUps, today), [pipelineGrants, companyFollowUps, today]);
  const upcomingFollowUps = useMemo(() => upcomingPipelineFollowUps(pipelineGrants, companyFollowUps, today, weekEnd), [pipelineGrants, companyFollowUps, today, weekEnd]);
  const complianceWindows = complianceDeadlineWindows(complianceDeadlines, today, weekEnd);
  const overdueRecords = [
    ...overdueFollowUps.map((followUp) => ({ ...followUp, kind: followUp.kind === 'grant' ? 'Grant follow-up' : 'Company follow-up', go: () => { window.history.pushState({}, '', followUp.path); window.dispatchEvent(new PopStateEvent('popstate')); } })),
    ...overdueTasks.map((task) => ({ id: `task-${task.id}`, title: task.title, action: 'Task is past its due date', date: task.due_date!, kind: 'Task', go: goTasks })),
    ...deadlines.filter((item) => item.date < today).map((item) => ({ id: item.id, title: item.title, action: item.kind, date: item.date, kind: 'Grant report', go: () => { window.history.pushState({}, '', '/company/grants'); setActiveTab('company'); window.dispatchEvent(new PopStateEvent('popstate')); } })),
    ...complianceWindows.overdue.map((item) => ({
      id: item.id,
      title: item.title,
      action: `${complianceKind(item.deadline_type)} is past its due date`,
      date: item.due_date,
      kind: 'Compliance deadline',
      go: () => { window.history.pushState({}, '', `/calendar?deadline=${encodeURIComponent(item.id)}`); setActiveTab('calendar'); window.dispatchEvent(new PopStateEvent('popstate')); },
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const upcomingDeadlines = [
    ...upcomingFollowUps.map((followUp) => ({ ...followUp, kind: followUp.kind === 'grant' ? 'Grant follow-up' : 'Company follow-up', go: () => { window.history.pushState({}, '', followUp.path); window.dispatchEvent(new PopStateEvent('popstate')); } })),
    ...deadlines.filter((item) => item.date >= today && item.date <= weekEnd).map((item) => ({ id: item.id, title: item.title, action: item.kind, date: item.date, kind: item.kind, go: () => { window.history.pushState({}, '', '/company/grants'); setActiveTab('company'); window.dispatchEvent(new PopStateEvent('popstate')); } })),
    ...complianceWindows.upcoming.map((item) => ({
      id: item.id,
      title: item.title,
      action: complianceKind(item.deadline_type),
      date: item.due_date,
      kind: 'Compliance deadline',
      go: () => { window.history.pushState({}, '', `/calendar?deadline=${encodeURIComponent(item.id)}`); setActiveTab('calendar'); window.dispatchEvent(new PopStateEvent('popstate')); },
    })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  const pipelineStats = useMemo(() => pipelineHomeStats(pipelineGrants, companyFollowUps, today, weekEnd), [pipelineGrants, companyFollowUps, today, weekEnd]);
  const grantPipelineError = pipelineErrors.some((error) => error.startsWith('Grant pipeline:'));
  const companyPipelineError = pipelineErrors.some((error) => error.startsWith('Company follow-ups:'));
  const dueMetricAvailable = (financeAccess.canView || companyAccess.canView)
    && (!financeAccess.canView || !grantPipelineError)
    && (!companyAccess.canView || !companyPipelineError);
  const dueMetricHint = grantPipelineError || companyPipelineError
    ? 'Could not load all follow-ups'
    : financeAccess.canView && companyAccess.canView
      ? 'Grant and company records'
      : financeAccess.canView
        ? 'Grant records only'
        : companyAccess.canView
          ? 'Company records only'
          : 'Finance or company access required';
  const goToFollowUps = () => {
    const tab = financeAccess.canView ? 'company' : 'customers';
    const path = financeAccess.canView ? '/company/grants' : '/customers/organizations';
    window.history.pushState({}, '', path);
    setActiveTab(tab);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const mentions = useMemo(() => {
    const handle = `@${currentUser.name.toLowerCase()}`;
    const firstHandle = `@${currentUser.name.split(' ')[0]?.toLowerCase()}`;
    return Object.entries(messages).flatMap(([conversationId, list]) => list.slice().reverse().slice(0, 20).map((message) => ({ ...message, conversationId })))
      .filter((message) => {
        if (message.senderId === currentUser.id || message.parentId) return false;
        const text = message.text.toLowerCase();
        return text.includes('@everyone') || text.includes('@channel') || text.includes(handle) || text.includes(firstHandle);
      }).slice(0, 6);
  }, [messages, currentUser.id, currentUser.name]);
  const attention = notifications.filter((notification) => !notification.isRead).sort((a, b) => (severity[a.type]?.rank ?? 3) - (severity[b.type]?.rank ?? 3)).slice(0, 5);
  const latestConversation = conversations.filter((conversation) => conversation.lastMessage).slice(0, 4);
  const firstName = currentUser.name?.split(' ')[0] || 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const userName = (id: string | null) => users.find((user) => user.id === id)?.name || 'Someone';

  const nextActions = useMemo(() => {
    const list: { id: string; text: string; action: string; go: () => void }[] = [];
    if (overdueTasks.length) list.push({ id: 'overdue', text: `${overdueTasks.length} of your tasks ${overdueTasks.length === 1 ? 'is' : 'are'} overdue.`, action: 'Review tasks', go: goTasks });
    if (openSupport) list.push({ id: 'support', text: `${openSupport} active support ticket${openSupport === 1 ? '' : 's'}.`, action: 'Open support', go: () => { window.history.pushState({}, '', '/customers/support'); window.dispatchEvent(new PopStateEvent('popstate')); } });
    const unread = notifications.filter((notification) => !notification.isRead).length;
    if (unread > 3) list.push({ id: 'unread', text: `${unread} unread notifications.`, action: 'Catch up', go: () => setActiveTab('messages') });
    if (upcoming[0]?.date === today) list.push({ id: 'meeting', text: `Next meeting today: ${upcoming[0].title} at ${formatTime(upcoming[0].startTime)}.`, action: 'View calendar', go: () => setActiveTab('calendar') });
    return list;
  }, [overdueTasks.length, openSupport, notifications, upcoming, today, setActiveTab, goTasks]);

  const kpis: { name: string; value: number | string; hint: string; emphasis?: 'accent' | 'negative' | 'muted'; go: () => void }[] = [
    { name: 'Active pipeline', value: financeAccess.canView && !grantPipelineError ? pipelineStats.active : '—', hint: financeAccess.canView ? 'Open grant records' : 'Finance access required', emphasis: 'accent', go: () => { window.history.pushState({}, '', '/company/grants'); setActiveTab('company'); window.dispatchEvent(new PopStateEvent('popstate')); } },
    { name: 'Awarded cash', value: financeAccess.canView && !grantPipelineError ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(pipelineStats.awardedCash) : '—', hint: financeAccess.canView ? 'Awarded, active and reporting' : 'Finance access required', go: () => { window.history.pushState({}, '', '/company/grants'); setActiveTab('company'); window.dispatchEvent(new PopStateEvent('popstate')); } },
    { name: 'Product / in-kind', value: financeAccess.canView && !grantPipelineError ? pipelineStats.awardedInKind : '—', hint: financeAccess.canView ? 'Awards with in-kind value' : 'Finance access required', go: () => { window.history.pushState({}, '', '/company/grants'); setActiveTab('company'); window.dispatchEvent(new PopStateEvent('popstate')); } },
    { name: 'Follow-ups due this week', value: dueMetricAvailable ? pipelineStats.dueThisWeek : '—', hint: dueMetricHint, go: goToFollowUps },
  ];

  const heroBtn = 'workspace-home-action inline-flex h-9 items-center gap-1.5 px-3 text-sm font-medium transition-colors';
  const row = 'workspace-home-row flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors';
  const body = (id: WidgetId | FixedWidgetId): React.ReactNode => {
    switch (id) {
      case 'tasks': return myTasks.length ? myTasks.slice(0, 5).map((task) => (
        <button key={`${task.source}-${task.id}`} type="button" onClick={goTasks} className={row}>
          <span className={`h-4 w-[3px] shrink-0 rounded-full ${priorityBar[task.priority] || 'bg-slate-200'}`} title={`${task.priority} priority`} />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800">{task.title}</span>
          <StatusPill status={task.status} label={task.status.replace(/_/g, ' ')} />
          <span className={`w-12 shrink-0 text-right text-[11px] tabular-nums ${task.due_date && task.due_date < today ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>{parseTaskDate(task.due_date)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) || '—'}</span>
        </button>
      )) : <EmptyState icon={Target} text="No tasks are assigned to you." action="Open tasks" onClick={goTasks} />;
      case 'events': return upcoming.length ? upcoming.slice(0, 4).map((event) => (
        <button key={event.id} type="button" onClick={() => setActiveTab('calendar')} className={row}>
          <span className="workspace-home-date w-10 shrink-0 text-center tabular-nums"><span className="block text-base font-semibold">{new Date(`${event.date}T12:00:00`).getDate()}</span><span className="block text-xs">{new Date(`${event.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short' })}</span></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{event.title}</span><span className="block truncate text-[11px] text-slate-500"><Clock3 className="mr-1 inline h-3 w-3" />{formatTime(event.startTime)} · {event.location || 'Calendar meeting'}</span></span>
        </button>
      )) : <EmptyState compact icon={CalendarDays} text="No upcoming meetings." action="Open calendar" onClick={() => setActiveTab('calendar')} />;
      case 'deadlines': return upcomingDeadlines.length ? upcomingDeadlines.map((item) => {
        const late = item.date < today;
        const soon = !late && item.date <= weekEnd;
        const date = parseTaskDate(item.date) || new Date();
        return (
          <button key={item.id} type="button" onClick={item.go} className={row}>
            <span className={`workspace-home-date w-10 shrink-0 text-center tabular-nums ${late ? 'text-rose-400' : soon ? 'text-amber-300' : ''}`}><span className="block text-base font-semibold leading-none">{date.getDate()}</span><span className="block text-xs">{date.toLocaleDateString(undefined, { month: 'short' })}</span></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{item.title}</span><span className="block truncate text-[11px] text-slate-500">{item.kind}</span></span>
            {late && <span className="shrink-0 rounded bg-rose-50 px-1.5 py-px text-[10px] font-semibold text-rose-600">Overdue</span>}
          </button>
        );
      }) : <EmptyState compact icon={Flag} text="No deadlines coming up." />;
      case 'attention': return attention.length ? attention.map((notification) => (
        <button key={notification.id} type="button" onClick={() => { if (notification.linkTab === 'messages' && notification.targetId) setActiveConversationId(notification.targetId); if (notification.linkTab === 'channels' && notification.targetId) setActiveChannelId(notification.targetId); setActiveTab(notification.linkTab); }} className={`${row} items-start`}>
          <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${severity[notification.type]?.dot || 'bg-brand-400'}`} title={severity[notification.type]?.label} />
          <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{notification.title}</span><span className="block truncate text-[11px] text-slate-500">{notification.description}</span></span>
        </button>
      )) : <EmptyState compact icon={CheckCircle2} text="All caught up." />;
      case 'activity': return activity.length ? activity.map((item) => (
        <button key={item.id} type="button" onClick={() => { if (!item.path) return; window.history.pushState({}, '', item.path); window.dispatchEvent(new PopStateEvent('popstate')); }} className="flex w-full items-start gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-slate-50">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500">{userName(item.created_by).slice(0, 1)}</span>
          <span className="min-w-0 flex-1 text-xs text-slate-600"><b className="font-semibold text-slate-800">{userName(item.created_by)}</b> {item.action.toLowerCase()} <span className="font-semibold text-slate-800">{item.name || `a ${item.entity_type}`}</span>{item.detail ? <span className="block truncate text-[11px] text-slate-400">{item.detail}</span> : null}</span>
          <span className="shrink-0 text-[11px] text-slate-400">{relative(item.created_at)}</span>
        </button>
      )) : <EmptyState icon={History} text="Activity from projects, tasks, grants and tickets shows up here." />;
      case 'next': return nextActions.length ? nextActions.map((item) => (
        <div key={item.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-2 py-1.5">
          <span className="min-w-0 flex-1 text-xs text-slate-700">{item.text}</span>
          <button type="button" onClick={item.go} className="workspace-home-next-action shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold">{item.action}</button>
        </div>
      )) : <EmptyState icon={Sparkles} text="Nothing urgent. Enjoy the quiet." />;
      case 'mentions': return (
        <div className="grid gap-1 md:grid-cols-2">
          {mentions.map((message) => { const channel = channels.find((item) => item.id === message.conversationId); return (
            <button key={message.id} type="button" onClick={() => { if (channel) { setActiveChannelId(channel.id); setActiveTab('channels'); } else { setActiveConversationId(message.conversationId); setActiveTab('messages'); } }} className={row}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">@</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{message.senderName} · {channel ? `#${channel.name}` : 'Conversation'}</span><span className="block truncate text-[11px] text-slate-500">{message.text}</span></span>
            </button>); })}
          {!mentions.length && latestConversation.map((conversation) => (
            <button key={conversation.id} type="button" onClick={() => { setActiveConversationId(conversation.id); setActiveTab('messages'); }} className={row}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Users className="h-3.5 w-3.5" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{conversation.name}</span><span className="block truncate text-[11px] text-slate-500">{conversation.lastMessage?.text || 'Open conversation'}</span></span>
            </button>
          ))}
          {!mentions.length && !latestConversation.length && <div className="md:col-span-2"><EmptyState icon={MessageSquare} text="Mentions and recent conversations will appear here." action="Open messages" onClick={() => setActiveTab('messages')} /></div>}
        </div>
      );
    }
  };

  const viewAll: Partial<Record<WidgetId, { label: string; go: () => void }>> = {
    events: { label: 'Add event', go: () => { setActiveTab('calendar'); setIsAddEventOpen(true); } },
  };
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
    <main data-onboarding-target="home-overview" className="workspace-home min-w-0 flex-1 overflow-y-auto">
      <div className="workspace-page-body mx-auto max-w-6xl space-y-5">
        <section className="workspace-home-header flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0"><h1 className="text-2xl font-semibold tracking-tight">{greeting}, {firstName}</h1><p className="mt-1 text-sm">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · {overdueTasks.length ? `${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'} need attention` : 'Nothing overdue'}</p></div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setActiveTab('calendar')} className={heroBtn}><CalendarDays className="h-3.5 w-3.5" />Calendar</button>
            <button type="button" onClick={() => setEditing((value) => !value)} aria-pressed={editing} className={heroBtn}><Settings2 className="h-3.5 w-3.5" />{editing ? 'Done' : 'Customize'}</button>
          </div>
        </section>

        {pipelineErrors.length > 0 && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{pipelineErrors.join(' ')}</p>}

        <section aria-labelledby="needs-attention-heading" className="workspace-home-widget ops-card">
          <header className="mb-3 flex items-center gap-2"><h2 id="needs-attention-heading" className="flex-1 text-sm font-semibold">Overdue tasks and follow-ups</h2><span className="text-xs text-slate-500">{overdueRecords.length}</span></header>
          {loading || pipelineLoading
            ? <div className="space-y-1.5">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-7 w-full" />)}</div>
            : overdueRecords.length
              ? <div className="space-y-1">{overdueRecords.map((item) => (
                <button key={`${item.kind}-${item.id}`} type="button" onClick={item.go} className={row}>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{item.title}</span><span className="block truncate text-[11px] text-slate-600">{item.action}</span></span>
                  <span className="shrink-0 text-right"><span className="block text-[11px] font-semibold text-rose-700">{parseTaskDate(item.date)?.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) || '—'}</span><span className="block text-[10px] text-slate-600">{item.kind}</span></span>
                </button>
              ))}</div>
              : <p className="text-sm text-slate-600">No overdue tasks or follow-ups.</p>}
        </section>

        <section aria-labelledby="deadlines-heading" className="workspace-home-widget ops-card">
          <header className="mb-3 flex items-center gap-2"><h2 id="deadlines-heading" className="flex-1 text-sm font-semibold">Upcoming deadlines</h2><span className="text-xs text-slate-500">Next 7 days</span></header>
          {deadlineError && <p role="alert" className="mb-2 text-sm text-rose-700">{deadlineError}</p>}
          {pipelineLoading || loading
            ? <div className="space-y-1.5">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-7 w-full" />)}</div>
            : upcomingDeadlines.length
              ? <div className="space-y-1">{upcomingDeadlines.map((item) => (
                <button key={`${item.kind}-${item.id}`} type="button" onClick={item.go} className={row}>
                  <span className="w-12 shrink-0 text-right text-xs font-semibold tabular-nums text-slate-600">{parseTaskDate(item.date)?.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) || '—'}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-800">{item.title}</span><span className="block truncate text-[11px] text-slate-600">{item.kind}</span></span>
                </button>
              ))}</div>
              : <p className="text-sm text-slate-600">No deadlines or follow-ups due this week.</p>}
        </section>

        <section aria-labelledby="my-tasks-heading" className="workspace-home-widget ops-card">
          <header className="mb-3 flex items-center gap-2"><h2 id="my-tasks-heading" className="flex-1 text-sm font-semibold">My tasks</h2><button type="button" onClick={goTasks} className="workspace-home-link rounded-md px-1.5 py-0.5 text-xs font-medium">View all</button></header>
          {loading ? <div className="space-y-1.5">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-6 w-full" />)}</div> : <div className="space-y-1">{body('tasks')}</div>}
        </section>

        <section aria-label="Grant pipeline metrics" className="workspace-home-kpis grid grid-cols-2 gap-4">
          {kpis.map((kpi) => (
            <button key={kpi.name} type="button" onClick={kpi.go} className="workspace-home-kpi ops-card flex flex-col justify-between text-left transition-colors">
              <span className="text-sm font-medium">{kpi.name}</span>
              {pipelineLoading ? <Skeleton className="mt-3 h-8 w-12" /> : <span className={`mt-3 block text-3xl font-medium leading-none tabular-nums ${kpi.emphasis === 'accent' ? 'text-brand-400' : kpi.emphasis === 'negative' ? 'text-rose-700' : kpi.emphasis === 'muted' ? 'text-slate-600' : ''}`}>{kpi.value}</span>}
              <span className="mt-2 text-xs">{kpi.hint}</span>
            </button>
          ))}
        </section>

        {editing && config.hidden.length > 0 && (
          <div className="workspace-home-widget ops-card flex flex-wrap items-center gap-2 border-dashed px-3 py-2 text-sm">
            Hidden widgets:
            {config.hidden.map((id) => <button key={id} type="button" onClick={() => toggleHidden(id)} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 hover:bg-brand-50 hover:text-brand-700"><Eye className="h-3 w-3" />{WIDGETS.find((item) => item[0] === id)?.[1]}</button>)}
          </div>
        )}

        <div className="workspace-home-widgets grid gap-4 lg:grid-cols-2">
          {visible.map((id) => {
            const title = WIDGETS.find((item) => item[0] === id)?.[1];
            return (
              <article key={id} draggable={editing} onDragStart={() => setDragId(id)} onDragOver={(event) => { if (editing) event.preventDefault(); }} onDrop={() => dropOn(id)} className={`workspace-home-widget ops-card ${WIDE.includes(id) ? 'lg:col-span-2' : ''} ${editing ? 'is-editing border-dashed' : ''}`}>
                <header className="workspace-home-widget-heading mb-3 flex items-center gap-2">
                  {editing && <GripVertical className="h-4 w-4 cursor-grab text-slate-300" aria-hidden />}
                  <h2 className="flex-1 text-sm font-semibold">{title}</h2>
                  {id === 'next' && <ProvenanceBadge kind="automated" />}
                  {!editing && viewAll[id] && <button type="button" onClick={viewAll[id]?.go} className="workspace-home-link rounded-md px-1.5 py-0.5 text-xs font-medium transition-colors">{viewAll[id]?.label}</button>}
                  {editing && <>
                    <button type="button" onClick={() => move(id, -1)} aria-label={`Move ${title} earlier`} className="workspace-home-edit-button rounded p-1"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => move(id, 1)} aria-label={`Move ${title} later`} className="workspace-home-edit-button rounded p-1"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => toggleHidden(id)} aria-label={`Hide ${title}`} className="workspace-home-edit-button rounded p-1"><EyeOff className="h-3.5 w-3.5" /></button>
                  </>}
                </header>
                {loading && ['tasks', 'activity', 'files', 'deadlines'].includes(id) ? <div className="space-y-1.5">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-6 w-full" />)}</div> : <div className="space-y-1">{body(id)}</div>}
              </article>
            );
          })}
        </div>
        {visible.length === 0 && <EmptyState icon={Headset} text="All optional widgets are hidden." action="Customize" onClick={() => setEditing(true)} />}
      </div>
    </main>
  );
};
