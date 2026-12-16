import { shortDate } from '../../lib/dates';
export type AttentionTone = 'overdue' | 'blocked' | 'waiting' | 'soon';
export type AttentionItem = { id: string; kind: string; title: string; happened: string; owner: string; next: string; href: string; tone: AttentionTone; date: string | null; mine: boolean; action: string };

type GrantRow = { id: string; name: string; owner_id: string | null; next_action: string | null; next_follow_up_at: string | null; decision_due_at: string | null; term_end: string | null; stage: string };
type ReportRow = { id: string; grant_id: string; title: string; due_date: string };
type TaskRow = { id: string; title: string; status: string; due_date: string | null; assignee_id: string | null; assigned_ids?: string[] | null; notes?: string | null; updated_at: string };
type RequestRow = { id: string; title: string; created_by: string | null; created_at: string; due_at: string | null };
type TicketRow = { id: string; ticket_number: number | null; subject: string; organization_name: string | null; assignee_id: string | null; created_at: string };
export type AttentionSources = { grants: GrantRow[]; reports: ReportRow[]; tasks: TaskRow[]; requests: RequestRow[]; tickets: TicketRow[] };

const TONE_RANK: Record<AttentionTone, number> = { overdue: 0, blocked: 1, waiting: 2, soon: 3 };
const dayMs = 86400000;
const atNoon = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).getTime();
const short = (date: string) => shortDate(date);
const daysBetween = (from: string, to: string) => Math.round((atNoon(to) - atNoon(from)) / dayMs);
const ago = (days: number) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);
const within = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);
const firstLine = (text: string | null | undefined) => (text || '').replace(/<[^>]+>/g, ' ').split(/\n|\.\s/)[0].trim().slice(0, 120);

/** Turns raw records into one list where each item says what happened, who is handling it and what happens next. */
export const buildAttention = (sources: AttentionSources, today: string, me: string, nameOf: (id: string | null) => string | null, horizonDays = 14): AttentionItem[] => {
  const owner = (id: string | null) => (id ? nameOf(id) || 'Someone without access' : 'Nobody yet');
  const items: AttentionItem[] = [];
  const grantOwner = new Map(sources.grants.map((grant) => [grant.id, grant.owner_id]));

  sources.grants.forEach((grant) => {
    const next = grant.next_action?.trim() || 'Set a next action';
    const follow = grant.next_follow_up_at;
    if (follow && follow < today) {
      items.push({ id: `grant-${grant.id}`, kind: 'Grant', title: grant.name, happened: `Follow-up was due ${short(follow)} · ${ago(daysBetween(follow, today))}`, owner: owner(grant.owner_id), next, href: `/company/grants/${grant.id}`, tone: 'overdue', date: follow, mine: grant.owner_id === me, action: 'Follow up' });
      return;
    }
    const upcoming = ([[follow, 'Follow-up due'], [grant.decision_due_at, 'Decision expected'], [grant.term_end, 'Grant term ends']] as const)
      .filter(([date]) => date && date >= today && daysBetween(today, date) <= horizonDays)
      .sort(([a], [b]) => String(a).localeCompare(String(b)))[0];
    if (upcoming) {
      const [date, label] = upcoming as [string, string];
      items.push({ id: `grant-${grant.id}`, kind: 'Grant', title: grant.name, happened: `${label} ${short(date)} · ${within(daysBetween(today, date))}`, owner: owner(grant.owner_id), next, href: `/company/grants/${grant.id}`, tone: 'soon', date, mine: grant.owner_id === me, action: 'Prepare' });
    }
  });

  sources.reports.forEach((report) => {
    const late = report.due_date < today;
    if (!late && daysBetween(today, report.due_date) > horizonDays) return;
    const ownerId = grantOwner.get(report.grant_id) ?? null;
    items.push({ id: `report-${report.id}`, kind: 'Grant report', title: report.title, happened: late ? `Report was due ${short(report.due_date)} · ${ago(daysBetween(report.due_date, today))}` : `Report due ${short(report.due_date)} · ${within(daysBetween(today, report.due_date))}`, owner: owner(ownerId), next: late ? 'Submit the report or agree a new date with the funder' : 'Draft and submit the report', href: `/company/grants/${report.grant_id}?tab=funding`, tone: late ? 'overdue' : 'soon', date: report.due_date, mine: ownerId === me, action: 'Review report' });
  });

  sources.tasks.forEach((task) => {
    const assignee = task.assignee_id || task.assigned_ids?.[0] || null;
    const mine = task.assignee_id === me || Boolean(task.assigned_ids?.includes(me));
    const href = `/programs/task/${task.id}`;
    const overdueDate = task.due_date && task.due_date < today ? task.due_date : null;
    const dueText = overdueDate ? `Was due ${short(overdueDate)} · ${ago(daysBetween(overdueDate, today))}` : '';
    if (task.status === 'blocked') {
      items.push({ id: `task-${task.id}`, kind: 'Task', title: task.title, happened: dueText ? `${dueText} · Blocked` : `Blocked since ${short(task.updated_at)}`, owner: owner(assignee), next: firstLine(task.notes) || 'Write down what is blocking it and who can clear it', href, tone: overdueDate ? 'overdue' : 'blocked', date: task.due_date, mine, action: 'Unblock' });
    } else if (overdueDate) {
      items.push({ id: `task-${task.id}`, kind: 'Task', title: task.title, happened: dueText, owner: owner(assignee), next: 'Finish it or set a new due date', href, tone: 'overdue', date: overdueDate, mine, action: 'Update task' });
    }
  });

  sources.requests.forEach((request) => {
    const overdueDate = request.due_at && request.due_at < today ? request.due_at : null;
    items.push({ id: `request-${request.id}`, kind: 'Request', title: request.title, happened: overdueDate ? `Review was due ${short(overdueDate)} · ${ago(daysBetween(overdueDate, today))}` : `${owner(request.created_by)} asked ${ago(Math.max(0, daysBetween(request.created_at, today)))}`, owner: owner(me), next: 'Approve or decline it', href: `/engineering/flown/requests?record=${request.id}`, tone: overdueDate ? 'overdue' : 'waiting', date: request.due_at, mine: true, action: 'Review' });
  });

  sources.tickets.forEach((ticket) => {
    items.push({ id: `ticket-${ticket.id}`, kind: 'Support', title: `FL-${ticket.ticket_number ?? '?'} ${ticket.subject}`, happened: `New ticket${ticket.organization_name ? ` from ${ticket.organization_name}` : ''}, opened ${ago(Math.max(0, daysBetween(ticket.created_at, today)))}`, owner: owner(ticket.assignee_id), next: ticket.assignee_id ? 'Triage it and reply' : 'Assign an owner and triage it', href: `/help?ticket=${ticket.id}`, tone: 'waiting', date: null, mine: ticket.assignee_id === me, action: ticket.assignee_id ? 'Triage' : 'Assign' });
  });

  return items.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || Number(b.mine) - Number(a.mine) || (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
export const attentionSummary = (overdue: number, needsAction: number, upcoming: number) => {
  const parts = [overdue ? `${overdue} overdue` : '', needsAction ? `${plural(needsAction, 'item needs', 'items need')} action` : '', upcoming ? `${plural(upcoming, 'item is', 'items are')} coming up in the next two weeks` : ''].filter(Boolean);
  return `${parts.join(', ') || 'Nothing needs action now'}.`;
};
