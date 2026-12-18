// "Working with" contexts for Agent. Every read uses the caller's own client, so row level security
// decides what comes back; contexts tied to an app also require that app's access level first.

type Row = Record<string, unknown>;
type Client = any;

export const SCOPES = ['organization', 'projects', 'engineering', 'manufacturing', 'finance', 'grants', 'crm', 'legal', 'field', 'documents'] as const;
export type Scope = typeof SCOPES[number];

export const SCOPE_LABELS: Record<Scope, string> = {
  organization: 'Entire organization', projects: 'Projects', engineering: 'Engineering', manufacturing: 'Manufacturing', finance: 'Finance',
  grants: 'Grants', crm: 'CRM', legal: 'Legal', field: 'Field Operations', documents: 'Documents',
};

/** App access each scope needs, mirroring where the app itself gates those pages. */
export const SCOPE_GATES: Partial<Record<Scope, string>> = { finance: 'finance', crm: 'customers', field: 'wildfire' };

export type RecordRef = { ref: string; kind: string; title: string; href: string | null };
export type ContextRead = {
  scope: Scope;
  label: string;
  denied: boolean;
  text: string;
  records: RecordRef[];
  sections: { label: string; count: number | null }[];
};

type Source = {
  label: string;
  kind: string;
  table: string;
  gate?: string;
  /** PostgREST or-filter; $me is replaced by the caller's id. */
  mine?: string;
  eq?: [string, string];
  notIn?: [string, string[]];
  isNull?: string;
  order?: [string, boolean];
  limit?: number;
  keep?: (row: Row) => boolean;
  href?: (row: Row) => string | null;
};

const text = (value: unknown) => value === null || value === undefined ? '' : String(value);
const id = (row: Row) => encodeURIComponent(text(row.id));
const to = (path: string) => (row: Row) => `${path}/${id(row)}`;

const TITLE_KEYS = ['title', 'name', 'part_number', 'reference_number', 'summary', 'kind'];
const DETAIL_KEYS: [string, string][] = [
  ['status', 'status'], ['stage', 'stage'], ['make_stage', 'stage'], ['state', 'state'], ['priority', 'priority'], ['make_priority', 'priority'],
  ['severity', 'severity'], ['record_type', 'type'], ['category', 'category'], ['kind', 'kind'], ['process', 'process'], ['discipline', 'discipline'],
  ['funder_name', 'funder'], ['due_date', 'due'], ['due_on', 'due'], ['target_date', 'target'], ['decision_due_at', 'decision due'],
  ['next_follow_up_at', 'follow-up'], ['next_action', 'next'], ['next_step', 'next'], ['next_step_due', 'next step due'],
  ['expected_close', 'expected close'], ['scheduled_at', 'scheduled'], ['renewal_date', 'renewal'], ['expires_on', 'expires'],
  ['effective_date', 'effective'], ['date', 'date'], ['start_time', 'starts'], ['location', 'location'],
  ['amount', 'amount'], ['amount_requested', 'requested'], ['amount_awarded', 'awarded'], ['in_kind_requested', 'in-kind requested'],
  ['currency', 'currency'], ['quantity', 'quantity'], ['expected_unit_price', 'unit price'], ['make_progress', 'progress %'],
  ['progress', 'progress %'], ['reorder_level', 'reorder level'], ['submitted_at', 'submitted'], ['decided_at', 'decided'],
  ['updated_at', 'updated'],
];
const LONG_KEYS = ['description', 'findings', 'requested_action', 'notes', 'details'];

const OPEN_TASK: [string, string[]] = ['status', ['completed', 'cancelled']];
const MY_TASKS = 'assignee_id.eq.$me,assigned_ids.cs.{$me}';

