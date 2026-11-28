import type { CalendarEntry } from './taskEvents';

export type ComplianceDeadlineRecord = {
  id: string;
  title: string;
  deadline_type: 'sponsor_report' | 'renewal' | 'event';
  due_date: string;
  notes: string;
  status: 'open' | 'completed';
};

export type GrantReportDeadlineRecord = {
  id: string;
  grant_id: string;
  title: string;
  due_date: string | null;
  status: 'upcoming' | 'overdue';
};

const allDayEntry = (id: string, title: string, date: string, description: string): CalendarEntry => ({
  id,
  title,
  description,
  date,
  startTime: '00:00',
  endTime: '23:59',
  isAllDay: true,
  scope: 'team',
  category: 'community',
  createdBy: '',
});

const complianceStatus = (
  status: ComplianceDeadlineRecord['status'],
  dueDate: string,
  today: string,
): NonNullable<CalendarEntry['deadlineStatus']> => status === 'completed' ? 'completed' : dueDate < today ? 'overdue' : 'open';

export const complianceCalendarEntries = (
  deadlines: ComplianceDeadlineRecord[],
  grantReports: GrantReportDeadlineRecord[],
  today: string,
): CalendarEntry[] => [
  ...deadlines.map((deadline) => ({
    ...allDayEntry(`compliance:${deadline.id}`, deadline.title, deadline.due_date, deadline.notes),
    deadlineId: deadline.id,
    deadlineType: deadline.deadline_type,
    deadlineStatus: complianceStatus(deadline.status, deadline.due_date, today),
  })),
  ...grantReports.filter((report) => report.due_date).map((report) => ({
    ...allDayEntry(`grant-report:${report.id}`, report.title, report.due_date!, 'Grant report deadline'),
    grantReportId: report.id,
    grantId: report.grant_id,
    deadlineType: 'grant_report',
    deadlineStatus: report.status === 'overdue' || report.due_date! < today ? 'overdue' as const : 'open' as const,
  })),
];
