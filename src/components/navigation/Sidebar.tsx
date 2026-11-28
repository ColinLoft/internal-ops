import React, { useEffect, useRef, useState } from 'react';
import {
  House, Lightbulb, MessageSquare, Calendar as CalendarIcon, FolderKanban, Code2, UsersRound, Building2, Settings, ChevronDown, LogOut, Flame, Network, Bell, X, Landmark, Package, Plane,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { supabase } from '../../lib/supabase';
import { GlobalSearch } from './GlobalSearch';
import { getSectionTabs, isSectionSelected } from './sectionTabs';
import { NotificationCenter } from '../notifications/NotificationCenter';

type Tab = ReturnType<typeof useWorkspace>['activeTab'];
type NavItem = { id: Tab; label: string; icon: React.ComponentType<{ className?: string }>; path?: string; access?: string };

const dailyItems: NavItem[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'company', label: 'Pipeline', icon: Landmark, path: '/company/grants', access: 'finance' },
  { id: 'customers', label: 'Companies', icon: Building2, path: '/customers/organizations', access: 'customers' },
  { id: 'programs', label: 'Tasks', icon: FolderKanban, path: '/programs/tasks' },
  { id: 'calendar', label: 'Calendar', icon: CalendarIcon, path: '/calendar' },
  { id: 'engineering', label: 'Inventory', icon: Package, path: '/engineering/hardware/inventory', access: 'engineering' },
  { id: 'engineering', label: 'Hardware', icon: Plane, path: '/engineering/hardware/flights', access: 'engineering' },
];
const moreItems: NavItem[] = [
  { id: 'messages', label: 'Messages', icon: MessageSquare, path: '/messages' },
  { id: 'insights', label: 'Insights', icon: Lightbulb },
  { id: 'systems', label: 'Systems monitoring', icon: Network, access: 'systems' },
  { id: 'engineering', label: 'Engineering', icon: Code2 },
  { id: 'customers', label: 'Customer tools', icon: UsersRound },
  { id: 'company', label: 'Company tools', icon: Building2 },
  { id: 'wildfire', label: 'Wildfire operations', icon: Flame, access: 'wildfire' },
];

const accessKey: Partial<Record<Tab, string>> = { customers: 'customers', admin: 'systems', systems: 'systems', wildfire: 'wildfire', engineering: 'engineering' };

interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isMobileOpen = false, onCloseMobile }) => {
  const { activeTab, setActiveTab, conversations, currentUser, logout, unreadNotificationCount } = useWorkspace();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('flown-sidebar-groups') || '{}'); } catch { return {}; } });
  const access = useAllAppAccess();
  const [routePath, setRoutePath] = useState(() => window.location.pathname);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const [supportUnread, setSupportUnread] = useState(0);

  useEffect(() => {
    const handleRoute = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', handleRoute);
    return () => window.removeEventListener('popstate', handleRoute);
  }, []);

  useEffect(() => {
    localStorage.setItem('flown-sidebar-groups', JSON.stringify(openGroups));
  }, [openGroups]);

  const firstRoute = useRef(true);
  useEffect(() => {
    if (firstRoute.current) { firstRoute.current = false; return; }
    setNotificationsOpen(false);
  }, [routePath, activeTab]);

  useEffect(() => {
    if (!isMobileOpen && window.innerWidth < 768) setNotificationsOpen(false);
  }, [isMobileOpen]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!notificationsRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setNotificationsOpen(false);
        notificationsRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [chats, tickets] = await Promise.all([
        supabase.from('support_conversations').select('unread_staff').gt('unread_staff', 0).limit(200),
        supabase.from('support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'new').neq('requester_id', currentUser.id),
      ]);
      // Counts tickets from other people; non-agents can only read their own, so it stays 0 for them.
      if (active && !chats.error) setSupportUnread((chats.data ?? []).reduce((sum, row) => sum + (row.unread_staff as number), 0) + (tickets.count ?? 0));
    };
    void load();
    const timer = window.setInterval(load, 30000);
    const refresh = () => void load();
    window.addEventListener('flown-support-changed', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('flown-support-changed', refresh);
    };
  }, [currentUser.id]);

  const hasAppAccess = (key: string) => !access || (access[key] ?? 0) >= 1;
  const hasAccess = (item: NavItem) => {
    const key = item.access || accessKey[item.id];
    return !key || !access || (access[key] ?? 0) >= 1 || (item.id === 'admin' && currentUser.systemRole === 'admin');
  };
  const unread = (id: Tab) => id === 'messages' ? conversations.reduce((sum, item) => sum + (item.unreadCount || 0), 0) : id === 'customers' ? supportUnread : 0;
  const goTo = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    onCloseMobile?.();
  };
  const pathMatches = (path: string) => routePath === path || routePath.startsWith(`${path}/`);
  const dailyRouteActive = (id: Tab) => dailyItems.some((item) => item.id === id && item.path && pathMatches(item.path));
  const isActive = (item: NavItem) => item.path
    ? (activeTab === item.id || (item.id === 'messages' && activeTab === 'channels')) && pathMatches(item.path)
    : (activeTab === item.id || (item.id === 'messages' && activeTab === 'channels')) && !dailyRouteActive(item.id);
  const isMoreActive = moreItems.some(isActive) || (!dailyItems.some(isActive) && activeTab !== 'settings');
  const moreOpen = openGroups.more ?? isMoreActive;
  const visiblePages = (item: NavItem) => (getSectionTabs(item.id, routePath) ?? [])
    .filter((page) => !dailyItems.some((daily) => daily.path === page.path))
    .filter((page) => !page.access || hasAppAccess(page.access));
  const visibleMoreItems = moreItems.filter(hasAccess).filter((item) => item.path || item.id === 'systems' || visiblePages(item).length > 0);

  const statusColor = currentUser.status === 'online' ? 'bg-emerald-400' : 'bg-slate-400';
  const row = (active: boolean) => `workspace-nav-item group flex min-h-10 w-full items-center gap-2.5 px-2.5 text-left text-sm transition-colors ${active ? 'font-semibold' : 'font-medium'}`;

  return (
    <aside
      id="workspace-navigation"
      aria-label="Primary navigation"
      className={`workspace-sidebar fixed inset-0 z-50 flex w-full shrink-0 select-none flex-col border-r transition-transform duration-200 motion-reduce:transition-none md:static md:z-30 md:w-56 md:translate-x-0 md:visible ${isMobileOpen ? 'translate-x-0 visible' : '-translate-x-full invisible'}`}
    >
      <div className="workspace-sidebar-brand flex items-center gap-2 p-4 pb-3 md:p-3 md:pb-2.5">
        <button
          type="button"
          onClick={() => { setActiveTab('home'); goTo('/home'); }}
          title="Flown home"
          className="flex h-12 min-w-0 flex-1 items-center justify-start gap-2 rounded-lg transition-colors hover:bg-white/10 md:h-14"
        >
          <img src="/flown-logo.png" alt="Flown" className="h-9 w-auto max-w-full object-contain object-left brightness-0 invert md:h-11" />
          <span className="text-sm font-semibold text-white">Ops</span>
        </button>
        <button type="button" aria-label="Close navigation" onClick={() => onCloseMobile?.()} className="rounded-lg p-2 text-white/75 hover:bg-white/10 hover:text-white md:hidden"><X className="h-5 w-5" /></button>
      </div>

      <div className="px-3 pb-3"><GlobalSearch /></div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-1 [scrollbar-color:rgba(255,255,255,0.18)_transparent] [scrollbar-width:thin]">
        <p className="workspace-nav-group px-2.5 pb-1 pt-2.5 text-xs font-medium">Daily</p>
        <ul className="space-y-0.5">
          {dailyItems.filter(hasAccess).map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            const badge = unread(item.id);
            return <li key={item.id}>
              <button type="button" aria-current={active ? 'page' : undefined} onClick={() => { if (item.path) goTo(item.path); else { setActiveTab(item.id); onCloseMobile?.(); } }} className={row(active)}>
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-white/60 group-hover:text-white'} transition-colors`} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {badge > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold leading-none text-white"><span className="sr-only">{badge} unread, </span>{badge > 99 ? '99+' : badge}</span>}
              </button>
            </li>;
          })}
        </ul>
        <div className="mt-4">
          <button type="button" aria-expanded={moreOpen} onClick={() => setOpenGroups((current) => ({ ...current, more: !moreOpen }))} className="workspace-nav-group flex w-full items-center justify-between px-2.5 pb-1 pt-2.5 text-xs font-medium transition-colors">
            More
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
          </button>
          {moreOpen && <ul className="mt-1 space-y-0.5">
            {visibleMoreItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              const pages = visiblePages(item);
              const badge = unread(item.id);
              return <li key={item.id}>
                <button type="button" aria-current={active && pages.length === 0 ? 'page' : undefined} aria-expanded={pages.length > 0 ? active : undefined} onClick={() => { if (item.path) goTo(item.path); else { setActiveTab(item.id); onCloseMobile?.(); } }} className={row(active && pages.length === 0)}>
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-white/60 group-hover:text-white'} transition-colors`} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {badge > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold leading-none text-white">{badge > 99 ? '99+' : badge}</span>}
                  {pages.length > 0 && <ChevronDown className={`h-3.5 w-3.5 transition-transform ${active ? 'rotate-180' : ''}`} />}
                </button>
                {active && pages.length > 0 && <ul className="ml-3 mt-0.5 space-y-0.5 border-l border-white/10 pl-2">
                  {pages.map((child) => {
                    const ChildIcon = child.icon;
                    const selected = isSectionSelected(child, routePath);
                    return <li key={child.path}>
                      <button type="button" aria-current={selected ? 'page' : undefined} onClick={() => goTo(child.path)} className={row(selected)}>
                        <ChildIcon className={`h-4 w-4 shrink-0 ${selected ? 'text-white' : 'text-white/60 group-hover:text-white'} transition-colors`} />
                        <span className="min-w-0 flex-1 truncate">{child.label}</span>
                        {child.path === '/customers/support' && unread('customers') > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold leading-none text-white">{unread('customers')}</span>}
                      </button>
                    </li>;
                  })}
                </ul>}
              </li>;
            })}
          </ul>}
        </div>
      </nav>

      <div className="space-y-0.5 border-t border-white/15 p-2.5">
        <div className="relative" ref={notificationsRef}>
          <button type="button" data-onboarding-target="notifications-button" aria-label={`Notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ''}`} aria-haspopup="dialog" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((value) => !value)} className={row(notificationsOpen)}>
            <Bell className="h-[17px] w-[17px] shrink-0 text-white/80" />
            <span className="flex-1">Notifications</span>
            {unreadNotificationCount > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white">{unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}</span>}
          </button>
          {notificationsOpen && <div className="absolute bottom-full left-0 pb-2 md:bottom-0 md:left-full md:pb-0 md:pl-2"><NotificationCenter onClose={() => setNotificationsOpen(false)} /></div>}
        </div>
        <button type="button" title="Settings" aria-current={activeTab === 'settings' ? 'page' : undefined} onClick={() => { setActiveTab('settings'); onCloseMobile?.(); }} className={row(activeTab === 'settings')}>
          <Settings className="h-[17px] w-[17px] shrink-0 text-white/80" />
          Settings
        </button>
        <div className="pt-1">
          <div data-onboarding-target="profile-summary" className="workspace-sidebar-account flex items-center gap-2.5 p-2 transition-colors">
            <span title={`${currentUser.name} (${currentUser.role})`} className="relative block shrink-0 rounded-full">
              {currentUser.avatar ? <img src={currentUser.avatar} alt={currentUser.name} className="h-8 w-8 rounded-full border border-white/40 object-cover" /> : <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white" aria-label={currentUser.name}>{currentUser.name.slice(0, 2).toUpperCase()}</span>}
              <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-black ${statusColor}`} />
            </span>
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-white">{currentUser.name}</span><span className="block truncate text-[11px] text-white/75">{currentUser.role}</span></span>
                <button type="button" onClick={() => void logout()} aria-label="Sign out" title="Sign out" className="rounded-lg p-1 text-white/80 hover:bg-white/20 hover:text-white transition-colors"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </div>
    </aside>
  );
};