const tasks = (label: string, extra: Partial<Source> = {}): Source => ({
  label, kind: 'Task', table: 'program_tasks', notIn: OPEN_TASK, order: ['due_date', true], limit: 30, href: to('/programs/task'), ...extra,
});
const engProjects: Source = { label: 'Active engineering projects', kind: 'Project', table: 'eng_projects', notIn: ['status', ['completed', 'archived']], order: ['updated_at', false], limit: 25, href: to('/make/projects') };
const openGrants: Source = { label: 'Open grants', kind: 'Grant', table: 'grants', notIn: ['stage', ['declined', 'closed', 'closed_out']], order: ['decision_due_at', true], limit: 30, href: to('/company/grants') };
const grantReports: Source = { label: 'Grant reports not yet submitted', kind: 'Grant report', table: 'grant_reports', isNull: 'submitted_at', order: ['due_date', true], limit: 20, href: (row) => row.grant_id ? `/company/grants/${encodeURIComponent(text(row.grant_id))}` : null };
const legalDeadlines: Source = { label: 'Open legal deadlines', kind: 'Legal deadline', table: 'legal_deadlines', notIn: ['status', ['completed', 'dismissed', 'cancelled']], order: ['due_on', true], limit: 20, href: (row) => `/legal/deadlines?focus=${id(row)}` };
const reviews: Source = { label: 'Design reviews awaiting a decision', kind: 'Design review', table: 'eng_reviews', isNull: 'decided_at', limit: 20, href: to('/make/reviews') };
const purchaseRequests: Source = { label: 'Purchase requests', kind: 'Purchase request', table: 'inventory_purchase_requests', notIn: ['status', ['received', 'cancelled', 'rejected']], limit: 20, href: () => '/make/procurement' };
const legalDocuments: Source = { label: 'Legal documents', kind: 'Legal document', table: 'legal_documents', order: ['updated_at', false], limit: 20, href: to('/legal/documents') };

