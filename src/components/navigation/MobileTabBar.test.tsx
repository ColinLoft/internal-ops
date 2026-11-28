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
    window.history.replaceState({}, '', '/company/grants');
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<MobileTabBar isMenuOpen={false} onToggleMenu={vi.fn()} />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.history.replaceState({}, '', '/');
  });

  it('keeps global destinations stable and marks the More menu for secondary sections', async () => {
    const nav = container.querySelector('[aria-label="Main"]')!;
    const buttons = [...nav.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent?.trim().replace(/\s*\d+$/, ''))).toEqual([
      'Home', 'Pipeline', 'Tasks', 'Calendar', 'More',
    ]);
    expect(buttons[1]?.getAttribute('aria-current')).toBe('page');
    expect(buttons[buttons.length - 1]?.classList.contains('is-current-section')).toBe(false);

    await act(async () => buttons[2]?.click());
    expect(window.location.pathname).toBe('/programs/tasks');
    expect(mock.setActiveTab).not.toHaveBeenCalled();
  });
});
