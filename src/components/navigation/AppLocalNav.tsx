import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { BookOpen, ChartNoAxesColumn, ChevronDown, CircleDollarSign, CreditCard, FlaskConical, Gift, Handshake, House, Landmark, List, Receipt, Search, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { followWorkspaceLink } from '../../lib/navigate';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { allowedAppGroups } from './appGroups';
import { isFlownItemSelected } from './flownAreas';
import { sections as financeDemoSections } from '../finance/financeDemo';
import './appLocalNav.css';

export type LocalNavItem = { href: string; label: string; tag?: string };
export type LocalNavGroup = { label?: string; note?: string; items: LocalNavItem[] };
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

/** Live workspace records in the Finance app this person can open. */
export function useFinanceRecordLinks(): LocalNavItem[] {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  return useMemo(() => (allowedAppGroups(access, isVisible).find((group) => group.id === 'finance')?.members ?? [])
    .filter((member) => member.path !== '/finance')
    .map((member) => ({ href: member.path, label: member.label })), [access, isVisible]);
}

export function useLocalNavGroups(app: LocalApp): LocalNavGroup[] {
  const finance = useFinanceRecordLinks();
  const field = useFieldOperationLinks();
  if (app === 'finance') return [
    { items: [{ href: '/finance', label: 'Overview' }] },
    { label: 'Finances', items: [
      { href: '/finance/activity', label: 'Transactions' },
      ...finance.filter(({ href }) => href.endsWith('/budget-expenses')).map((item) => ({ ...item, label: 'Budget' })),
    ] },
    { label: 'Funding', items: finance.filter(({ href }) => /\/(grants|donations|fiscal-sponsor)$/.test(href)) },
    { label: 'Resources', items: finance.filter(({ href }) => /\/(find-grants|resources)$/.test(href)) },
    { items: [{ href: '/finance/demo', label: 'Banking preview' }] },
  ];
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
  '/finance': House, '/finance/activity': List, '/finance/demo': FlaskConical,
  '/finance/accounts': Landmark, '/finance/transactions': List, '/finance/cards': CreditCard,
  '/finance/invoices': Receipt, '/finance/bills': Receipt, '/finance/reports': ChartNoAxesColumn, '/finance/tax': BookOpen,
  '/company/grants': CircleDollarSign, '/company/find-grants': Search, '/company/resources': BookOpen,
  '/engineering/flown/budget-expenses': Wallet, '/engineering/flown/donations': Gift, '/engineering/flown/fiscal-sponsor': Handshake,
};

function FinanceNavGroup({ label, current, children }: { label: string; current: boolean; children: ReactNode }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (current && disclosure.current) disclosure.current.open = true; }, [current]);
  return <details ref={disclosure} className="app-local-group" open>
    <summary className="app-local-caption">{label}<ChevronDown aria-hidden="true" /></summary>
    {children}
  </details>;
}

/** One app-local section nav: a rail on desktop and a section picker on narrow screens. */
export function AppLocalNav({ app, routePath, groups }: { app: LocalApp; routePath: string; groups: LocalNavGroup[] }) {
  const mobile = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (mobile.current) mobile.current.open = false; }, [routePath]);
  const { label, icon: Icon } = appMeta[app];
  const sampleRoute = app === 'finance' && /^\/finance\/(demo|accounts|transactions|cards|invoices|bills|reports|tax)\/?$/.test(routePath);
  const shown: LocalNavGroup[] = sampleRoute ? [...groups, ...[false, true].map((reporting) => ({
    label: reporting ? 'Preview reporting' : 'Preview banking',
    items: financeDemoSections.filter(({ id }) => (id === 'reports' || id === 'tax') === reporting)
      .map(({ id, label }) => ({ href: `/finance/${id}`, label })),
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
        ? <FinanceNavGroup key={group.label} label={group.label} current={group.items.some((item) => item === current)}>{items}</FinanceNavGroup>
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
