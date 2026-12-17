import { FLOWN_AREAS, flownAreaItems, flownItemAllowed, pinnedFlownItems } from './flownAreas';
import { makeHref, PAGES as makePages } from '../make/makeModel';
import { BRAND_PAGES, brandHref } from '../brand/brandModel';

export type PageEntry = { path: string; label: string; area: string };

const railPages: PageEntry[] = [
  { path: '/agent', label: 'Agent', area: 'Home' },
  { path: '/chat', label: 'Chat', area: 'Home' },
  { path: '/settings', label: 'Settings', area: 'Settings' },
];

/** Every page the person can open, so search can take them anywhere. */
export function allowedPages(access: Record<string, number> | null, isVisible: (key: string) => boolean): PageEntry[] {
  const seen = new Set<string>();
  const out: PageEntry[] = [];
  const add = (entry: PageEntry) => {
    if (seen.has(entry.path)) return;
    seen.add(entry.path);
    out.push(entry);
  };
  pinnedFlownItems.filter((page) => page.path === '/home' || flownItemAllowed(page, access, isVisible))
    .forEach((page) => add({ path: page.path, label: page.label, area: 'Home' }));
  railPages.forEach(add);
  makePages.forEach(([key, label]) => add({ path: makeHref(key), label: key ? label : 'Make dashboard', area: 'Make' }));
  BRAND_PAGES.forEach(([key,label]) => add({ path:brandHref(key),label:key ? label : 'Brand dashboard',area:'Brand' }));
  if ((access?.finance ?? 0) >= 1) {
    add({ path: '/finance', label: 'Finance overview', area: 'Finance' });
    [['/finance/account', 'Account details, routing number and EIN'], ['/finance/activity', 'Finance transactions'], ['/finance/cards', 'Cards'],
      ['/finance/checks', 'Check deposits'], ['/finance/invoices', 'Invoices'], ['/finance/donations', 'Donations'], ['/finance/payments', 'Stripe payments'],
      ['/finance/documents', 'Finance documents']].forEach(([path, label]) => add({ path, label, area: 'Finance' }));
  }
  add({ path: '/finance/reimbursements', label: 'Reimbursements', area: 'Finance' });
  if ((access?.customers ?? 0) >= 1) {
    add({ path: '/crm', label: 'CRM overview', area: 'CRM' });
    add({ path: '/crm/opportunities', label: 'CRM opportunities', area: 'CRM' });
  }
  [['/legal', 'Legal dashboard'], ['/legal/contracts', 'Contracts'], ['/legal/compliance', 'Regulatory compliance'], ['/legal/deadlines', 'Legal deadlines'],
    ['/legal/governance', 'Organization & governance'], ['/legal/insurance', 'Insurance & risk'], ['/legal/matters', 'Incidents & legal matters'],
    ['/legal/ip', 'Intellectual property'], ['/legal/people', 'People & personnel'], ['/legal/documents', 'Legal documents'], ['/legal/assistant', 'Legal Assistant'],
    ['/legal/audit', 'Legal audit log']].forEach(([path, label]) => add({ path, label, area: 'Legal' }));
  FLOWN_AREAS.forEach((area) => flownAreaItems(area)
    .filter((page) => flownItemAllowed(page, access, isVisible))
    .forEach((page) => add({ path: page.path, label: page.label, area })));
  return out;
}

export function matchPages(pages: PageEntry[], query: string): PageEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const starts = pages.filter((page) => page.label.toLowerCase().startsWith(q));
  const contains = pages.filter((page) => !starts.includes(page) && page.label.toLowerCase().includes(q));
  return [...starts, ...contains];
}
