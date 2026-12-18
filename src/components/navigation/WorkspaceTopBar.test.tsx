// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceTopBar } from './WorkspaceTopBar';
import { NavigationRail } from './NavigationRail';

const setIsAddEventOpen = vi.hoisted(() => vi.fn());
const setIsProfileSettingsOpen = vi.hoisted(() => vi.fn());
const { markAllNotificationsRead, markNotificationRead } = vi.hoisted(() => ({
  markAllNotificationsRead: vi.fn(), markNotificationRead: vi.fn(),
}));
const runSmartSearch = vi.hoisted(() => vi.fn());
const currentUser = { id: 'member', name: 'Morgan Lee', status: 'online' };
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => {
    const [searchQuery, setSearchQuery] = useState('');
    return {
      currentUser, workspaceSettings: { accentColor: 'blue' }, searchQuery, setSearchQuery, users: [], calendarEvents: [],
      unreadNotificationCount: 3, setIsAddEventOpen, setIsProfileSettingsOpen, markAllNotificationsRead, markNotificationRead,
      notifications: [{
        id: 'notice-1', title: 'Calendar invite', description: 'Site visit', createdAt: new Date().toISOString(),
        type: 'calendar', isRead: false, linkPath: '/calendar',
      }, {
        id: 'notice-2', title: 'Alex mentioned you', createdAt: new Date().toISOString(),
        type: 'mention', isRead: false, linkPath: '/chat',
      }, {
        id: 'notice-3', title: 'New message from Jordan', createdAt: new Date().toISOString(),
        type: 'message', isRead: true, linkPath: '/chat',
      }, {
        id: 'notice-4', title: 'Overdue follow-up: grant application', createdAt: new Date().toISOString(),
        type: 'system', isRead: false, linkPath: '/company/grants',
      }],
    };
  },
}));
vi.mock('../../lib/supabase', () => ({ supabase: {
  functions: { invoke: vi.fn() },
  from: () => ({ select: () => ({ limit: async () => ({ error: null }) }) }),
  rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.make_access(p_area) in the schema cache' } }),
} }));
vi.mock('../../lib/appUpdate', () => ({ checkForUpdate: async () => false, installApp: vi.fn(), useAppUpdate: () => ({ canInstall: false, updateReady: false }) }));
vi.mock('../../lib/useAppAccess', () => ({ useAllAppAccess: () => ({ programs: 2, finance: 0 }) }));
vi.mock('../../lib/useModuleVisibility', () => ({ useModuleVisibility: () => ({ isVisible: (key: string) => key !== 'requests' }) }));
vi.mock('../../lib/useRecordSearch', () => ({ useRecordSearch: () => [] }));
vi.mock('../../lib/smartSearch', () => ({ runSmartSearch }));

