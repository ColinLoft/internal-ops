// @vitest-environment jsdom
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { getSectionTabs } from './sectionTabs';
import { isRetiredWorkspacePath, RetiredWorkspacePage } from '../RetiredWorkspacePage';
import { isKnownWorkspacePath, legacyWorkspaceRedirect } from '../../lib/workspaceRoutes';

describe('workspace simplification', () => {
  it('keeps active company and customer destinations in section navigation', () => {
    const paths = getSectionTabs('company', '/company/grants')!.map((tab) => tab.path);
    expect(paths).toContain('/company/grants');
    expect(paths).not.toContain('/company/forms');
    expect(paths).not.toContain('/company/marketing');
    expect(paths).not.toContain('/company/website');
    expect(paths).not.toContain('/company/automation');
    expect(paths).not.toContain('/drive');
    expect(paths).not.toContain('/email');
    const customerPaths = getSectionTabs('customers', '/customers/organizations')!.map((tab) => tab.path);
    expect(customerPaths).toContain('/customers/organizations');
    expect(customerPaths).not.toContain('/customers/contacts');
    expect(customerPaths).not.toContain('/customers/contracts');
    expect(customerPaths).not.toContain('/customers/support');
  });
  it('rejects retired Automation deep links while preserving active routes', () => {
    for (const path of ['/company/automation', '/company/automation/', '/company/automation/rules']) {
      expect(isKnownWorkspacePath(path)).toBe(false);
    }
    for (const path of ['/company/forms', '/company/ideas', '/company/grants', '/customers/support']) {
      expect(isKnownWorkspacePath(path)).toBe(true);
    }
    expect(legacyWorkspaceRedirect('/company/grants')).toBeNull();
    expect(legacyWorkspaceRedirect('/company/forms')).toBe('/home');
  });
  it('retires office and personal-mail routes and redirects removed modules home', () => {
    for (const path of ['/drive', '/drive/old', '/docs/old', '/sheets/old', '/slides/old', '/email', '/email/old', '/inbox']) expect(isRetiredWorkspacePath(path)).toBe(true);
    for (const path of ['/calendar', '/company/automation', '/customers/contracts']) expect(isRetiredWorkspacePath(path)).toBe(false);
    for (const path of ['/company/forms', '/forms/shared', '/customers/contracts']) expect(legacyWorkspaceRedirect(path)).toBe('/home');
    expect(legacyWorkspaceRedirect('/company/forms/respond/public-token')).toBeNull();
  });
  it('explains retired document links and provides a working route home', async () => {
    window.history.replaceState({}, '', '/docs/old');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => { root.render(<RetiredWorkspacePage />); });
    expect(container.textContent).toContain('Existing stored records have not been deleted');
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === 'Go to Home')!;
    await act(async () => { button.click(); });
    expect(window.location.pathname).toBe('/home');
    await act(async () => { root.unmount(); });
    container.remove();
    window.history.replaceState({}, '', '/');
  });
});