const SOURCES: Record<Scope, Source[]> = {
  organization: [
    tasks('Open tasks assigned to you', { mine: MY_TASKS }),
    { label: 'Upcoming events', kind: 'Event', table: 'calendar_events', mine: 'scope.eq.team,created_by.eq.$me', order: ['date', true], limit: 20, keep: (row) => text(row.date) >= today(), href: () => '/calendar' },
    openGrants, grantReports, legalDeadlines, reviews,
    { ...purchaseRequests, label: 'Purchase requests awaiting approval', eq: ['status', 'requested'], notIn: undefined },
  ],
  projects: [
    engProjects,
    tasks('Open project tasks', { keep: (row) => Boolean(row.eng_project_id || row.project_id), limit: 50 }),
    { label: 'Program projects', kind: 'Program project', table: 'program_projects', notIn: ['status', ['completed', 'archived', 'cancelled']], limit: 20 },
  ],
  engineering: [
    engProjects,
    tasks('Open engineering tasks', { keep: (row) => Boolean(row.eng_project_id), limit: 50 }),
    reviews,
    { label: 'Design revisions submitted for approval', kind: 'Design revision', table: 'make_design_revisions', eq: ['state', 'submitted'], limit: 20, href: to('/make/design-revisions') },
    { label: 'Products and prototypes', kind: 'Product', table: 'make_products', notIn: ['status', ['retired']], limit: 20, href: to('/make/products') },
  ],
  manufacturing: [
    { label: 'Production jobs', kind: 'Production job', table: 'make_jobs', notIn: ['status', ['completed', 'cancelled']], order: ['due_date', true], limit: 25, href: to('/make/production') },
    { label: 'Open work orders', kind: 'Work order', table: 'make_work_orders', notIn: ['status', ['completed', 'cancelled']], order: ['due_date', true], limit: 30, href: to('/make/work-orders') },
    purchaseRequests,
    { label: 'Inspections', kind: 'Inspection', table: 'make_inspections', limit: 20, href: to('/make/inspections') },
    { label: 'Nonconformance reports', kind: 'NCR', table: 'make_ncrs', keep: (row) => text(row.status) !== 'closed', limit: 20, href: to('/make/ncrs') },
    { label: 'Machines', kind: 'Machine', table: 'make_machines', notIn: ['status', ['retired']], limit: 20, href: to('/make/machines') },
    { label: 'Parts', kind: 'Part', table: 'inventory_parts', eq: ['active', 'true'], order: ['updated_at', false], limit: 30, href: () => '/make/inventory' },
  ],
  finance: [
    { label: 'Finance records', kind: 'Finance record', table: 'finance_records', gate: 'finance', order: ['record_date', false], limit: 40 },
    { label: 'Reimbursement requests', kind: 'Reimbursement', table: 'finance_reimbursements', gate: 'finance', limit: 20, href: () => '/finance/reimbursements' },
    { label: 'Finance documents', kind: 'Finance document', table: 'finance_documents', gate: 'finance', limit: 15, href: () => '/finance/documents' },
  ],
  grants: [
    openGrants, grantReports,
    tasks('Open grant tasks', { keep: (row) => Boolean(row.grant_id), limit: 30 }),
    { label: 'Grant prospects', kind: 'Grant prospect', table: 'grant_prospects', limit: 15, href: () => '/company/find-grants' },
  ],
  crm: [
    { label: 'Open opportunities', kind: 'Opportunity', table: 'crm_opportunities', gate: 'customers', keep: (row) => !/^(won|lost|closed)/.test(text(row.stage)), order: ['updated_at', false], limit: 30, href: to('/crm/opportunities') },
    { label: 'Companies', kind: 'Company', table: 'crm_organizations', gate: 'customers', order: ['updated_at', false], limit: 20, href: (row) => `/crm/companies?company=${id(row)}` },
    { label: 'Contacts', kind: 'Contact', table: 'crm_contacts', gate: 'customers', order: ['updated_at', false], limit: 20, href: (row) => `/crm/contacts?contact=${id(row)}` },
  ],
  legal: [
    legalDeadlines,
    { label: 'Compliance requirements', kind: 'Compliance requirement', table: 'legal_compliance_requirements', order: ['due_date', true], limit: 20, href: to('/legal/compliance') },
    { label: 'Open legal matters', kind: 'Legal matter', table: 'legal_matters', notIn: ['status', ['closed', 'resolved']], limit: 15, href: () => '/legal/matters' },
    legalDocuments,
  ],
  field: [
    { label: 'Station deployments', kind: 'Deployment', table: 'wildfire_deployments', gate: 'wildfire', notIn: ['status', ['completed', 'cancelled']], order: ['scheduled_at', true], limit: 25, href: () => '/wildfire/deployments' },
    { label: 'Open system alerts', kind: 'System alert', table: 'wildfire_system_alerts', gate: 'wildfire', notIn: ['status', ['resolved', 'closed']], order: ['last_detected_at', false], limit: 20 },
    { label: 'Field work orders', kind: 'Work order', table: 'make_work_orders', eq: ['process', 'maintenance'], notIn: ['status', ['completed', 'cancelled']], limit: 15, href: to('/make/work-orders') },
  ],
  documents: [
    { label: 'Engineering documents', kind: 'Document', table: 'make_documents', limit: 25, href: to('/make/files') },
    legalDocuments,
    { label: 'Program documents', kind: 'Program document', table: 'program_documents', limit: 15, href: (row) => /^https?:\/\//.test(text(row.url)) ? text(row.url) : null },
    { label: 'Finance documents', kind: 'Finance document', table: 'finance_documents', gate: 'finance', limit: 15, href: () => '/finance/documents' },
    { label: 'Your files', kind: 'File', table: 'drive_items', mine: 'owner_id.eq.$me', eq: ['item_type', 'file'], isNull: 'deleted_at', order: ['updated_at', false], limit: 20 },
  ],
};

function today() { return new Date().toISOString().slice(0, 10); }

const clip = (value: string, max: number) => value.length > max ? `${value.slice(0, max - 1)}…` : value;
const titleOf = (row: Row, kind: string) => {
  for (const key of TITLE_KEYS) if (text(row[key]).trim()) return clip(text(row[key]).trim().replace(/\s+/g, ' '), 120);
  return kind;
};
const describe = (row: Row) => {
  const parts: string[] = [];
  for (const [key, label] of DETAIL_KEYS) {
    const value = row[key];
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) continue;
    parts.push(`${label}: ${clip(typeof value === 'object' ? JSON.stringify(value) : text(value), 80)}`);
  }
  for (const key of LONG_KEYS) if (text(row[key]).trim()) { parts.push(`${key}: ${clip(text(row[key]).trim().replace(/\s+/g, ' '), 220)}`); break; }
  return parts.join(' | ');
};

