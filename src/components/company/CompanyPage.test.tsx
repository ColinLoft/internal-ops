// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { CompanyPage } from './CompanyPage';

vi.mock('../common/AccessGate', () => ({ AccessGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../finance/ResourcesPage', () => ({ ResourcesPage: () => <h1>Grant Resources</h1> }));
vi.mock('../forms/FormsPage', () => ({ FormsPage: () => <h1>Forms</h1> }));
vi.mock('../finance/FinancePage', () => ({ FinancePage: () => <h1>Grants</h1> }));

it('opens Grant Resources directly and never falls back to Forms on an unknown route', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    window.history.replaceState({}, '', '/company/resources');
    await act(async () => root.render(<CompanyPage />));
    expect(host.querySelector('h1')?.textContent).toBe('Grant Resources');
    await act(async () => {
      window.history.pushState({}, '', '/company/not-a-page');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(host.textContent).not.toContain('Forms');
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it('renders Grants on a cold load of /company/grants', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    window.history.replaceState({}, '', '/company/grants');
    await act(async () => root.render(<CompanyPage />));
    expect(host.querySelector('h1')?.textContent).toBe('Grants');
    expect(host.textContent).not.toContain('Page not found');
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
