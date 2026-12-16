import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bell, Grip, Plus, Sparkles, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { followWorkspaceLink } from '../../lib/navigate';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';
import { NotificationCenter } from '../notifications/NotificationCenter';
import { AssistantConversation } from '../assistant/AssistantPage';
import { DictationButton } from './Dictation';
import { GlobalSearch } from './GlobalSearch';
import { QuickAddMenu, quickAddItemsFor } from './QuickAddMenu';
import { allowedPages } from './pageIndex';
import { allowedAppGroups, appGroupForPath } from './appGroups';
import { WorkspaceProfile } from './WorkspaceProfile';

const WorkspaceApps: React.FC<{ routePath: string; onNavigate: () => void }> = ({ routePath, onNavigate }) => {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const current = appGroupForPath(routePath)?.id;
  return (
    <nav aria-label="Workspace apps" className="workspace-apps">
      <ul className="workspace-apps-grid">
        {allowedAppGroups(access, isVisible).map(({ id, label, href, icon: Icon }) => (
          <li key={id}>
            <a href={href} aria-current={id === current ? 'page' : undefined} className="workspace-app" onClick={(event) => {
              followWorkspaceLink(event, href);
              if (event.defaultPrevented) onNavigate();
            }}>
              <Icon aria-hidden="true" strokeWidth={1.75} />
              <span>{label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
};

type Menu = 'quickadd' | 'notifications' | 'apps' | 'assistant' | 'profile';

export const WorkspaceTopBar: React.FC<{ routePath: string }> = ({ routePath }) => {
  const { unreadNotificationCount, setIsAddEventOpen } = useWorkspace();
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();
  const quickAddItems = quickAddItemsFor(new Set(allowedPages(access, isVisible).map((page) => page.path)));
  const [open, setOpen] = useState<Menu | null>(null);
  const [assistantStarted, setAssistantStarted] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const triggers = {
    quickadd: useRef<HTMLButtonElement>(null),
    notifications: useRef<HTMLButtonElement>(null),
    apps: useRef<HTMLButtonElement>(null),
    assistant: useRef<HTMLButtonElement>(null),
    profile: useRef<HTMLButtonElement>(null),
  };
  const toggle = (menu: Menu) => {
    if (menu === 'assistant' && /^\/assistant\/?$/.test(routePath)) {
      document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message the Flown assistant"]')?.focus();
      setOpen(null);
      return;
    }
    if (menu === 'assistant') setAssistantStarted(true);
    setOpen(open === menu ? null : menu);
  };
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
  const onAssistantPage = /^\/assistant\/?$/.test(routePath);
  return (
    <header className="workspace-topbar" aria-label="Workspace tools">
      <div className="workspace-topbar-search-slot">
        <GlobalSearch variant="topbar" className="workspace-topbar-search" />
      </div>
      <div ref={actionsRef} className="workspace-topbar-actions">
        <button ref={triggers.quickadd} type="button" title="Create something new" aria-haspopup="menu" aria-expanded={open === 'quickadd'} className="workspace-topbar-create" onClick={() => toggle('quickadd')}>
          <Plus aria-hidden="true" strokeWidth={2.25} />New
        </button>
        {open === 'quickadd' && (
          <div className="workspace-topbar-panel">
            <QuickAddMenu items={quickAddItems} onAddEvent={() => setIsAddEventOpen(true)} onDone={() => setOpen(null)} />
          </div>
        )}
        <DictationButton key={routePath} />
        <button ref={triggers.notifications} type="button" data-onboarding-target="notifications-button" title="Notifications" aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'} aria-expanded={open === 'notifications'} aria-haspopup="dialog" className="workspace-topbar-control" onClick={() => toggle('notifications')}>
          <Bell aria-hidden="true" strokeWidth={1.75} />
          {count > 0 && <span className="workspace-topbar-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
        </button>
        {open === 'notifications' && <div className="workspace-topbar-panel"><NotificationCenter onClose={() => closeTo('notifications')} /></div>}
        <button ref={triggers.apps} type="button" title="Workspace apps" aria-label="Workspace apps" aria-expanded={open === 'apps'} className="workspace-topbar-control" onClick={() => toggle('apps')}>
          <Grip aria-hidden="true" strokeWidth={1.75} />
        </button>
        {open === 'apps' && <div className="workspace-topbar-panel"><WorkspaceApps routePath={routePath} onNavigate={() => closeTo('apps')} /></div>}
        <span className="workspace-topbar-divider" aria-hidden="true" />
        <button ref={triggers.assistant} type="button" title="Assistant" aria-label="Assistant" aria-haspopup="dialog" aria-expanded={open === 'assistant'} className="workspace-topbar-control workspace-topbar-ai" onClick={() => toggle('assistant')}>
          <Sparkles aria-hidden="true" strokeWidth={1.75} />
        </button>
        {assistantStarted && !onAssistantPage && (
          <section role="dialog" aria-label="Assistant" hidden={open !== 'assistant'} className="workspace-assistant-panel">
            <header className="workspace-assistant-head">
              <h2>Assistant</h2>
              <a href="/assistant" className="workspace-assistant-full" onClick={(event) => { followWorkspaceLink(event, '/assistant'); setOpen(null); }}>
                Open full page <ArrowUpRight aria-hidden="true" strokeWidth={1.75} />
              </a>
              <button type="button" aria-label="Close Assistant" className="workspace-topbar-control" onClick={() => closeTo('assistant')}>
                <X aria-hidden="true" strokeWidth={1.75} />
              </button>
            </header>
            <AssistantConversation compact autoFocus={open === 'assistant'} />
          </section>
        )}
        <WorkspaceProfile ref={triggers.profile} open={open === 'profile'} onToggle={() => toggle('profile')} onClose={() => closeTo('profile')} />
      </div>
    </header>
  );
};
