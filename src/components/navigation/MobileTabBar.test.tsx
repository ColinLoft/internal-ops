// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  activeTab: 'company',
  conversations: [],
  setActiveTab: vi.fn(),
}));

vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => mock,
}));

import { MobileTabBar } from './MobileTabBar';

let container: HTMLDivElement;
let root: Root;

describe('mobile primary navigation', () => {
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.activeTab = 'company';
    mock.setActiveTab.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<MobileTabBar isMenuOpen={false} onToggleMenu={vi.fn()} />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps global destinations stable and marks the More menu for secondary sections', async () => {
    const nav = container.querySelector('[aria-label="Main"]')!;
    const buttons = [...nav.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent?.trim().replace(/\s*\d+$/, ''))).toEqual([
      'Home', 'Messages', 'Tasks', 'Calendar', 'More',
    ]);
    expect(buttons[buttons.length - 1]?.classList.contains('is-current-section')).toBe(true);

    mock.activeTab = 'messages';
    await act(async () => root.render(<MobileTabBar isMenuOpen={false} onToggleMenu={vi.fn()} />));
    const messages = [...nav.querySelectorAll('button')].find((button) => button.textContent?.includes('Messages'))!;
    expect(messages.getAttribute('aria-current')).toBe('page');
    expect(nav.querySelector('.is-current-section')).toBeNull();
  });
});
