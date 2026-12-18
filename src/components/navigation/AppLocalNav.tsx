import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ArrowLeftRight, BookOpen, ChartNoAxesColumn, ChevronDown, CircleDollarSign, CreditCard, FileText, FlaskConical, FolderOpen, Gift, HandCoins, Heart, Landmark, LayoutDashboard, List, Receipt, ScanLine, Search, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { allowedAppGroups } from './appGroups';
import { isFlownItemSelected } from './flownAreas';
import { sections as financeDemoSections } from '../finance/financeDemo';
import './appLocalNav.css';

export type LocalNavItem = { href: string; label: string; tag?: string };
export type LocalNavGroup = { label?: string; note?: string; items: LocalNavItem[]; collapsed?: boolean };
export type LocalApp = 'finance' | 'make';

const isCurrent = (href: string, routePath: string) => {
  const path = routePath.replace(/\/+$/, '') || '/';
  if (href === '/finance' || href === '/make') return path === href;
  return isFlownItemSelected(href, path);
};

const MAKE_OWN = new Set(['/make', '/make/projects', '/make/inventory', '/engineering/inventory', '/engineering/projects']);

/** Field operation pages in the Make app this person can open. */
export function useFieldOperationLinks(): LocalNavItem[] {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  return useMemo(() => (allowedAppGroups(access, isVisible).find((group) => group.id === 'make')?.members ?? [])
    .filter((member) => !MAKE_OWN.has(member.path))
    .map((member) => ({ href: member.path, label: member.label })), [access, isVisible]);
}

/** Finance pages this person can open, other than the overview. */
export function useFinanceRecordLinks(): LocalNavItem[] {
  return useFinancePages().filter((member) => member.href !== '/finance');
}

function useFinancePages(): LocalNavItem[] {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  return useMemo(() => (allowedAppGroups(access, isVisible).find((group) => group.id === 'finance')?.members ?? [])
    .map((member) => ({ href: member.path, label: member.label })), [access, isVisible]);
}

const financeGroups: { label: string; paths: string[]; collapsed?: boolean }[] = [
  { label: 'Banking', paths: ['/finance', '/finance/account', '/finance/activity', '/finance/cards', '/finance/checks'] },
  { label: 'Management', paths: ['/finance/invoices', '/engineering/flown/budget-expenses', '/finance/reimbursements'] },
  { label: 'Funding', paths: ['/company/grants', '/finance/donations', '/engineering/flown/donations', '/finance/payments'] },
  { label: 'More', paths: ['/company/find-grants', '/company/resources', '/finance/documents'], collapsed: true },
];
const financeLabels: Record<string, string> = { '/finance/account': 'Accounts', '/engineering/flown/budget-expenses': 'Expenses & budget' };

export function useLocalNavGroups(app: LocalApp): LocalNavGroup[] {
  const finance = useFinancePages();
  const field = useFieldOperationLinks();
  if (app === 'finance') {
    // The Donations page links to the donation records, so only list the records for people without it.
    const hidden = finance.some(({ href }) => href === '/finance/donations') ? '/engineering/flown/donations' : '';
    return financeGroups.map(({ label, paths, collapsed }) => ({
      label, collapsed,
      items: paths.filter((path) => path !== hidden).flatMap((path) => finance.filter(({ href }) => href === path))
        .map((item) => ({ ...item, label: financeLabels[item.href] ?? (item.href === '/engineering/flown/donations' ? 'Donations' : item.label) })),
    })).filter((group) => group.items.length > 0);
  }
  return [
    { items: [{ href: '/make', label: 'Dashboard' }, { href: '/make/projects', label: 'Projects' }, { href: '/make/inventory', label: 'Inventory' }] },
    ...(field.length ? [{ label: 'Field operations', items: field }] : []),
  ];
}

