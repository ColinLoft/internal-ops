import type { Grant } from './grantShared';
import type { User } from '../../types';

export const GRANT_IMPORT_FIELDS = [
  ['funder_name', 'Company', ['company', 'funder', 'foundation', 'organization', 'organisation', 'grantor', 'sponsor', 'agency']],
  ['name', 'Ask / opportunity', ['ask', 'grant name', 'grant', 'name', 'program', 'title', 'project']],
  ['amount_requested', 'Amount', ['amount', 'requested', 'amount requested', 'ask amount', 'value']],
  ['in_kind_requested', 'In-kind ask', ['in-kind ask', 'in kind ask', 'product requested', 'items requested', 'goods requested']],
  ['amount_awarded', 'Amount awarded', ['awarded amount', 'amount awarded', 'award amount', 'award', 'total']],
  ['in_kind_awarded', 'Product / in-kind awarded', ['in-kind awarded', 'in kind awarded', 'product awarded', 'items awarded', 'goods awarded']],
  ['next_follow_up_at', 'Next date', ['next date', 'next follow-up', 'next follow up', 'follow-up date', 'follow up date']],
  ['next_action', 'Next action', ['next action', 'follow-up action', 'follow up action', 'action']],
  ['owner_id', 'Owner', ['owner', 'assigned to', 'assignee', 'lead']],
  ['award_date', 'Award date', ['award date', 'date awarded', 'awarded on', 'date']],
  ['term_start', 'Term start', ['start', 'term start', 'start date', 'begin']],
  ['term_end', 'Term end', ['end', 'term end', 'end date', 'expires', 'expiration']],
  ['stage', 'Status', ['status', 'stage', 'state', 'pipeline stage']],
  ['contact_name', 'Contact name', ['contact', 'contact name', 'poc', 'point of contact', 'program officer']],
  ['contact_email', 'Contact email', ['email', 'contact email', 'e-mail']],
  ['contact_phone', 'Contact phone', ['phone', 'contact phone']],
  ['website_url', 'Website', ['website', 'url', 'link', 'site']],
  ['notes', 'Notes', ['notes', 'comments', 'description', 'details']],
] as const;

export type GrantImportFieldKey = typeof GRANT_IMPORT_FIELDS[number][0];
export type GrantImportMapping = Partial<Record<GrantImportFieldKey, number>>;
export type GrantImportUser = Pick<User, 'id' | 'name' | 'email'>;
export type GrantImportItem = {
  dupe: boolean;
  unmatchedOwner: string | null;
  row: {
    name: string;
    funder_name: string | null;
    stage: string;
    grant_type: string;
    amount_awarded: number | null;
    amount_requested: number | null;
    in_kind_requested: string | null;
    in_kind_awarded: string | null;
    next_follow_up_at: string | null;
    next_action: string | null;
    award_date: string | null;
    term_start: string | null;
    term_end: string | null;
    contact_name: string | null;
    contact_email: string | null;
    contact_phone: string | null;
    website_url: string | null;
    notes: string | null;
    source: string;
    owner_id: string;
    created_by: string;
  };
};

export const parseTable = (text: string): string[][] => {
  const delimiter = text.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (char === '"') quoted = false; else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') { if (char === '\r' && text[i + 1] === '\n') i += 1; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((values) => values.some((value) => value.trim()));
};

export const suggestGrantImportMapping = (headers: string[]): GrantImportMapping => {
  const normalized = headers.map((header) => header.trim().toLowerCase());
  const mapping: GrantImportMapping = {};
  const used = new Set<number>();
  const assign = (exact: boolean) => {
    GRANT_IMPORT_FIELDS.forEach(([key, , synonyms]) => {
      if (mapping[key] !== undefined) return;
      const candidates = [...synonyms].sort((a, b) => b.length - a.length);
      const index = normalized.findIndex((header, candidate) => !used.has(candidate) && candidates.some((synonym) =>
        exact ? synonym === header : synonym.length >= 4 && header.includes(synonym)));
      if (index >= 0) { mapping[key] = index; used.add(index); }
    });
  };
  assign(true);
  assign(false);
  return mapping;
};

