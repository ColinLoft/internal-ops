import React, { useEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, Grip, Plus } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { followWorkspaceLink } from '../../lib/navigate';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useAppReadiness } from '../../lib/appReadiness';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { NotificationCenter } from '../notifications/NotificationCenter';
import { GlobalSearch } from './GlobalSearch';
import { QuickAddMenu, quickAddItemsFor } from './QuickAddMenu';
import { allowedPages } from './pageIndex';
import { allowedAppGroups, appGroupForPath } from './appGroups';
import { WorkspaceProfile } from './WorkspaceProfile';
import { TopbarPopover } from './TopbarPopover';

const WorkspaceApps: React.FC<{ routePath: string; onNavigate: () => void }> = ({ routePath, onNavigate }) => {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const readiness = useAppReadiness();
  const current = appGroupForPath(routePath);
  return (
    <nav aria-label="Workspace apps" className="workspace-apps flown-popover-surface">
      <header className="flown-popover-head">
        <p className="flown-popover-title">Flown apps</p>
        <p className="flown-popover-sub">Your workspace</p>
      </header>
      <ul className="workspace-apps-grid">
        {allowedAppGroups(access, isVisible).map(({ id, label, href, icon: Icon }) => {
          const preview = (id === 'crm' || id === 'make') && readiness[id] === 'preview';
          return <li key={id}>
            <a href={href} aria-current={id === current?.id ? 'page' : undefined} className="workspace-app" onClick={(event) => {
              followWorkspaceLink(event, href);
              if (event.defaultPrevented) onNavigate();
            }}>
              <Icon aria-hidden="true" strokeWidth={1.75} />
              <span>{label}</span>
              {preview && <span className="workspace-app-tag">Preview</span>}
            </a>
          </li>;
        })}
      </ul>
    </nav>
  );
};

type Menu = 'quickadd' | 'notifications' | 'apps' | 'profile';

export const WorkspaceTopBar: React.FC<{ routePath: string }> = ({ routePath }) => {
  const { unreadNotificationCount, setIsAddEventOpen } = useWorkspace();
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const quickAddItems = quickAddItemsFor(new Set(allowedPages(access, isVisible).map((page) => page.path)));
  const [open, setOpen] = useState<Menu | null>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const triggers = {
    quickadd: useRef<HTMLButtonElement>(null),
    notifications: useRef<HTMLButtonElement>(null),
    apps: useRef<HTMLButtonElement>(null),
    profile: useRef<HTMLButtonElement>(null),
  };
  const toggle = (menu: Menu) => setOpen((current) => current === menu ? null : menu);
  const closeTo = (menu: Menu) => { setOpen(null); triggers[menu].current?.focus(); };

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
      triggers[open].current?.focus();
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
      <div className="workspace-topbar-search-slot">
        <GlobalSearch variant="topbar" className="workspace-topbar-search" />
      </div>
      <div ref={actionsRef} className="workspace-topbar-actions">
        <button ref={triggers.quickadd} type="button" title="Create something new" aria-label="New" aria-haspopup="menu" aria-expanded={open === 'quickadd'} className="workspace-topbar-create" onClick={() => toggle('quickadd')}>
          <Plus aria-hidden="true" strokeWidth={2.25} /><span>New</span>
          <ChevronDown aria-hidden="true" strokeWidth={2} className="workspace-topbar-create-caret" />
        </button>
        <TopbarPopover open={open === 'quickadd'} anchor={triggers.quickadd}>
          <QuickAddMenu items={quickAddItems} onAddEvent={() => setIsAddEventOpen(true)} onDone={() => setOpen(null)} />
        </TopbarPopover>
        <button ref={triggers.notifications} type="button" data-onboarding-target="notifications-button" title="Notifications" aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'} aria-expanded={open === 'notifications'} aria-haspopup="dialog" className="workspace-topbar-control" onClick={() => toggle('notifications')}>
          <Bell aria-hidden="true" strokeWidth={1.75} />
          {count > 0 && <span className="workspace-topbar-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
        </button>
        <TopbarPopover open={open === 'notifications'} anchor={triggers.notifications}><NotificationCenter onClose={() => closeTo('notifications')} /></TopbarPopover>
        <button ref={triggers.apps} type="button" title="Workspace apps" aria-label="Workspace apps" aria-haspopup="true" aria-expanded={open === 'apps'} className="workspace-topbar-control" onClick={() => toggle('apps')}>
          <Grip aria-hidden="true" strokeWidth={1.75} />
        </button>
        <TopbarPopover open={open === 'apps'} anchor={triggers.apps}><WorkspaceApps routePath={routePath} onNavigate={() => closeTo('apps')} /></TopbarPopover>
        <WorkspaceProfile ref={triggers.profile} anchor={triggers.profile} open={open === 'profile'} onToggle={() => toggle('profile')} onClose={() => closeTo('profile')} />
      </div>
    </header>
  );
};
