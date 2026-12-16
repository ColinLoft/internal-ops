export type Pipeline = 'customer' | 'sponsor' | 'grant' | 'partner';
export type Lifecycle = 'lead' | 'qualified' | 'active' | 'inactive';

export type CrmOrganization = {
  id: string; name: string; category: string; website: string | null; phone: string | null; address: string | null;
  industry: string | null; notes: string | null; owner_id: string | null; created_at: string;
};
export type CrmPerson = {
  id: string; organization_id: string | null; name: string; role_title: string | null; email: string | null; phone: string | null;
  notes: string | null; owner_id: string | null; lifecycle: Lifecycle | null; source: string | null; pipeline: Pipeline | null;
  location: string | null; created_at: string;
};
export type CrmOpportunity = {
  id: string; pipeline: Pipeline; name: string; stage: string; organization_id: string | null; contact_id: string | null;
  grant_id: string | null; amount: number | null; currency: string; in_kind: string | null; expected_close: string | null;
  next_step: string | null; next_step_due: string | null; source: string | null; details: Record<string, string> | null;
  lost_reason: string | null; notes: string | null; owner_id: string | null; stage_changed_at: string; created_at: string;
};
export type CrmStakeholder = { opportunity_id: string; contact_id: string; role: string };
export type CrmActivity = {
  id: string; organization_id: string | null; contact_id: string | null; opportunity_id: string | null; kind: string;
  subject: string; body: string | null; occurred_at: string; follow_up_at: string | null; follow_up_done: boolean;
};
export type CrmContract = {
  id: string; name: string; status: string; contract_type: string; organization_id: string | null; contact_id: string | null;
  opportunity_id: string | null; value: number | null; currency: string; end_date: string | null; renewal_date: string | null;
};

export type DetailField = { key: string; label: string; type?: 'text' | 'date' | 'number' | 'select' | 'url'; options?: string[] };
type PipelineConfig = {
  label: string; plural: string; record: string; stages: { id: string; label: string }[]; won: string[]; lost: string;
  details: DetailField[]; contractType: string;
};

export const PIPELINES: Record<Pipeline, PipelineConfig> = {
  customer: {
    label: 'Customers and pilot sites', plural: 'Customers', record: 'Customer', contractType: 'service',
    stages: [
      { id: 'lead', label: 'Lead' }, { id: 'qualified', label: 'Qualified' }, { id: 'site_visit', label: 'Site visit' },
      { id: 'proposal', label: 'Proposal' }, { id: 'agreement', label: 'Agreement' }, { id: 'installed', label: 'Installed' },
      { id: 'lost', label: 'Lost' },
    ],
    won: ['installed'], lost: 'lost',
    details: [
      { key: 'site_address', label: 'Site address' }, { key: 'acreage', label: 'Acreage', type: 'number' },
      { key: 'stations_planned', label: 'Stations planned', type: 'number' },
      { key: 'terrain', label: 'Terrain and access' }, { key: 'install_window', label: 'Install window' },
    ],
  },
  sponsor: {
    label: 'Sponsors and in-kind donors', plural: 'Sponsors', record: 'Sponsor', contractType: 'partnership',
    stages: [
      { id: 'prospect', label: 'Prospect' }, { id: 'contacted', label: 'Contacted' }, { id: 'pitched', label: 'Pitched' },
      { id: 'committed', label: 'Committed' }, { id: 'received', label: 'Received' }, { id: 'lost', label: 'Lost' },
    ],
    won: ['received'], lost: 'lost',
    details: [
      { key: 'sponsorship_type', label: 'Gift type', type: 'select', options: ['Cash', 'In-kind', 'Cash and in-kind'] },
      { key: 'recognition', label: 'Recognition promised' }, { key: 'fulfillment_date', label: 'Delivery date', type: 'date' },
      { key: 'thanked_on', label: 'Thank-you sent', type: 'date' },
    ],
  },
  grant: {
    label: 'Grant funders', plural: 'Grants', record: 'Grant', contractType: 'grant',
    stages: [
      { id: 'researching', label: 'Researching' }, { id: 'preparing', label: 'Preparing' }, { id: 'submitted', label: 'Submitted' },
      { id: 'awarded', label: 'Awarded' }, { id: 'reporting', label: 'Reporting' }, { id: 'declined', label: 'Declined' },
    ],
    won: ['awarded', 'reporting'], lost: 'declined',
    details: [
      { key: 'program', label: 'Program' }, { key: 'deadline', label: 'Application deadline', type: 'date' },
      { key: 'report_due', label: 'Next report due', type: 'date' }, { key: 'restrictions', label: 'Restrictions' },
      { key: 'application_url', label: 'Application link', type: 'url' },
    ],
  },
  partner: {
    label: 'Partners (schools, agencies, landowners)', plural: 'Partners', record: 'Partner', contractType: 'partnership',
    stages: [
      { id: 'prospect', label: 'Prospect' }, { id: 'intro', label: 'Intro' }, { id: 'discussing', label: 'Discussing' },
      { id: 'agreement', label: 'Agreement' }, { id: 'active', label: 'Active' }, { id: 'ended', label: 'Ended' },
    ],
    won: ['active'], lost: 'ended',
    details: [
      { key: 'partner_type', label: 'Partner type', type: 'select', options: ['School', 'Agency', 'Landowner', 'Fire department', 'Other'] },
      { key: 'scope', label: 'What we do together' }, { key: 'renewal_date', label: 'Renewal date', type: 'date' },
    ],
  },
};
export const PIPELINE_IDS = Object.keys(PIPELINES) as Pipeline[];
export const LIFECYCLES: { id: Lifecycle; label: string }[] = [
  { id: 'lead', label: 'Lead' }, { id: 'qualified', label: 'Qualified' }, { id: 'active', label: 'Active' }, { id: 'inactive', label: 'Inactive' },
];
export const ACTIVITY_KINDS = [
  { id: 'note', label: 'Note' }, { id: 'call', label: 'Call' }, { id: 'email', label: 'Email' },
  { id: 'meeting', label: 'Meeting' }, { id: 'follow_up', label: 'Follow-up' },
];
export const ORG_CATEGORIES = ['customer', 'prospect', 'partner', 'funder', 'vendor', 'government', 'media', 'community', 'other'];
export const OPEN_CONTRACT = ['draft', 'pending_signature', 'active', 'renewal_due'];

