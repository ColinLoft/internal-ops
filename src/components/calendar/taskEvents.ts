import type { CalendarEvent } from '../../types';
import type { TaskRow } from '../programs/TasksViews';
import { assignedIds, plainTaskNotes } from '../programs/taskFields';

export type CalendarEntry = CalendarEvent & { taskId?: string; legalHref?: string; makeHref?: string };
export type TaskDeadline = Pick<TaskRow, 'id' | 'title' | 'due_date' | 'notes' | 'assigned_ids' | 'assignee_id'>;

export function taskCalendarEntries(tasks: TaskDeadline[]): CalendarEntry[] {
  return tasks.filter((task) => task.due_date).map((task) => ({
    id: `task:${task.id}`,
    taskId: task.id,
    title: task.title,
    description: plainTaskNotes(task.notes),
    date: task.due_date!,
    startTime: '00:00',
    endTime: '23:59',
    isAllDay: true,
    scope: 'team',
    category: 'community',
    attendees: assignedIds(task),
    createdBy: '',
  }));
}

export type LegalDeadline = { id: string; title: string; kind: string; due_on: string; owner_id: string | null; notes: string | null };

/** Open legal deadlines appear as all-day entries that open in Legal. */
export function legalCalendarEntries(deadlines: LegalDeadline[]): CalendarEntry[] {
  return deadlines.filter((row) => row.due_on).map((row) => ({
    id: `legal:${row.id}`,
    legalHref: `/legal/deadlines?focus=${row.id}`,
    title: row.title,
    description: row.notes || undefined,
    date: row.due_on,
    startTime: '00:00',
    endTime: '23:59',
    isAllDay: true,
    scope: 'team',
    category: 'community',
    attendees: row.owner_id ? [row.owner_id] : [],
    createdBy: '',
  }));
}

export type MakeDeadline = { id: string; title: string; due_date: string; owner_id: string | null; section: string };
const makeDeadlineSections = new Set(['production','work-orders','testing','maintenance','machines']);
export function makeCalendarEntries(deadlines: MakeDeadline[]): CalendarEntry[] {
  return deadlines.filter(row => row.due_date && makeDeadlineSections.has(row.section)).map(row => ({
    id: `make:${row.section}:${row.id}`,
    makeHref: `/make/${row.section}/${row.id}`,
    title: row.title,
    date: row.due_date,
    startTime: '00:00',
    endTime: '23:59',
    isAllDay: true,
    scope: 'team',
    category: 'community',
    attendees: row.owner_id ? [row.owner_id] : [],
    createdBy: '',
  }));
}
