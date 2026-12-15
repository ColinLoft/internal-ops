// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceTopBar } from './WorkspaceTopBar';

const setIsAddEventOpen = vi.hoisted(() => vi.fn());
const { markAllNotificationsRead, markNotificationRead } = vi.hoisted(() => ({
  markAllNotificationsRead: vi.fn(), markNotificationRead: vi.fn(),
}));
const runSmartSearch = vi.hoisted(() => vi.fn());
vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => {
    const [searchQuery, setSearchQuery] = useState('');
    return {
      searchQuery, setSearchQuery, users: [], calendarEvents: [],
      unreadNotificationCount: 3, setIsAddEventOpen, markAllNotificationsRead, markNotificationRead,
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
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('../assistant/AssistantPage', () => ({ AssistantConversation: () => <p>Assistant conversation</p> }));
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
    await act(async () => root.render(<WorkspaceTopBar routePath="/home" />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    host.remove();
    history.replaceState({}, '', '/');
  });

  it.each([false, true])('inserts a manual voice draft without submitting (smart: %s)', async (smart) => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    runSmartSearch.mockClear();
    if (smart) await act(async () => host.querySelector<HTMLButtonElement>('.workspace-search-smart')!.click());
    const mic = host.querySelector<HTMLButtonElement>('button[aria-label="Voice input"]')!;
    await act(async () => mic.click());
    const draft = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Transcription"]')!;
    expect(draft.parentElement?.textContent).toContain('Speech recognition is unavailable');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(draft, 'Station parts');
      draft.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector<HTMLButtonElement>('.workspace-voice-insert')!.click());
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(input.value).toBe('Station parts');
    expect(input.getAttribute('aria-label')).toBe(smart ? 'Smart search: describe the records you need' : 'Search Flown');
    expect(document.activeElement).toBe(input);
    expect(runSmartSearch).not.toHaveBeenCalled();
    expect(location.pathname).toBe('/home');

    await act(async () => mic.click());
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(host.querySelector('textarea[aria-label="Transcription"]')).toBeNull();
    expect(document.activeElement).toBe(mic);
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
    expect(launcher.querySelector('a[aria-label="Finance"]')?.getAttribute('href')).toBe('/engineering/flown/budget-expenses');
    expect(launcher.querySelector('a[href="/calendar"], a[href="/home"]')).toBeNull();
    await act(async () => launcher.querySelector<HTMLAnchorElement>('a[href="/programs/tasks"]')!.click());
    expect(location.pathname).toBe('/programs/tasks');
    expect(host.querySelector('nav[aria-label="Workspace apps"]')).toBeNull();
  });

  it('offers only the quick-add forms the person can open', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button.workspace-topbar-create')!.click());
    const items = [...host.querySelectorAll('[role="menuitem"]')].map((item) => item.querySelector('.workspace-menu-label')?.textContent);
    expect(items).toEqual(['New task', 'New event']);
    await act(async () => host.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
    expect(`${location.pathname}${location.search}`).toBe('/programs/tasks?newTask=');
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });

  it('opens the calendar event form from quick add', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button.workspace-topbar-create')!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')][1].click());
    expect(setIsAddEventOpen).toHaveBeenCalledWith(true);
  });

  it('keeps the Assistant conversation when the panel is closed and reopened', async () => {
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Assistant"]')!;
    await act(async () => trigger.click());
    const panel = host.querySelector<HTMLElement>('section[aria-label="Assistant"]')!;
    expect(panel.hidden).toBe(false);
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    await act(async () => trigger.click());
    expect(host.querySelector('section[aria-label="Assistant"]')).toBe(panel);
  });
});
