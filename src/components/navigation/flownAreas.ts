import { FLOWN_MODULES } from '../flown/registry';

export const FLOWN_AREAS = ['Home', 'Work', 'People', 'Money', 'Make', 'Library'] as const;
export type FlownArea = typeof FLOWN_AREAS[number];

const nativePaths: Record<string, string> = {
  'home-inbox': '/home', 'projects-tasks': '/programs/tasks', calendar: '/calendar',
  contacts: '/customers/organizations', 'customers-sites': '/wildfire/opportunities',
  support: '/customers/support', grants: '/company/grants',
  'parts-inventory': '/engineering/inventory', 'station-deployments': '/wildfire/deployments',
  engineering: '/engineering/projects',
};
const access: Record<string, string> = {
  Home: 'programs', Work: 'programs', People: 'customers', Money: 'finance', Make: 'engineering', Library: 'engineering',
};
export const flownAreaItems = (area: FlownArea) => [
  ...FLOWN_MODULES.filter((module) => module.area === area).map((module) => ({
    key: module.key, label: module.key === 'home-inbox' ? 'Home' : module.key === 'customers-sites' ? 'Find Customers' : module.title,
    path: nativePaths[module.key] ?? `/engineering/flown/${module.key}`,
    access: ['customers-sites', 'station-deployments', 'monitoring', 'compliance'].includes(module.key) ? 'wildfire'
      : module.key === 'space-legal' ? 'legal' : access[area],
  })),
  ...(area === 'Work' ? [{ key: 'messages', label: 'Messages', path: '/messages', access: null }] : []),
  ...(area === 'Money' ? [{ key: 'grants', label: 'Grant Resources', path: '/company/resources', access: 'finance' }] : []),
];

type FlownNavItem = ReturnType<typeof flownAreaItems>[number];
export const pinnedFlownItems: FlownNavItem[] = [
  { key: 'home-inbox', label: 'Home', path: '/home', access: null },
  { key: 'projects-tasks', label: 'Tasks', path: '/programs/tasks', access: 'programs' },
  { key: 'calendar', label: 'Calendar', path: '/calendar', access: 'programs' },
  { key: 'grants', label: 'Grants', path: '/company/grants', access: 'finance' },
  { key: 'grants', label: 'Find Grants', path: '/company/find-grants', access: 'finance' },
];
// Generic Flown modules are gated by the database (module visibility plus role), so the nav only needs visibility.
// Older native screens also need the legacy app access level.
export const flownItemAllowed = (item: FlownNavItem, access: Record<string, number> | null, isVisible: (key: string) => boolean) =>
  (item.key === 'messages' || isVisible(item.key))
  && (!item.access || item.path.startsWith('/engineering/flown/') || (access?.[item.access] ?? 0) >= 1);

export function isFlownItemSelected(path: string, current: string) {
  return current === path || current.startsWith(`${path}/`)
    || (path === '/programs/tasks' && current.startsWith('/programs/task/'))
    || (path === '/messages' && current === '/channels')
    || (path === '/engineering/projects' && /^\/engineering\/(software|mechanical|electrical|systems|review)(\/|$)/.test(current));
}

export const flownAreaFromPath = (path: string): FlownArea | null => FLOWN_AREAS.find((area) =>
  flownAreaItems(area).some((item) => isFlownItemSelected(item.path, path))) ?? null;