const appMeta: Record<LocalApp, { label: string; icon: LucideIcon }> = {
  finance: { label: 'Finance', icon: Landmark },
  make: { label: 'Make', icon: Wrench },
};
const financeIcons: Record<string, LucideIcon> = {
  '/finance': LayoutDashboard, '/finance/activity': ArrowLeftRight, '/finance/demo': FlaskConical, '/finance/account': Landmark, '/finance/cards': CreditCard,
  '/finance/checks': ScanLine, '/finance/invoices': FileText, '/finance/donations': Gift, '/finance/payments': CircleDollarSign,
  '/finance/reimbursements': Receipt, '/finance/documents': FolderOpen,
  '/finance/demo/accounts': Landmark, '/finance/demo/transactions': List, '/finance/demo/cards': CreditCard,
  '/finance/demo/invoices': FileText, '/finance/demo/bills': Receipt, '/finance/demo/reports': ChartNoAxesColumn, '/finance/demo/tax': BookOpen,
  '/company/grants': HandCoins, '/company/find-grants': Search, '/company/resources': BookOpen,
  '/engineering/flown/budget-expenses': Wallet, '/engineering/flown/donations': Heart,
};

function FinanceNavGroup({ label, current, collapsed, children }: { label: string; current: boolean; collapsed?: boolean; children: ReactNode }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (current && disclosure.current) disclosure.current.open = true; }, [current]);
  return <details ref={disclosure} className="app-local-group" data-collapsible={collapsed || undefined} open={!collapsed || current}>
    <summary className="app-local-caption">{label}<ChevronDown aria-hidden="true" /></summary>
    {children}
  </details>;
}

/** One app-local section nav: a rail on desktop and a section picker on narrow screens. */
export function AppLocalNav({ app, routePath, groups }: { app: LocalApp; routePath: string; groups: LocalNavGroup[] }) {
  const mobile = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (mobile.current) mobile.current.open = false; }, [routePath]);
  const { label, icon: Icon } = appMeta[app];
  const sampleRoute = app === 'finance' && /^\/finance\/demo(?:\/(accounts|transactions|cards|invoices|bills|reports|tax))?\/?$/.test(routePath);
  const shown: LocalNavGroup[] = sampleRoute ? [...groups, ...[false, true].map((reporting) => ({
    label: reporting ? 'Preview reporting' : 'Preview banking',
    items: financeDemoSections.filter(({ id }) => (id === 'reports' || id === 'tax') === reporting)
      .map(({ id, label }) => ({ href: `/finance/demo/${id}`, label })),
  }))] : groups;
  const current = shown.flatMap((group) => group.items).find((item) => isCurrent(item.href, routePath));
  const links = <div className="app-local-links">
    {shown.filter((group) => group.items.length > 0).map((group, index) => {
      const items = group.items.map((item) => {
        const LinkIcon = app === 'finance' ? financeIcons[item.href] : undefined;
        return <a key={item.href} href={item.href} aria-current={item === current ? 'page' : undefined}
          onClick={(event) => followWorkspaceLink(event, item.href)}>
          <span>{LinkIcon && <LinkIcon aria-hidden="true" />}{item.label}</span>{item.tag && <small>{item.tag}</small>}
        </a>;
      });
      return app === 'finance' && group.label
        ? <FinanceNavGroup key={group.label} label={group.label} collapsed={group.collapsed} current={group.items.some((item) => item === current)}>{items}</FinanceNavGroup>
        : <div key={group.label ?? index} className="app-local-group" role="group" aria-label={group.label}>
          {group.label && <span className="app-local-caption">{group.label}</span>}
          {group.note && <span className="app-local-note">{group.note}</span>}{items}
        </div>;
    })}
  </div>;
  return <nav className="app-local-nav" data-local-app={app} aria-label={`${label} sections`}>
    <div className="app-local-desktop">
      <div className="app-local-brand"><Icon aria-hidden="true" /> <strong>{label}</strong></div>
      {links}
    </div>
    <details className="app-local-mobile" ref={mobile}>
      <summary><Icon aria-hidden="true" /> {label} <span>{current?.label ?? 'Sections'}</span> <ChevronDown aria-hidden="true" /></summary>
      {links}
    </details>
  </nav>;
}

/** A page that predates an app, shown inside that app's shell with its section nav. */
export function AppLocalShell({ app, routePath, children }: { app: LocalApp; routePath: string; children: ReactNode }) {
  const groups = useLocalNavGroups(app);
  return <div className="app-local-shell" data-local-app={app}>
    <AppLocalNav app={app} routePath={routePath} groups={groups} />
    <div className="app-local-page">{children}</div>
  </div>;
}
