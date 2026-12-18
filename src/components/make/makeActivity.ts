import { pretty, text, type Row } from './makeModel';

export type ActivityKind = 'project' | 'task' | 'design' | 'order' | 'inspection' | 'document' | 'test' | 'quality' | 'stock' | 'other';
export type ActivityEvent = { key: string; at: string; actorId: string | null; verb: string; subject: string; detail: string; kind: ActivityKind; tone?: 'good' | 'bad' | 'warn'; href: string | null };

/** Table → [noun, Make section for its record page, kind]. */
const SOURCES: Record<string, [string, string | null, ActivityKind]> = {
  eng_projects: ['project', 'projects', 'project'],
  eng_project_entries: ['project log entry', null, 'project'],
  eng_project_files: ['project file', null, 'document'],
  eng_reviews: ['design review', 'reviews', 'design'],
  make_products: ['product', 'products', 'design'],
  make_design_revisions: ['design revision', 'design-revisions', 'design'],
  make_assemblies: ['assembly', 'assemblies', 'design'],
  make_boms: ['bill of materials', 'bom', 'design'],
  make_bom_revisions: ['BOM revision', 'bom-revisions', 'design'],
  make_bom_lines: ['BOM line', null, 'design'],
  make_machines: ['machine', 'machines', 'order'],
  make_jobs: ['production job', 'production', 'order'],
  make_work_orders: ['work order', 'work-orders', 'order'],
  make_maintenance: ['maintenance record', 'maintenance', 'order'],
  make_tests: ['test plan', 'testing', 'test'],
  make_test_results: ['test result', 'test-results', 'test'],
  make_inspections: ['inspection', 'inspections', 'inspection'],
  make_ncrs: ['nonconformance report', 'ncrs', 'quality'],
  make_documents: ['document', 'files', 'document'],
  make_document_versions: ['document version', 'versions', 'document'],
  inventory_parts: ['part', 'parts', 'stock'],
  inventory_stock_movements: ['stock movement', null, 'stock'],
  inventory_purchase_requests: ['purchase request', null, 'stock'],
  inventory_suppliers: ['supplier', 'suppliers', 'stock'],
};

const obj = (value: unknown) => (value && typeof value === 'object' ? value as Record<string, unknown> : {});
const changed = (before: Record<string, unknown>, after: Record<string, unknown>, key: string) => key in after && text(before[key]) !== text(after[key]);
const GOOD = new Set(['completed', 'passed', 'approved', 'closed', 'received', 'pass']);
const BAD = new Set(['failed', 'rejected', 'fail', 'blocked', 'cancelled', 'declined']);

/** One readable line for a row of make_audit. Only what the stored before/after rows prove is said. */
export function describeAudit(row: Row): ActivityEvent {
  const source = text(row.source);
  const [noun, section, kind] = SOURCES[source] ?? [pretty(source.replace(/^(make|eng|inventory)_/, '')).toLowerCase(), null, 'other' as ActivityKind];
  const before = obj(row.before_row), after = obj(row.after_row);
  const action = text(row.action);
  const label = text(row.label);
  const base = { key: `a${text(row.id)}`, at: text(row.occurred_at), actorId: text(row.actor_id) || null, kind,
    href: action !== 'delete' && section && row.record_id ? `/make/${section}/${text(row.record_id)}` : null };
  const subject = source === 'make_test_results' || source === 'inventory_stock_movements' || source === 'inventory_purchase_requests' ? noun : `${noun} ${label}`;
  if (action === 'insert') {
    if (source === 'make_document_versions' || source === 'eng_project_files') return { ...base, verb: 'uploaded', subject: source === 'eng_project_files' ? label : `revision ${label}`, detail: noun, tone: undefined };
    if (source === 'make_test_results') { const outcome = text(after.outcome); return { ...base, verb: 'recorded a', subject: 'test result', detail: pretty(outcome), tone: GOOD.has(outcome) ? 'good' : BAD.has(outcome) ? 'bad' : 'warn' }; }
    if (source === 'make_ncrs') return { ...base, verb: 'opened', subject, detail: '', tone: 'bad' };
    if (source === 'eng_project_entries') return { ...base, verb: text(after.kind) === 'milestone' ? 'logged a milestone' : 'posted a project update', subject: '', detail: label.slice(0, 90) };
    return { ...base, verb: 'created', subject, detail: '' };
  }
  if (action === 'delete') return { ...base, verb: 'deleted', subject, detail: '' };
  for (const key of ['state', 'status', 'outcome']) {
    if (changed(before, after, key)) {
      const next = text(after[key]);
      const verb = key === 'state' && next === 'submitted' ? 'submitted' : key === 'state' && (next === 'approved' || next === 'rejected') ? next
        : source === 'make_inspections' && ['passed', 'failed', 'conditional', 'requires_rework'].includes(next) ? 'completed'
          : source === 'make_ncrs' && next === 'closed' ? 'closed' : 'moved';
      const detail = verb === 'moved' ? `to ${pretty(next)}` : verb === 'completed' ? pretty(next) : verb === 'submitted' ? 'for approval' : '';
      return { ...base, verb, subject, detail, tone: GOOD.has(next) ? 'good' : BAD.has(next) ? 'bad' : verb === 'submitted' ? 'warn' : undefined };
    }
  }
  if (source === 'eng_projects' && changed(before, after, 'make_stage')) return { ...base, verb: 'moved', subject, detail: `to the ${pretty(text(after.make_stage)).toLowerCase()} stage` };
  return { ...base, verb: 'updated', subject, detail: '' };
}

/** Completed engineering tasks; Flown Tasks are not in the Make audit, so their completion time is read from the task. */
export function taskEvents(tasks: Row[]): ActivityEvent[] {
  return tasks.filter(task => task.completed_at).map(task => ({
    key: `t${text(task.id)}`, at: text(task.completed_at), actorId: (task.assigned_ids as string[] | undefined)?.[0] ?? (text(task.assignee_id) || null),
    verb: 'completed', subject: `task ${text(task.title)}`, detail: '', kind: 'task' as const, tone: 'good' as const, href: `/make/my-work/${text(task.id)}`,
  }));
}

export function mergeActivity(...lists: ActivityEvent[][]) {
  return lists.flat().filter(event => event.at && !Number.isNaN(Date.parse(event.at))).sort((a, b) => b.at.localeCompare(a.at));
}

export function relativeTime(value: string, now = Date.now()) {
  const minutes = Math.round((now - Date.parse(value)) / 60000);
  if (minutes < 1) return 'just now';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return format.format(-hours, 'hour');
  const days = Math.round(hours / 24);
  if (days < 7) return format.format(-days, 'day');
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