describe('Workspace top bar', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    history.replaceState({}, '', '/home');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<><NavigationRail routePath="/home" /><WorkspaceTopBar routePath="/home" /></>));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    host.remove();
    history.replaceState({}, '', '/');
  });

  it('opens notifications with the real unread count and restores focus when dismissed', async () => {
    const bell = host.querySelector<HTMLButtonElement>('[aria-label="Notifications, 3 unread"]')!;
    await act(async () => bell.click());
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(bell);
  });

  it('marks all notifications read and opens a notification’s linked page', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Notifications, 3 unread"]')!.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')];
    const row = buttons.find((button) => button.textContent?.includes('Calendar invite'))!;
    const markAsRead = dialog.querySelector<HTMLButtonElement>('[aria-label="Mark as read: Calendar invite"]')!;
    await act(async () => markAsRead.click());
    expect(markNotificationRead).toHaveBeenCalledWith('notice-1');
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(row);
    markNotificationRead.mockClear();
    await act(async () => buttons.find((button) => button.textContent === 'Mark all as read')!.click());
    expect(markAllNotificationsRead).toHaveBeenCalledOnce();
    await act(async () => row.click());
    expect(markNotificationRead).toHaveBeenCalledWith('notice-1');
    expect(location.pathname).toBe('/calendar');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it('filters notifications with unread category counts and keyboard navigation', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Notifications, 3 unread"]')!.click());
    const [all, messages, system] = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const feed = host.querySelector<HTMLElement>('[role="tabpanel"]')!;
    expect([all, messages, system].map((tab) => tab.textContent)).toEqual(['All3 unread', 'Messages1 unread', 'System2 unread']);

    await act(async () => messages.click());
    expect(messages.getAttribute('aria-selected')).toBe('true');
    expect(feed.textContent).toContain('Alex mentioned you');
    expect(feed.textContent).toContain('New message from Jordan');
    expect(feed.textContent).not.toContain('Calendar invite');

    await act(async () => messages.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(document.activeElement).toBe(system);
    expect(system.getAttribute('aria-selected')).toBe('true');
    expect(feed.getAttribute('aria-labelledby')).toBe(system.id);
    expect(feed.textContent).toContain('Calendar invite');
    expect(feed.textContent).not.toContain('Alex mentioned you');
    expect(feed.querySelector('.notification-popover-meta [data-overdue]')?.textContent).toBe('Overdue');
  });

  it('opens permitted modules from the launcher without exposing hidden or restricted destinations', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Workspace apps"]')!.click());
    const launcher = host.querySelector('nav[aria-label="Workspace apps"]')!;
    expect(launcher.querySelector('a[href="/company/grants"]')).toBeNull();
    expect(launcher.querySelector('a[href="/engineering/flown/requests"]')).toBeNull();
    expect(launcher.querySelector('a[href="/engineering/flown/budget-expenses"]')?.textContent).toBe('Finance');
    expect(launcher.querySelector('a[href="/home"]')).toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(launcher.querySelector('a[href="/make"]')?.textContent).toBe('MakePreview');
    expect(launcher.querySelector('a[href="/brand"]')?.textContent).toBe('Brand');
    await act(async () => launcher.querySelector<HTMLAnchorElement>('a[href="/programs/tasks"]')!.click());
    expect(location.pathname).toBe('/programs/tasks');
    expect(host.querySelector('nav[aria-label="Workspace apps"]')).toBeNull();
  });

  it.each([
    ['Chat', '/chat'], ['Meetings', '/meetings'], ['Calendar', '/calendar'],
  ])('opens %s from its own app tile and returns Home through the logo', async (label, path) => {
    const [logo] = host.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Primary navigation"] a');
    expect(logo.getAttribute('aria-label')).toBe('Flown home');
    expect(logo.parentElement!.children).toHaveLength(1);

    const selector = host.querySelector<HTMLButtonElement>('button[aria-label="Workspace apps"]')!;
    await act(async () => selector.click());
    const app = host.querySelector<HTMLAnchorElement>(`nav[aria-label="Workspace apps"] a[href="${path}"]`)!;
    expect(app.textContent).toBe(label);
    await act(async () => app.click());
    expect(location.pathname).toBe(path);
    expect(document.activeElement).toBe(selector);
    await act(async () => logo.click());
    expect(location.pathname).toBe('/home');
  });

  it('keeps support accessible through the relocated profile menu', async () => {
    const profile = host.querySelector<HTMLButtonElement>('header button[aria-label="Profile and settings"]')!;
    await act(async () => profile.click());
    const menu = host.querySelector('[role="group"][aria-label="Profile and settings"]')!;
    await act(async () => menu.querySelector<HTMLButtonElement>('button[aria-label="Report a bug"]')!.click());
    expect(host.querySelector('[role="group"][aria-label="Profile and settings"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"] h2')?.textContent).toBe('Report a bug');
  });

  it('dismisses the account menu with Escape and still opens profile settings', async () => {
    const profile = host.querySelector<HTMLButtonElement>('header button[aria-label="Profile and settings"]')!;
    await act(async () => profile.click());
    const panelId = profile.getAttribute('aria-controls')!;
    expect(document.getElementById(panelId)?.textContent).toContain('Morgan Lee');
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(document.getElementById(panelId)).toBeNull();
    expect(document.activeElement).toBe(profile);
    await act(async () => profile.click());
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Edit profile"]')!.click());
    expect(setIsProfileSettingsOpen).toHaveBeenCalledWith(true);
    expect(profile.getAttribute('aria-expanded')).toBe('false');
  });

  it('offers only the quick-add forms the person can open', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button.workspace-topbar-create')!.click());
    const items = [...host.querySelectorAll('[role="menuitem"]')].map((item) => item.querySelector('.workspace-menu-label')?.textContent);
    expect(items).toEqual(['Task', 'Event', 'Reimbursement']);
    expect([...host.querySelectorAll('[role="menu"] [role="group"]')].map((group) => group.getAttribute('aria-label'))).toEqual(['Work', 'Operations']);
    expect(document.activeElement).toBe(host.querySelector('[role="menuitem"]'));
    await act(async () => host.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
    expect(`${location.pathname}${location.search}`).toBe('/programs/tasks?newTask=');
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });

  it('opens the calendar event form from quick add', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button.workspace-topbar-create')!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')][1].click());
    expect(setIsAddEventOpen).toHaveBeenCalledWith(true);
  });

  it('keeps search in the toolbar without separate voice or Assistant buttons', () => {
    expect(host.querySelector('input[aria-label="Search Flown"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Start voice input"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Assistant"]')).toBeNull();
  });
});
