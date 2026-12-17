import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ChevronDown, Landmark, Wrench, type LucideIcon } from 'lucide-react';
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
    ...(finance.length ? [{ label: 'Live records', items: finance }] : []),
    { label: 'Demo', note: 'Sample data. Banking isn’t connected.', items: [
      { href: '/finance/demo', label: 'Demo overview', tag: 'Sample' },
      ...financeDemoSections.map(({ id, label }) => ({ href: `/finance/${id}`, label, tag: 'Sample' })),
    ] },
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

/** One app-local section nav: a rail on desktop and a section picker on narrow screens. */
export function AppLocalNav({ app, routePath, groups }: { app: LocalApp; routePath: string; groups: LocalNavGroup[] }) {
  const mobile = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (mobile.current) mobile.current.open = false; }, [routePath]);
  const { label, icon: Icon } = appMeta[app];
  const current = groups.flatMap((group) => group.items).find((item) => isCurrent(item.href, routePath));
  const links = <div className="app-local-links">
    {groups.map((group, index) => <div key={group.label ?? index} className="app-local-group" role="group" aria-label={group.label}>
      {group.label && <span className="app-local-caption">{group.label}</span>}
      {group.note && <span className="app-local-note">{group.note}</span>}
      {group.items.map((item) => <a key={item.href} href={item.href} aria-current={item === current ? 'page' : undefined}
        onClick={(event) => followWorkspaceLink(event, item.href)}>
        <span>{item.label}</span>{item.tag && <small>{item.tag}</small>}
      </a>)}
    </div>)}
  </div>;
  return <nav className="app-local-nav" aria-label={`${label} sections`}>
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
  return <div className="app-local-shell">
    <AppLocalNav app={app} routePath={routePath} groups={groups} />
    <div className="app-local-page">{children}</div>
  </div>;
}