const toDate = (value: string) => {
  const text = value.trim();
  if (!text) return null;
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (isoDate) {
    const [year, month, day] = isoDate.slice(1).map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
      ? `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}`
      : null;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
};
const toMoney = (value: string) => { const amount = Number(value.replace(/[^0-9.-]/g, '')); return value.trim() && Number.isFinite(amount) ? amount : null; };
const toStage = (value: string, fallback: string) => {
  const text = value.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!text) return fallback;
  if (/declin|reject|denied|archiv|closed|complete|ended/.test(text)) return 'declined';
  if (/report/.test(text)) return 'reporting';
  if (/active|obligation/.test(text)) return 'active';
  if (/award pending|pending award|pending decision|awaiting decision/.test(text)) return 'applied';
  if (/award|grant won|won|secured|approved/.test(text)) return 'awarded';
  if (/appl|submit|pending|review|wait/.test(text)) return 'applied';
  if (/in motion|in progress|prepar|pursu/.test(text)) return 'in_motion';
  if (/contact|outreach/.test(text)) return 'contacted';
  if (/research|eligib|prospect/.test(text)) return 'researching';
  if (/not started|not begun|new/.test(text)) return 'not_started';
  return fallback;
};
const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const prepareGrantImport = ({
  table, map, fallback, type, existing, users, userId,
}: {
  table: string[][];
  map: GrantImportMapping;
  fallback: string;
  type: string;
  existing: Pick<Grant, 'name' | 'funder_name'>[];
  users: GrantImportUser[];
  userId: string;
}): GrantImportItem[] => {
  if (table.length < 2) return [];
  const mapped = new Set(Object.values(map));
  const known = new Set(existing.map((grant) => (grant.funder_name || grant.name).trim().toLowerCase()));
  const imported = new Set<string>();
  return table.slice(1).map((cells) => {
    const get = (key: GrantImportFieldKey) => (map[key] == null ? '' : (cells[map[key] as number] || '').trim());
    const extra = table[0].map((header, index) => (!mapped.has(index) && (cells[index] || '').trim() ? `<strong>${esc(header)}:</strong> ${esc(cells[index].trim())}` : '')).filter(Boolean);
    const notes = [get('notes') && `<p>${esc(get('notes'))}</p>`, extra.length && `<p>${extra.join('<br>')}</p>`].filter(Boolean).join('');
    const company = get('funder_name') || get('name');
    const name = get('name') || company;
    const awarded = toMoney(get('amount_awarded'));
    const stage = toStage(get('stage'), fallback);
    const ownerName = get('owner_id').toLowerCase();
    const owner = users.find((user) => user.id.toLowerCase() === ownerName || user.name.toLowerCase() === ownerName || user.email.toLowerCase() === ownerName);
    const unmatchedOwner = ownerName && !owner ? get('owner_id') : null;
    const companyKey = company.trim().toLowerCase();
    const dupe = known.has(companyKey) || imported.has(companyKey);
    const inKindRequested = get('in_kind_requested');
    const inKindAwarded = get('in_kind_awarded');
    const hasCash = Boolean(get('amount_requested') || get('amount_awarded'));
    if (companyKey) imported.add(companyKey);
    return {
      dupe,
      unmatchedOwner,
      row: {
        name, funder_name: company || null, stage,
        grant_type: type === 'money' && (inKindAwarded || inKindRequested) ? (hasCash ? 'both' : 'product') : type,
        amount_awarded: awarded,
        amount_requested: toMoney(get('amount_requested')) ?? (['awarded', 'active', 'reporting', 'declined'].includes(stage) ? awarded : null),
        in_kind_requested: inKindRequested || null,
        in_kind_awarded: inKindAwarded || null,
        next_follow_up_at: toDate(get('next_follow_up_at')),
        next_action: get('next_action').slice(0, 500) || null,
        award_date: toDate(get('award_date')),
        term_start: toDate(get('term_start')),
        term_end: toDate(get('term_end')),
        contact_name: get('contact_name') || null,
        contact_email: get('contact_email').toLowerCase() || null,
        contact_phone: get('contact_phone') || null,
        website_url: /^https?:\/\//i.test(get('website_url')) ? get('website_url') : null,
        notes: notes || null,
        source: 'Imported',
        owner_id: owner?.id || userId,
        created_by: userId,
      },
    };
  }).filter((item) => item.row.name);
};
