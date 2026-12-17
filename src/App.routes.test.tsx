// @vitest-environment jsdom
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ isAuthenticated: false, isAuthLoading: true }));
vi.mock('./context/WorkspaceContext', () => ({
  WorkspaceProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useWorkspace: () => ({ ...session, activeTab: 'home', currentUser: { id: 'staff' }, callSession: { active: false } }),
}));
vi.mock('./components/navigation/NavigationRail', () => ({ NavigationRail: () => <aside>Core navigation</aside> }));
vi.mock('./components/navigation/WorkspaceTopBar', () => ({ WorkspaceTopBar: () => <header>Workspace tools</header> }));
vi.mock('./components/home/HomePage', () => ({ HomePage: () => <main>Home dashboard</main> }));
vi.mock('./components/assistant/AssistantPage', () => ({ AssistantPage: () => <main>Workspace assistant</main> }));
vi.mock('./components/agent/AgentWorkspace', () => ({ AgentWorkspace: () => <main>Flown Agent workspace</main> }));
vi.mock('./components/chat/ChatPage', () => ({ ChatPage: () => <main>Channels and messages</main> }));
vi.mock('./components/programs/ProgramsPage', () => ({ ProgramsPage: () => <main>Tasks list</main> }));
vi.mock('./components/settings/SettingsPage', () => ({ SettingsPage: () => <main>Settings page</main> }));
vi.mock('./components/navigation/AppTabs', () => ({ AppTabs: () => <nav>Section tabs</nav> }));
vi.mock('./components/profile/ProfileModal', () => ({ ProfileModal: () => null }));
vi.mock('./components/profile/EditProfileModal', () => ({ EditProfileModal: () => null }));
vi.mock('./components/common/ShortcutsHelp', () => ({ ShortcutsHelp: () => null }));
vi.mock('./components/modals/AddEventModal', () => ({ AddEventModal: () => null }));
vi.mock('./components/modals/AddTeammateModal', () => ({ AddTeammateModal: () => null }));
vi.mock('./components/modals/InviteReadyModal', () => ({ InviteReadyModal: () => null }));
vi.mock('./components/organization/PolicySigning', () => ({ PendingDocumentPrompt: () => null }));
vi.mock('./hooks/useOverlayA11y', () => ({ useOverlayA11y: () => undefined }));
vi.mock('./components/forms/PublicFormPage', () => ({
  PublicFormPage: ({ token }: { token: string }) => <main>Public form: {token}</main>,
}));
vi.mock('./components/customers/PublicContractSigning', () => ({
  PublicContractSigning: ({ token }: { token: string }) => <main>Public signature: {token}</main>,
}));
vi.mock('./components/wildfire/PublicQuoteAcceptance', () => ({
  PublicQuoteAcceptance: ({ token }: { token: string }) => <main>Public quote: {token}</main>,
}));

import { App } from './App';

afterEach(() => {
  window.history.replaceState({}, '', '/');
  session.isAuthenticated = false;
  session.isAuthLoading = true;
});

describe('public workspace routes', () => {
  async function renderAt(path: string) {
    window.history.replaceState({}, '', path);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => { root.render(<App />); });
    return {
      container,
      cleanup: async () => {
        await act(async () => { root.unmount(); });
        container.remove();
      },
    };
  }
  it.each(['/tasks', '/programs/tasks'])('hard-loading %s renders Tasks even when context initially says Home', async (path) => {
    session.isAuthenticated = true;
    session.isAuthLoading = false;
    const view = await renderAt(path);
    expect(view.container.textContent).toContain('Tasks list');
    expect(view.container.textContent).not.toContain('Home dashboard');
    expect(view.container.querySelector('[data-shell-layout]')).not.toBeNull();
    expect(view.container.textContent).not.toContain('Section tabs');
    expect(view.container.textContent).toContain('Core navigation');
    expect(view.container.textContent).toContain('Workspace tools');
    expect(window.location.pathname).toBe('/programs/tasks');
    await view.cleanup();
  });

  it.each(['/chat', '/messages', '/channels'])('opens in-app chat at %s', async (path) => {
    session.isAuthenticated = true;
    session.isAuthLoading = false;
    const view = await renderAt(path);
    expect(view.container.textContent).toContain('Channels and messages');
    expect(view.container.textContent).toContain('Core navigation');
    expect(view.container.textContent).toContain('Workspace tools');
    expect(window.location.pathname).toBe('/chat');
    await view.cleanup();
  });

  it('gives older sections the shared header and keeps their section tabs', async () => {
    session.isAuthenticated = true;
    session.isAuthLoading = false;
    const view = await renderAt('/settings');
    expect(view.container.textContent).toContain('Settings page');
    expect(view.container.querySelector('[data-shell-layout]')).not.toBeNull();
    expect(view.container.textContent).toContain('Core navigation');
    expect(view.container.textContent).toContain('Workspace tools');
    expect(view.container.textContent).toContain('Section tabs');
    await view.cleanup();
  });

  it('redirects the legacy assistant route to Agent', async () => {
    session.isAuthenticated = true;
    session.isAuthLoading = false;
    const view = await renderAt('/assistant');
    expect(view.container.textContent).toContain('Flown Agent workspace');
    expect(window.location.pathname).toBe('/agent');
    await view.cleanup();
  });

  it('opens public forms before session loading and authentication', async () => {
    const view = await renderAt('/company/forms/respond/random-public-token');
    expect(view.container.textContent).toBe('Public form: random-public-token');
    await view.cleanup();
  });

  it('opens customer signing links without requiring a staff login', async () => {
    const view = await renderAt('/contract-signature?token=random-signing-token');
    expect(view.container.textContent).toBe('Public signature: random-signing-token');
    await view.cleanup();
  });
  it('opens public quote acceptance before loading or authenticating staff', async () => {
    const view = await renderAt('/wildfire-quote?token=public-quote-token');
    expect(view.container.textContent).toBe('Public quote: public-quote-token');
    await view.cleanup();
  });
  it.each([true, false])('opens the fragment links actually published by the quote service while auth loading is %s', async (loading) => {
    session.isAuthLoading = loading;
    const view = await renderAt('/#/wildfire/quote/public-quote-token');
    expect(view.container.textContent).toBe('Public quote: public-quote-token');
    expect(window.location.search).toBe('');
    await view.cleanup();
  });
  it('responds to a signing fragment changing in the same window', async () => {
    const view = await renderAt('/#/wildfire/quote/first-token');
    await act(async () => {
      window.history.replaceState({}, '', '/#/wildfire/quote/second-token');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(view.container.textContent).toBe('Public quote: second-token');
    await view.cleanup();
  });

  it('redirects legacy form IDs to private migrated forms, not public responders', async () => {
    const view = await renderAt('/forms/legacy-id');
    expect(window.location.pathname).toBe('/company/forms');
    expect(window.location.search).toBe('?form=legacy-id');
    expect(view.container.textContent).not.toContain('Public form');
    await view.cleanup();
  });

  it('shows a normal 404 for the retired Automation route with no bug-report action', async () => {
    window.history.replaceState({}, '', '/company/automation');
    const { NotFoundPage } = await import('./components/NotFoundPage');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => { root.render(<NotFoundPage onGoHome={() => undefined} />); });
    expect(container.textContent).toContain('Page not found');
    expect(container.textContent).toContain('Go to Home');
    expect(container.textContent).not.toMatch(/bug|report|shared email rules/i);
    expect(container.querySelectorAll('button')).toHaveLength(2);
    await act(async () => { root.unmount(); });
    container.remove();
  });
});
