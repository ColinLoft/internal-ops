// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  setSearchQuery: vi.fn(),
  setActiveTab: vi.fn(),
  setActiveConversationId: vi.fn(),
  setActiveChannelId: vi.fn(),
  openUserProfile: vi.fn(),
  engineeringAccess: 2,
}));

vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    ...mock,
    channels: [],
    conversations: [],
    messages: {},
    users: [],
    calendarEvents: [],
    searchQuery: '',
  }),
}));

vi.mock('../../lib/useRecordSearch', () => ({ useRecordSearch: () => [] }));
vi.mock('../../lib/useAppAccess', () => ({
  useAppAccess: () => ({ level: mock.engineeringAccess, loaded: true }),
}));

import { GlobalSearch } from './GlobalSearch';

let container: HTMLDivElement;
let root: Root;

describe('global command bar', () => {
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.clearAllMocks();
    mock.engineeringAccess = 2;
    window.history.replaceState({}, '', '/home');
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<GlobalSearch />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('opens from the keyboard shortcut and navigates to a selected command', async () => {
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search records or commands"]')!;
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));

    expect(window.location.pathname).toBe('/programs/tasks');
    expect(window.location.search).toBe('?newTask=');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('closes on Escape', async () => {
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('opens the new-grant form from the command bar', async () => {
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search records or commands"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(input, 'new grant');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const command = [...container.querySelectorAll<HTMLButtonElement>('button[role="option"]')].find((button) => button.textContent?.includes('New grant'))!;
    await act(async () => command.click());
    expect(window.location.pathname).toBe('/company/grants');
    expect(window.location.search).toBe('?newGrant=1');
  });

  it('opens the flight log form from the command bar', async () => {
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })));
    const command = [...container.querySelectorAll<HTMLButtonElement>('button[role="option"]')].find((button) => button.textContent?.includes('Log flight'))!;
    await act(async () => command.click());
    expect(window.location.pathname).toBe('/engineering/hardware/flights');
    expect(window.location.search).toBe('?newFlight=1');
  });

  it('does not offer retired Messages navigation', async () => {
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search records or commands"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(input, 'messages');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect([...container.querySelectorAll('button[role="option"]')].some((button) => button.textContent?.includes('Messages'))).toBe(false);
  });

  it('does not offer flight logging to users without engineering edit access', async () => {
    mock.engineeringAccess = 1;
    await act(async () => root.render(<GlobalSearch />));
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })));
    expect([...container.querySelectorAll('button[role="option"]')].some((button) => button.textContent?.includes('Log flight'))).toBe(false);
  });
});
