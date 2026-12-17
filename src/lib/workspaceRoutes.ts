export const isKnownWorkspacePath = (pathname: string) =>
  /^\/brand(?:\/[^/]+){0,2}\/?$/.test(pathname) || (
    !/^\/company\/automation(?:\/|$)/.test(pathname)
    && /^\/?(|home|assistant|agent(?:\/[^/]+)?|chat|customers(?:\/[^/]+)*|crm(?:\/[^/]+)*|company(?:\/[^/]+)*|finance(?:\/[^/]+)*|operations(?:\/[^/]+)?|legal(?:\/[^/]+)*|make(?:\/[^/]+){0,3}|engineering(?:\/[^/]+){0,2}|wildfire(?:\/[^/]+)*|help|settings|contact|insights(?:\/[^/]+)*|organization(?:\/[^/]+)?|programs(?:\/[^/]+)*|gtm(?:\/[^/]+)?|calendar|meetings|email|inbox|admin(?:\/[^/]+)?|systems|drive|docs(?:\/[^/]+)?|slides(?:\/[^/]+)?|sheets(?:\/[^/]+)?|forms(?:\/[^/]+)?)\/?$/.test(pathname)
  );

// Old or moved URLs that should land on their current page instead of a 404.
export const legacyWorkspaceRedirect = (pathname: string, search = ''): string | null => {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/assistant') return `/agent${search}`;
  if (path === '/company/home' || path === '/notifications') return '/home';
  if (path === '/company/tasks') return `/programs/tasks${search}`;
  if (path === '/company/ideas' || path === '/company') return `/company/forms${search}`;
  if (path === '/finance/resources' || path === '/company/grant-resources') return `/company/resources${search}`;
  if (/^\/finance\/(?:grants|find-grants|prospects)(?:\/|$)/.test(path)) return `${path.replace('/finance/', '/company/')}${search}`;
  if (path === '/operations' || path === '/operations/tasks') return `/programs/tasks${search}`;
  if (path.startsWith('/operations/')) return `/engineering/flown/requests${search}`;
  const discipline = path.match(/^\/engineering\/(software|mechanical|electrical|systems)$/);
  if (discipline) {
    const params = new URLSearchParams(search);
    params.set('discipline', discipline[1]);
    return `/programs/tasks?${params}`;
  }
  if (path === '/engineering' || path === '/engineering/projects' || path === '/products') return `/make/projects${search}`;
  if (path === '/engineering/inventory') return `/make/inventory${search}`;
  const review = path.match(/^\/engineering\/review(?:\/([^/]+))?$/);
  if (review) return `/make/reviews${review[1] ? `/${review[1]}` : ''}${search}`;
  const engineeringProject = path.match(/^\/(?:engineering|products)\/(?:software|mechanical|electrical|systems)\/([^/]+)$/);
  if (engineeringProject) return `/make/projects/${engineeringProject[1]}/history${search}`;
  if (['/customers', '/customers/contacts', '/customers/companies'].includes(path)) return `/customers/organizations${search}`;
  const legacyForm = path.match(/^\/forms(?:\/([^/]+))?$/);
  if (legacyForm) return `/company/forms${legacyForm[1] ? `?form=${encodeURIComponent(legacyForm[1])}` : ''}`;
  if (path === '/tasks' || path === '/programs') return `/programs/tasks${search}`;
  const legacyTask = path.match(/^\/tasks\/([^/]+)$/);
  if (legacyTask) return `/programs/task/${legacyTask[1]}`;
  if (path === '/programs/calendar') return `/calendar${search}`;
  const legacyProduct = path.match(/^\/products\/(.+)$/);
  if (legacyProduct) return `/engineering/${legacyProduct[1]}${search}`;
  if (path === '/wildfire' || path === '/wildfire/overview') return '/wildfire/opportunities';
  if (path === '/wildfire/requests') return `/customers/support${search}`;
  if (path === '/messages' || path === '/channels') return `/chat${search}`;
  return null;
};
export type WorkspaceTab = 'home' | 'assistant' | 'chat' | 'calendar' | 'admin' | 'customers' | 'company' | 'engineering' | 'settings' | 'insights' | 'programs' | 'wildfire' | 'systems' | 'brand';

export function workspaceTabFromPath(pathname: string): WorkspaceTab | null {
  const canonical = legacyWorkspaceRedirect(pathname)?.split('?')[0] ?? pathname;
  const segment = canonical.replace(/^\/+|\/+$/g, '').split('/')[0];
  if (!segment || ['home', 'meetings', 'operations', 'organization', 'email', 'inbox', 'drive', 'docs', 'slides', 'sheets'].includes(segment)) return 'home';
  if (segment === 'help' || segment === 'crm') return 'customers';
  if (segment === 'assistant' || segment === 'agent') return 'assistant';
  if (segment === 'chat') return 'chat';
  if (['company', 'finance', 'legal', 'gtm', 'forms'].includes(segment)) return 'company';
  if (segment === 'admin') return 'settings';
  if (segment === 'make') return 'engineering';
  if (segment === 'brand') return 'brand';
  if (['customers', 'engineering', 'wildfire', 'insights', 'programs', 'calendar', 'systems', 'settings'].includes(segment)) return segment as WorkspaceTab;
  return null;
}

// Pages that use the slim icon rail instead of the full sidebar.
export const isRailPath = (pathname: string) => /^\/?(|home|assistant|chat|meetings|calendar)\/?$/.test(pathname);