export const humanize = (value: string) => value.replace(/_/g, ' ').replace(/^\w/, (char) => char.toUpperCase());
export const stageLabel = (pipeline: Pipeline, stage: string) =>
  PIPELINES[pipeline].stages.find(({ id }) => id === stage)?.label ?? humanize(stage);
export const firstStage = (pipeline: Pipeline) => PIPELINES[pipeline].stages[0].id;
export const stageOutcome = (pipeline: Pipeline, stage: string): 'open' | 'won' | 'lost' =>
  PIPELINES[pipeline].lost === stage ? 'lost' : PIPELINES[pipeline].won.includes(stage) ? 'won' : 'open';
/** Stages in order, without the closed-lost stage, for the stepper. */
export const progressStages = (pipeline: Pipeline) => PIPELINES[pipeline].stages.filter(({ id }) => id !== PIPELINES[pipeline].lost);

/** Sum of known USD amounts, with a count of rows whose amount is unknown, so nothing unknown reads as zero. */
export function pipelineValue(rows: CrmOpportunity[]) {
  const known = rows.filter((row) => row.amount != null && row.currency === 'USD');
  return { total: known.reduce((sum, row) => sum + Number(row.amount), 0), known: known.length, unknown: rows.length - known.length };
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const formatUsd = (value: number) => usd.format(value);
export const formatMoney = (amount: number | null, code = 'USD') => {
  if (amount == null) return '—';
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(Number(amount)); }
  catch { return `${Number(amount).toLocaleString('en-US')} ${code}`; }
};

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const formatDate = (value: string | null | undefined) => {
  if (!value) return '—';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormat.format(date);
};
export const todayIso = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const isOverdue = (date: string | null | undefined, today = todayIso()) => !!date && date.slice(0, 10) < today;
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';

export type DatedItem = { id: string; label: string; date: string; title: string; href: string };
/** Dated items to act on: open next steps, pipeline deadlines and contract renewals, soonest first. */
export function upcomingDates(rows: CrmOpportunity[], contracts: CrmContract[] = []): DatedItem[] {
  const items: DatedItem[] = [];
  for (const row of rows) {
    const outcome = stageOutcome(row.pipeline, row.stage);
    if (outcome === 'lost') continue;
    const href = `/crm/opportunities/${row.id}`;
    if (row.next_step_due && outcome === 'open') items.push({ id: `${row.id}-next`, label: row.next_step || 'Next step', date: row.next_step_due, title: row.name, href });
    for (const field of PIPELINES[row.pipeline].details) {
      const value = row.details?.[field.key];
      if (field.type === 'date' && value && /^\d{4}-\d{2}-\d{2}$/.test(value)) items.push({ id: `${row.id}-${field.key}`, label: field.label, date: value, title: row.name, href });
    }
  }
  for (const contract of contracts) {
    if (!OPEN_CONTRACT.includes(contract.status)) continue;
    const date = contract.renewal_date ?? contract.end_date;
    if (date) items.push({ id: `contract-${contract.id}`, label: contract.renewal_date ? 'Contract renewal' : 'Contract ends', date, title: contract.name, href: `/crm/contracts?contract=${contract.id}` });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

export const safeUrl = (value: string | null | undefined) => {
  if (!value) return null;
  try { const url = new URL(value.includes('://') ? value : `https://${value}`); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; }
  catch { return null; }
};

export type CrmSection = 'overview' | 'contacts' | 'companies' | 'opportunities' | 'activity' | 'contracts' | 'support';
export function crmRoute(path: string): { section: CrmSection | null; id?: string } {
  const [, , segment = '', id] = path.replace(/\/+$/, '').split('/');
  if (!segment) return { section: 'overview' };
  const sections: CrmSection[] = ['contacts', 'companies', 'opportunities', 'activity', 'contracts', 'support'];
  if (!sections.includes(segment as CrmSection)) return { section: null };
  return { section: segment as CrmSection, id: segment === 'opportunities' && id ? id : undefined };
}
