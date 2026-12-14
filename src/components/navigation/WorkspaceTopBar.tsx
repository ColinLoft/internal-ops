import React, { useEffect, useRef, useState } from 'react';
import { Bell, LayoutGrid, Sparkles } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { followWorkspaceLink } from '../../lib/navigate';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { NotificationCenter } from '../notifications/NotificationCenter';
import { GlobalSearch } from './GlobalSearch';
import { allowedPages } from './pageIndex';

const WorkspaceApps: React.FC<{ onNavigate: () => void }> = ({ onNavigate }) => {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const pages = allowedPages(access, isVisible);
  const groups = new Map<string, typeof pages>();
  for (const page of pages) {
    const entries = groups.get(page.area);
    if (entries) entries.push(page);
    else groups.set(page.area, [page]);
  }
  return (
    <nav aria-label="Workspace apps" className="workspace-apps">
      <h2 className="px-2 pb-2 text-sm font-semibold">Workspace apps</h2>
      {Array.from(groups, ([area, entries]) => (
        <div key={area} className="border-t border-white/10 px-2 py-2">
          <h3 className="mb-1 text-xs text-slate-400">{area === 'Home' ? 'Essentials' : area}</h3>
          <ul className="grid grid-cols-2 gap-x-2">
            {entries.map(({ path, label }) => (
              <li key={path}>
                <a href={path} className="flex min-h-11 items-center rounded-md px-2 py-1 text-sm hover:bg-white/10" onClick={(event) => {
                  followWorkspaceLink(event, path);
                  if (event.defaultPrevented) onNavigate();
                }}>{label}</a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
};

export const WorkspaceTopBar: React.FC<{ routePath: string }> = ({ routePath }) => {
  const { unreadNotificationCount } = useWorkspace();
  const [open, setOpen] = useState<'notifications' | 'apps' | null>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLButtonElement>(null);
  const appsRef = useRef<HTMLButtonElement>(null);
  const closeNotifications = () => { setOpen(null); notificationsRef.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !actionsRef.current?.contains(event.target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') close();
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      close();
      (open === 'notifications' ? notificationsRef : appsRef).current?.focus();
    };
    window.addEventListener('popstate', close);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', close);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const count = unreadNotificationCount ?? 0;
  return (
    <header className="workspace-topbar" aria-label="Workspace tools">
      <a href="/home" aria-label="Flown home" onClick={(event) => followWorkspaceLink(event, '/home')} className="workspace-topbar-brand">
        <img src="/brand-icon.png" alt="" />
      </a>
      <GlobalSearch variant="topbar" className="workspace-topbar-search" />
      <div ref={actionsRef} className="workspace-topbar-actions">
        <button ref={notificationsRef} type="button" data-onboarding-target="notifications-button" title="Notifications" aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'} aria-expanded={open === 'notifications'} aria-haspopup="dialog" className="workspace-topbar-control" onClick={() => setOpen(open === 'notifications' ? null : 'notifications')}>
          <Bell aria-hidden="true" strokeWidth={1.75} />
          {count > 0 && <span className="workspace-topbar-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
        </button>
        {open === 'notifications' && <div className="workspace-topbar-panel"><NotificationCenter onClose={closeNotifications} /></div>}
        <button ref={appsRef} type="button" title="Workspace apps" aria-label="Workspace apps" aria-expanded={open === 'apps'} className="workspace-topbar-control" onClick={() => setOpen(open === 'apps' ? null : 'apps')}>
          <LayoutGrid aria-hidden="true" strokeWidth={1.75} />
        </button>
        {open === 'apps' && <div className="workspace-topbar-panel"><WorkspaceApps onNavigate={() => setOpen(null)} /></div>}
        <div className="workspace-topbar-assistant">
          <a href="/assistant" title="Assistant" aria-label="Open Assistant" aria-current={/^\/assistant\/?$/.test(routePath) ? 'page' : undefined} className="workspace-topbar-control" onClick={(event) => followWorkspaceLink(event, '/assistant')}>
            <Sparkles aria-hidden="true" strokeWidth={1.75} />
          </a>
        </div>
      </div>
    </header>
  );
};
