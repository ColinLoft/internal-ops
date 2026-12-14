// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceTopBar } from './WorkspaceTopBar';

vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ unreadNotificationCount: 3 }) }));
vi.mock('../../lib/useAppAccess', () => ({ useAllAppAccess: () => ({ programs: 2, finance: 0 }) }));
vi.mock('../../lib/useModuleVisibility', () => ({ useModuleVisibility: () => ({ isVisible: (key: string) => key !== 'requests' }) }));
vi.mock('./GlobalSearch', () => ({ GlobalSearch: () => <input aria-label="Search Flown" /> }));
vi.mock('../notifications/NotificationCenter', () => ({ NotificationCenter: ({ onClose }: { onClose: () => void }) => (
  <div role="dialog"><button type="button" onClick={onClose}>Close notifications</button></div>
) }));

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

  it('opens permitted modules from the launcher without exposing hidden or restricted destinations', async () => {
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Workspace apps"]')!.click());
    const launcher = host.querySelector('nav[aria-label="Workspace apps"]')!;
    expect(launcher.querySelector('a[href="/company/grants"]')).toBeNull();
    expect(launcher.querySelector('a[href="/engineering/flown/requests"]')).toBeNull();
    await act(async () => launcher.querySelector<HTMLAnchorElement>('a[href="/programs/tasks"]')!.click());
    expect(location.pathname).toBe('/programs/tasks');
    expect(host.querySelector('nav[aria-label="Workspace apps"]')).toBeNull();
  });
});
