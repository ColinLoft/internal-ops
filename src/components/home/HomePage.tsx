import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CalendarDays, CalendarPlus, CheckCircle2, Circle, CircleDot, CircleEllipsis, CircleSlash, FileText, Flag, Flame, History, ListChecks, MapPin, MessageSquare, Paperclip, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { followWorkspaceLink, navigate as go } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { Skeleton } from '../common/Feedback';
import { workspaceApps } from '../navigation/workspaceDestinations';
import { CLOSED_GRANT_STAGES } from '../finance/grantShared';
import { buildAttention, type AttentionItem, type AttentionSources, type AttentionTone, attentionSummary } from './needsAttention';
import './home.css';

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
type TimelineItem = { id: string; date: string; time: string | null; title: string; detail: string; category?: string; href?: string; deadline: boolean };
type AttentionFilter = 'all' | AttentionTone;

const toneLabel: Record<AttentionTone, string> = { overdue: 'Overdue', blocked: 'Blocked', soon: 'Due soon', waiting: 'Awaiting response' };
const FILTER_ORDER: AttentionTone[] = ['overdue', 'blocked', 'soon', 'waiting'];
const ATTENTION_PREVIEW = 5;
const ACTIVITY_PAGE = 8;
const ACTIVITY_MORE = 40;
const ACTIVITY_MAX = 200;
const eventCategory: Record<string, string> = { standup: 'Standup', fundraiser: 'Fundraiser', community: 'Community', board: 'Board', personal: 'Personal' };
const ATTENTION_SOON_DAYS = 7;
const UPCOMING_DAYS = 14;
const GRANTS_PATH = '/company/grants';
const OPERATIONS_PATH = '/wildfire/deployments';
const NEW_TASK_PATH = '/programs/tasks?newTask=';
const MY_TASKS_PATH = '/programs/tasks?mine=1';
const statusIcon: Record<string, LucideIcon> = { in_progress: CircleDot, in_review: CircleEllipsis, blocked: CircleSlash, completed: CheckCircle2 };
const statusText = (status: string) => status.replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const atNoon = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`);
const monthDay = (date: string) => atNoon(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const formatTime = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  if (Number.isNaN(hours)) return time;
  return `${hours % 12 || 12}:${String(minutes || 0).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
};
const dayLabel = (date: string, today: string) => {
  const diff = Math.round((atNoon(date).getTime() - atNoon(today).getTime()) / 86400000);
  const full = atNoon(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return diff === 0 ? `Today · ${full}` : diff === 1 ? `Tomorrow · ${full}` : diff === -1 ? `Yesterday · ${full}` : full;
};
const stamp = (value: string, today: string) => {
  const date = new Date(value);
  if (iso(date) === today) return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const days = Math.max(1, Math.round((atNoon(today).getTime() - atNoon(iso(date)).getTime()) / 86400000));
  return days < 7 ? `${days}d ago` : monthDay(iso(date));
};
const activityIcon = (action: string): LucideIcon => {
  const text = action.toLowerCase();
  if (/attach|upload|file/.test(text)) return Paperclip;
  if (/comment|note|repl/.test(text)) return MessageSquare;
  if (/complet|done|closed/.test(text)) return CheckCircle2;
  if (/status|moved|stage/.test(text)) return CircleDot;
  if (/creat|added|new/.test(text)) return Plus;
  if (/delet|remov|archiv/.test(text)) return Trash2;
  return Pencil;
};
const isFileName = (detail: string | null) => Boolean(detail && /^[^\s/]+\.[a-z0-9]{2,5}$/i.test(detail.trim()));
const groupBy = <T,>(items: T[], key: (item: T) => string) => items.reduce<[string, T[]][]>((groups, item) => {
  const k = key(item);
  const last = groups[groups.length - 1];
  if (last && last[0] === k) last[1].push(item); else groups.push([k, [item]]);
  return groups;
}, []);
const scrollToSection = (id: string) => {
  const heading = document.getElementById(id);
  heading?.scrollIntoView?.({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  heading?.focus({ preventScroll: true });
};

const Panel: React.FC<{ id: string; title: string; sub?: React.ReactNode; actions?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ id, title, sub, actions, className = '', children }) => (
  <section aria-labelledby={id} className={`home-panel ${className}`}>
    <header className="home-panel-head">
      <div className="min-w-0">
        <h2 id={id} tabIndex={-1}>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="home-panel-actions">{actions}</div>}
    </header>
    {children}
  </section>
);

const Empty: React.FC<{ icon: LucideIcon; title: string; text: string; action?: { label: string; href?: string; onClick?: () => void } }> = ({ icon: Icon, title, text, action }) => (
  <div className="home-empty">
    <Icon aria-hidden="true" strokeWidth={1.5} />
    <div className="min-w-0">
      <p className="home-empty-title">{title}</p>
      <p className="home-empty-text">{text}</p>
    </div>
    {action && (action.href
      ? <a href={action.href} className="home-button" onClick={(event) => followWorkspaceLink(event, action.href!)}>{action.label}</a>
      : <button type="button" className="home-button" onClick={action.onClick}>{action.label}</button>)}
  </div>
);

export const HomePage: React.FC = () => {
  const { currentUser, users, calendarEvents, setActiveTab, setIsAddEventOpen } = useWorkspace();
  const [myTasks, setMyTasks] = useState<MyTask[]>([]);
  const [taskCount, setTaskCount] = useState<number | null>(null);
  const [myOverdue, setMyOverdue] = useState<number | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [activityLimit, setActivityLimit] = useState(ACTIVITY_PAGE);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityFull, setActivityFull] = useState(false);
  const [attentionSources, setAttentionSources] = useState<AttentionSources>({ grants: [], reports: [], tasks: [], requests: [], tickets: [] });
  const [approvals, setApprovals] = useState<number | null>(null);
  const [sourceErrors, setSourceErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAllAttention, setShowAllAttention] = useState(false);
  const [filter, setFilter] = useState<AttentionFilter>('all');

  const goTasks = useCallback(() => go('/programs/tasks'), []);
  const goMyTasks = useCallback(() => go(MY_TASKS_PATH), []);
  const addEvent = useCallback(() => { setActiveTab('calendar'); setIsAddEventOpen(true); }, [setActiveTab, setIsAddEventOpen]);

  useEffect(() => {
    let active = true;
    let generation = 0;
    const load = async (request: number) => {
      const today = iso(new Date());
      const horizon = iso(new Date(Date.now() + UPCOMING_DAYS * 86400000));
      const open = '(completed,done,cancelled)';
      const closedGrants = `(${CLOSED_GRANT_STAGES.join(',')})`;
      const [programs, operations, reports, approvalRows, attentionGrants, requests, overduePrograms, overdueOperations, attentionTasks, newTickets] = await Promise.all([
        supabase.from('program_tasks').select('id,title,status,priority,due_date', { count: 'exact' }).or(`assignee_id.eq.${currentUser.id},assigned_ids.cs.{${currentUser.id}}`).not('status', 'in', open).order('due_date', { nullsFirst: false }),
        supabase.from('operation_tasks').select('id,title,status,priority,due_date', { count: 'exact' }).eq('assignee_id', currentUser.id).not('status', 'in', open).order('due_date', { nullsFirst: false }),
        supabase.from('grant_reports').select('id,grant_id,title,due_date,status').eq('is_test', false).in('status', ['upcoming', 'overdue']).lte('due_date', horizon).order('due_date', { ascending: true }).limit(20),
        supabase.from('operation_approvals').select('id', { count: 'exact', head: true }).eq('reviewer_id', currentUser.id).in('status', ['pending', 'requested']),
        supabase.from('grants').select('id,name,owner_id,next_action,next_follow_up_at,decision_due_at,term_end,stage').eq('is_test', false).not('stage', 'in', closedGrants).or(`next_follow_up_at.lte.${horizon},decision_due_at.lte.${horizon},term_end.lte.${horizon}`).order('next_follow_up_at', { nullsFirst: false }).limit(200),
        supabase.from('flown_records').select('id,title,created_by,created_at,due_at', { count: 'exact' }).eq('module_key', 'requests').eq('owner_id', currentUser.id).eq('status', 'requested').eq('is_test', false).is('archived_at', null).is('deleted_at', null).limit(50),
        supabase.from('program_tasks').select('id', { count: 'exact', head: true }).or(`assignee_id.eq.${currentUser.id},assigned_ids.cs.{${currentUser.id}}`).not('status', 'in', open).lt('due_date', today),
        supabase.from('operation_tasks').select('id', { count: 'exact', head: true }).eq('assignee_id', currentUser.id).not('status', 'in', open).lt('due_date', today),
        supabase.from('program_tasks').select('id,title,status,due_date,assignee_id,assigned_ids,notes,updated_at').eq('is_test', false).or(`status.eq.blocked,and(due_date.lt.${today},status.not.in.${open})`).limit(200),
        supabase.from('support_tickets').select('id,ticket_number,subject,organization_name,assignee_id,created_at').eq('is_test', false).eq('status', 'new').order('created_at').limit(50),
      ]);
      if (!active || request !== generation) return;
      setSourceErrors([
        ...[['Tasks', programs.error], ['Operations tasks', operations.error], ['Grant reports', reports.error], ['Approvals', approvalRows.error], ['Grants', attentionGrants.error], ['Requests', requests.error], ['Overdue tasks', overduePrograms.error], ['Overdue operations tasks', overdueOperations.error], ['Blocked and overdue team tasks', attentionTasks.error], ['Support tickets', newTickets.error]]
          .flatMap(([label, error]) => error ? [`${label} could not be loaded: ${(error as { message: string }).message}`] : []),
        ...([programs, operations, overduePrograms, overdueOperations, approvalRows, requests].some((result) => result.count == null && !result.error) ? ['Some record counts could not be verified.'] : []),
      ]);
      setTaskCount(typeof programs.count === 'number' && typeof operations.count === 'number' ? programs.count + operations.count : null);
      setMyOverdue(typeof overduePrograms.count === 'number' && typeof overdueOperations.count === 'number' ? overduePrograms.count + overdueOperations.count : null);
      setApprovals(typeof approvalRows.count === 'number' ? approvalRows.count : null);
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

  // The feed loads on its own so View all can fetch more without reloading the rest of Home.
  useEffect(() => {
    let active = true;
    let generation = 0;
    const load = async (request: number) => {
      const { data, error } = await supabase.from('entity_activity').select('id,entity_type,entity_id,action,detail,created_by,created_at').eq('is_test', false).order('created_at', { ascending: false }).limit(activityLimit);
      if (error) throw new Error(`Activity could not be loaded: ${error.message}`);
      const named = await withActivityNames((data || []) as Activity[]);
      if (!active || request !== generation) return;
      setActivity(named);
      setActivityFull((data || []).length < activityLimit || activityLimit >= ACTIVITY_MAX);
      setActivityError(null);
      setActivityLoading(false);
    };
    const refresh = () => { const request = ++generation; void load(request).catch((error: unknown) => { if (active && request === generation) { setActivityError(error instanceof Error ? error.message : 'Activity could not be loaded.'); setActivityLoading(false); } }); };
    refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', onVisible);
    return () => {
      active = false;
      window.removeEventListener('focus', onVisible);
    };
  }, [activityLimit]);

  const today = iso(new Date());
  const soonEnd = iso(new Date(Date.now() + ATTENTION_SOON_DAYS * 86400000));
  const upcomingEnd = iso(new Date(Date.now() + UPCOMING_DAYS * 86400000));
  const nameOf = useCallback((id: string | null) => (id === currentUser.id ? 'You' : users.find((user) => user.id === id)?.name || null), [users, currentUser.id]);
  const allAttention: AttentionItem[] = useMemo(() => buildAttention(attentionSources, today, currentUser.id, nameOf, UPCOMING_DAYS), [attentionSources, today, currentUser.id, nameOf]);
  // Deadlines due this week need action now; later ones belong on the timeline. Each shows in one place only.
  const attentionItems = useMemo(() => allAttention.filter((item) => item.tone !== 'soon' || !item.date || item.date <= soonEnd), [allAttention, soonEnd]);
  const laterDeadlines = useMemo(() => allAttention.filter((item) => item.tone === 'soon' && item.date && item.date > soonEnd), [allAttention, soonEnd]);
  const counts = FILTER_ORDER.reduce((all, tone) => ({ ...all, [tone]: attentionItems.filter((item) => item.tone === tone).length }), {} as Record<AttentionTone, number>);
  const filtered = filter === 'all' ? attentionItems : attentionItems.filter((item) => item.tone === filter);
  const shownAttention = showAllAttention ? filtered : filtered.slice(0, ATTENTION_PREVIEW);

  const timeline: TimelineItem[] = useMemo(() => {
    const nowTime = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
    const events = calendarEvents
      .filter((event) => (event.date > today && event.date <= upcomingEnd) || (event.date === today && (event.endTime || event.startTime) >= nowTime))
      .map((event): TimelineItem => ({ id: `event-${event.id}`, date: event.date, time: event.startTime || null, title: event.title, detail: event.location || (event.isCall ? 'Call' : ''), category: eventCategory[event.category], deadline: false }));
    const deadlines = laterDeadlines.map((item): TimelineItem => ({ id: item.id, date: item.date as string, time: null, title: item.title, detail: `${item.kind} · ${item.happened.split(' · ')[0]}`, href: item.href, deadline: true }));
    return [...events, ...deadlines].sort((a, b) => `${a.date}${a.time ?? '99'}`.localeCompare(`${b.date}${b.time ?? '99'}`));
  }, [calendarEvents, today, upcomingEnd, laterDeadlines]);
  const shownTimeline = timeline.slice(0, 6);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = currentUser.name?.trim().split(/\s+/)[0] || '';
  const dateLine = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const quickLinks = [...workspaceApps.map(({ path, label, icon }) => ({ path, label, icon })), { path: OPERATIONS_PATH, label: 'Stations', icon: Flame }];
  const verified = !loading && !sourceErrors.length;
  const known = (value: number | null) => (loading || value === null ? null : value);
  const overdueFigure = verified ? counts.overdue : null;
  const userName = (id: string | null) => (id === currentUser.id ? 'You' : users.find((user) => user.id === id)?.name || 'Someone');
  const nextUp = timeline[0];

  const summary: { key: string; label: string; value: number | null; sub: string; alert?: boolean; pressed?: boolean; onClick: () => void }[] = [
    { key: 'overdue', label: 'Overdue', value: overdueFigure, sub: 'Needs attention', alert: Boolean(overdueFigure), pressed: filter === 'overdue', onClick: () => { setFilter((value) => (value === 'overdue' ? 'all' : 'overdue')); setShowAllAttention(false); scrollToSection('needs-attention-title'); } },
    { key: 'tasks', label: 'My tasks', value: known(taskCount), sub: myOverdue ? `Currently assigned · ${myOverdue} late` : 'Currently assigned', onClick: goMyTasks },
    { key: 'upcoming', label: 'Upcoming', value: loading ? null : timeline.length, sub: 'Events and deadlines, 14 days', onClick: () => setActiveTab('calendar') },
  ];

  const attentionSub = loading ? 'Checking grants, tasks, requests and support…'
    : sourceErrors.length ? 'Some sources could not be checked, so this list may be incomplete.'
      : attentionItems.length ? attentionSummary(counts.overdue, counts.blocked + counts.waiting, counts.soon)
        : 'Nothing is overdue, blocked or waiting on anyone.';

  return (
    <main data-onboarding-target="home-overview" className="flown-home min-w-0 flex-1 overflow-y-auto">
      <div className="flown-home-frame">
        <header className="home-welcome">
          <div className="min-w-0">
            <h1>{firstName ? `${greeting}, ${firstName}` : greeting}</h1>
            <p className="home-date">{dateLine}</p>
          </div>
          <nav aria-label="Workspace shortcuts" className="home-shortcuts">
            {quickLinks.map(({ path, label, icon: Icon }) => (
              <a key={path} href={path} className="home-shortcut" onClick={(event) => followWorkspaceLink(event, path)}>
                <Icon aria-hidden="true" strokeWidth={1.75} />{label}
              </a>
            ))}
          </nav>
        </header>

        <div role="group" aria-label="Summary" className="home-summary">
          {summary.map((item) => (
            <button key={item.key} type="button" className="home-summary-cell" data-alert={item.alert || undefined} aria-pressed={item.key === 'overdue' ? item.pressed : undefined} onClick={item.onClick}>
              <span className="home-summary-label">{item.label}</span>
              <span className="home-summary-value">{item.value === null ? (loading ? <Skeleton className="h-7 w-8" /> : <span aria-label="Unknown">—</span>) : item.value}</span>
              <span className="home-summary-sub">{item.sub}</span>
            </button>
          ))}
        </div>

        {sourceErrors.length > 0 && (
          <div role="alert" className="home-notice">
            <AlertTriangle aria-hidden="true" />
            <ul>{sourceErrors.map((error) => <li key={error}>{error}</li>)}</ul>
          </div>
        )}

        <div className="home-grid">
          <div className="home-col home-col-main">
            <Panel id="needs-attention-title" title="Needs attention" sub={attentionSub} className="home-attention" actions={approvals ? <span className="home-aside">{approvals} operation {approvals === 1 ? 'approval' : 'approvals'} waiting on you</span> : undefined}>
              {!loading && attentionItems.length > 0 && (
                <div role="group" aria-label="Filter attention items" className="home-filters">
                  {(['all', ...FILTER_ORDER.filter((tone) => counts[tone] > 0)] as AttentionFilter[]).map((tone) => (
                    <button key={tone} type="button" aria-pressed={filter === tone} data-tone={tone} className="home-filter" onClick={() => { setFilter(tone); setShowAllAttention(false); }}>
                      {tone !== 'all' && <i aria-hidden="true" />}{tone === 'all' ? 'All' : toneLabel[tone]}<b>{tone === 'all' ? attentionItems.length : counts[tone]}</b>
                    </button>
                  ))}
                </div>
              )}
              {loading ? <div className="home-rows">{[0, 1, 2].map((index) => <Skeleton key={index} className="mx-5 my-3 h-11" />)}</div> : attentionItems.length ? (
                <>
                  <ul id="home-attention-items" className="home-rows">{shownAttention.map((item) => (
                    <li key={item.id} className="home-att-row" data-tone={item.tone}>
                        <span className="home-att-main">
                          {/* The title link covers the whole row, so the row opens the record and Follow up stays its own control. */}
                          <a href={item.href} onClick={(event) => followWorkspaceLink(event, item.href)} className="home-att-title">{item.title}</a>
                          <span className="home-att-meta"><span className="home-att-status"><i aria-hidden="true" />{toneLabel[item.tone]}</span><span>{item.kind} · {item.happened}</span></span>
                        </span>
                        <span className="home-att-next">
                          <span>{item.next}</span>
                          <span className="home-att-owner">Handling: <span data-unowned={item.owner === 'Nobody yet' || undefined}>{item.owner}</span></span>
                        </span>
                        <a href={item.href} onClick={(event) => followWorkspaceLink(event, item.href)} className="home-att-action" aria-label={`${item.action}: ${item.title}`}>{item.action}<ArrowRight aria-hidden="true" /></a>
                    </li>
                  ))}</ul>
                  {filtered.length > ATTENTION_PREVIEW && (
                    <button type="button" onClick={() => setShowAllAttention((value) => !value)} aria-expanded={showAllAttention} aria-controls="home-attention-items" className="home-more">
                      {showAllAttention ? 'Show fewer' : `Show all ${filtered.length}`}
                    </button>
                  )}
                </>
              ) : (
                <div className="home-clear">
                  {sourceErrors.length ? <AlertTriangle aria-hidden="true" data-warn /> : <CheckCircle2 aria-hidden="true" />}
                  <p>{sourceErrors.length ? 'Attention items could not be verified. See the loading errors above.' : nextUp ? <>You’re all clear. Next up: <b>{nextUp.title}</b>, {monthDay(nextUp.date)}.</> : 'You’re all clear. Nothing is scheduled in the next two weeks.'}</p>
                  {!sourceErrors.length && <a href={GRANTS_PATH} className="home-link" onClick={(event) => followWorkspaceLink(event, GRANTS_PATH)}>Review grants</a>}
                </div>
              )}
            </Panel>

            <Panel id="home-tasks-title" title="My tasks" sub={loading ? undefined : taskCount === null ? 'Count unavailable' : taskCount ? `${taskCount} open${myOverdue ? ` · ${myOverdue} overdue` : ''}` : undefined}
              actions={<>
                <a href={NEW_TASK_PATH} className="home-icon-button" aria-label="New task" title="New task" onClick={(event) => followWorkspaceLink(event, NEW_TASK_PATH)}><Plus aria-hidden="true" /></a>
                <button type="button" className="home-link" onClick={goTasks}>View all<ArrowRight aria-hidden="true" /></button>
              </>}>
              {loading ? <div className="home-rows">{[0, 1, 2].map((index) => <Skeleton key={index} className="mx-5 my-2.5 h-6" />)}</div>
                : !myTasks.length && sourceErrors.length ? <Empty icon={AlertTriangle} title="Tasks could not be verified" text="See the loading errors above, then try again." />
                  : myTasks.length ? (
                    <ul className="home-rows">{myTasks.slice(0, 6).map((task) => {
                      const Icon = statusIcon[task.status] || Circle;
                      const late = Boolean(task.due_date && task.due_date < today);
                      const href = task.source === 'program' ? `/programs/task/${task.id}` : '/programs/tasks';
                      return (
                        <li key={`${task.source}-${task.id}`}>
                          <a href={href} className="home-task-row" data-status={task.status} onClick={(event) => followWorkspaceLink(event, href)}>
                            <Icon aria-hidden="true" className="home-task-status" strokeWidth={1.75} />
                            <span className="home-task-title">{task.title}<span className="sr-only">, {statusText(task.status)}</span></span>
                            <span className="home-task-state">{statusText(task.status)}</span>
                            <span className="home-task-priority" data-priority={task.priority}>{statusText(task.priority || 'none')}</span>
                            <span className="home-task-due" data-late={late || undefined}>{task.due_date ? monthDay(task.due_date) : 'No date'}</span>
                          </a>
                        </li>
                      );
                    })}</ul>
                  ) : <Empty icon={ListChecks} title="Nothing assigned to you" text="Tasks assigned to you will appear here." action={{ label: 'New task', href: NEW_TASK_PATH }} />}
            </Panel>
          </div>

          <div className="home-col home-col-side">
            <Panel id="home-upcoming-title" title="Upcoming" sub="Next two weeks" className="home-upcoming"
              actions={<>
                <button type="button" className="home-icon-button" aria-label="New event" title="New event" onClick={addEvent}><CalendarPlus aria-hidden="true" /></button>
                <button type="button" className="home-link" onClick={() => setActiveTab('calendar')}>Calendar<ArrowRight aria-hidden="true" /></button>
              </>}>
              {shownTimeline.length ? (
                <ol className="home-timeline">{groupBy(shownTimeline, (item) => item.date).map(([date, items]) => (
                  <li key={date} className="home-day" data-today={date === today || undefined}>
                    <p className="home-day-label">{dayLabel(date, today)}</p>
                    <ul>{items.map((item) => {
                      const content = <>
                        <span className="home-event-time">{item.deadline ? 'Due' : item.time ? formatTime(item.time) : 'All day'}</span>
                        <span className="min-w-0">
                          <span className="home-event-title">{item.deadline && <Flag aria-hidden="true" />}{item.title}</span>
                          {item.deadline ? <span className="home-event-detail">{item.detail}</span> : (item.category || item.detail) && <span className="home-event-detail">{item.category}{item.category && item.detail && <span aria-hidden="true">·</span>}{item.detail && <><MapPin aria-hidden="true" />{item.detail}</>}</span>}
                        </span>
                      </>;
                      return <li key={item.id}>{item.href
                        ? <a href={item.href} className="home-event" data-deadline onClick={(event) => followWorkspaceLink(event, item.href!)}>{content}</a>
                        : <button type="button" className="home-event" onClick={() => setActiveTab('calendar')}>{content}</button>}</li>;
                    })}</ul>
                  </li>
                ))}</ol>
              ) : <Empty icon={CalendarDays} title="Nothing scheduled" text="No events or deadlines in the next two weeks." action={{ label: 'Add event', onClick: addEvent }} />}
              {timeline.length > shownTimeline.length && <button type="button" className="home-more" onClick={() => setActiveTab('calendar')}>{timeline.length - shownTimeline.length} more in the calendar</button>}
            </Panel>

            <Panel id="home-activity-title" title="Recent activity" className="home-activity"
              actions={!activityLoading && !activityError && !activityFull ? <button type="button" className="home-link" aria-controls="home-activity-feed" onClick={() => setActivityLimit((limit) => Math.min(ACTIVITY_MAX, limit === ACTIVITY_PAGE ? ACTIVITY_MORE : limit + ACTIVITY_MORE))}>{activityLimit === ACTIVITY_PAGE ? 'View all' : 'Load more'}<ArrowRight aria-hidden="true" /></button> : undefined}>
              {activityLoading ? <div className="home-rows">{[0, 1, 2].map((index) => <Skeleton key={index} className="mx-5 my-2.5 h-6" />)}</div> : activityError && !activity.length ? <Empty icon={AlertTriangle} title="Activity could not be loaded" text={activityError} /> : activity.length ? (
                <ol id="home-activity-feed" className="home-feed" tabIndex={0} aria-label="Recent activity entries">{groupBy(activity, (item) => iso(new Date(item.created_at))).map(([date, items]) => (
                  <li key={date}>
                    <p className="home-day-label">{dayLabel(date, today).split(' · ')[0]}</p>
                    <ul>{items.map((item) => {
                      const Icon = activityIcon(item.action);
                      const body = <>
                        <Icon aria-hidden="true" className="home-feed-icon" strokeWidth={1.75} />
                        <span className="home-feed-text">
                          <span><b>{userName(item.created_by)}</b> {item.action.toLowerCase()} {item.name ? <><span className="home-feed-on">on</span> <b>{item.name}</b></> : `a ${item.entity_type}`}</span>
                          {item.detail && (isFileName(item.detail)
                            ? <span className="home-file"><FileText aria-hidden="true" />{item.detail}</span>
                            : <span className="home-feed-detail">{item.detail}</span>)}
                        </span>
                        <time dateTime={item.created_at} className="home-feed-time">{stamp(item.created_at, today)}</time>
                      </>;
                      return <li key={item.id}>{item.path
                        ? <a href={item.path} className="home-feed-row" onClick={(event) => followWorkspaceLink(event, item.path!)}>{body}</a>
                        : <div className="home-feed-row">{body}</div>}</li>;
                    })}</ul>
                  </li>
                ))}</ol>
              ) : <Empty icon={History} title="No activity yet" text="Changes to projects, tasks, grants and tickets show up here." />}
            </Panel>
          </div>
        </div>
      </div>
    </main>
  );
};