async function readSource(client: Client, source: Source, userId: string) {
  const build = (filters: boolean) => {
    let query = client.from(source.table).select('*');
    if (source.mine) query = query.or(source.mine.replaceAll('$me', userId));
    if (filters) {
      if (source.eq) query = query.eq(source.eq[0], source.eq[1]);
      if (source.isNull) query = query.is(source.isNull, null);
      if (source.notIn) query = query.not(source.notIn[0], 'in', `(${source.notIn[1].join(',')})`);
      const [column, ascending] = source.order ?? ['created_at', false];
      query = query.order(column, { ascending, nullsFirst: false });
    } else query = query.order('created_at', { ascending: false });
    return query.limit(source.limit ?? 25);
  };
  let result = await build(true);
  // A filter on a column this table doesn't have: read the newest rows instead and filter here.
  if (result.error && /column|does not exist|42703|PGRST/i.test(`${result.error.code} ${result.error.message}`)) result = await build(false);
  if (result.error) return null;
  return ((result.data ?? []) as Row[]).filter((row) => !source.keep || source.keep(row));
}

export async function appAccess(client: Client): Promise<Record<string, number> | null> {
  const { data, error } = await client.rpc('my_app_access');
  return error || !data || typeof data !== 'object' ? null : data as Record<string, number>;
}

export const isScope = (value: unknown): value is Scope => typeof value === 'string' && (SCOPES as readonly string[]).includes(value);

/** Reads one scope with the caller's permissions and numbers every record so answers can cite it. */
export async function readContext(client: Client, userId: string, scope: Scope): Promise<ContextRead> {
  const label = SCOPE_LABELS[scope];
  const access = await appAccess(client);
  const allowed = (app?: string) => !app || (access?.[app] ?? 0) >= 1;
  if (!allowed(SCOPE_GATES[scope])) {
    return { scope, label, denied: true, records: [], sections: [], text: `The person does not have access to ${label}. Do not describe or guess any ${label} information.` };
  }
  const sources = SOURCES[scope].filter((source) => allowed(source.gate));
  const results = await Promise.all(sources.map((source) => readSource(client, source, userId)));
  const records: RecordRef[] = [];
  const seen = new Map<string, string>();
  const blocks = [`Today is ${today()}. Context: ${label}.`];
  const sections = sources.map((source, index) => {
    const rows = results[index];
    if (!rows) { blocks.push(`${source.label}: could not be read.`); return { label: source.label, count: null }; }
    const lines = rows.map((row) => {
      const key = `${source.table}:${text(row.id)}`;
      let ref = seen.get(key);
      if (!ref) {
        ref = `R${records.length + 1}`;
        seen.set(key, ref);
        const href = source.href?.(row) ?? null;
        records.push({ ref, kind: source.kind, title: titleOf(row, source.kind), href: href && /^(\/|https?:\/\/)/.test(href) ? href : null });
      }
      const detail = describe(row);
      return `- [${ref}] ${titleOf(row, source.kind)}${detail ? ` | ${detail}` : ''}`;
    });
    blocks.push(`${source.label} (${rows.length}${rows.length >= (source.limit ?? 25) ? ', most relevant shown' : ''}):\n${lines.join('\n') || 'None.'}`);
    return { label: source.label, count: rows.length };
  });
  return { scope, label, denied: false, records, sections, text: blocks.join('\n\n') };
}
