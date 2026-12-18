// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLocalShell } from './AppLocalNav';
import { isMissingSchema } from '../../lib/appReadiness';

vi.mock('../../lib/useModuleVisibility', () => ({ useModuleVisibility: () => ({ isVisible: () => true }) }));
vi.mock('../../lib/useAppAccess', () => ({ useAllAppAccess: () => ({ finance: 1, engineering: 1, wildfire: 1 }) }));

describe('App-local section nav', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  const desktopLinks = () => [...container.querySelectorAll('.app-local-desktop a')];

  it('keeps Grants selected on a grant detail page and separates live records from the demo', async () => {
    await act(async () => root.render(<AppLocalShell app="finance" routePath="/company/grants/g-1"><p>Grant</p></AppLocalShell>));
    expect(desktopLinks().filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.getAttribute('href'))).toEqual(['/company/grants']);
    const groups = [...container.querySelectorAll('.app-local-desktop details > summary')].map((group) => group.textContent);
    expect(groups).toEqual(['Banking', 'Management', 'Funding', 'More']);
    expect(desktopLinks().find((link) => link.getAttribute('href') === '/company/grants')?.closest('details')?.open).toBe(true);
    const inGroup = (label: string) => desktopLinks().filter((link) => link.closest('details')?.querySelector('summary')?.textContent === label).map((link) => link.textContent);
    expect(inGroup('Banking')).toEqual(['Overview', 'Accounts', 'Transactions', 'Cards', 'Check deposits']);
    expect(inGroup('Management')).toEqual(['Invoices', 'Expenses & budget', 'Reimbursements']);
    expect(inGroup('Funding')).toEqual(['Grants', 'Donations', 'Payments']);
    expect(inGroup('More')).toEqual(['Find grants', 'Grant resources', 'Documents']);
    const more = [...container.querySelectorAll<HTMLDetailsElement>('.app-local-desktop details')].find((group) => group.querySelector('summary')?.textContent === 'More');
    expect(more?.open).toBe(false);
    expect(container.querySelector('.app-local-desktop a[href="/finance/demo"]')).toBeNull();
    expect(container.querySelector('.app-local-desktop a[href="/finance/demo/transactions"]')).toBeNull();
    expect(container.querySelector('.app-local-desktop a[href="/engineering/flown/donations"]')).toBeNull();
    expect(container.textContent).not.toMatch(/fiscal sponsor/i);
    expect(container.querySelector('.app-local-mobile summary')?.textContent).toContain('Grants');
    expect(container.textContent).toContain('Grant');
  });

  it('opens the collapsed More group when one of its pages is current', async () => {
    await act(async () => root.render(<AppLocalShell app="finance" routePath="/company/find-grants"><p>Find</p></AppLocalShell>));
    const current = desktopLinks().find((link) => link.getAttribute('aria-current') === 'page');
    expect(current?.getAttribute('href')).toBe('/company/find-grants');
    expect(current?.closest('details')?.open).toBe(true);
  });

  it('keeps sample banking and reporting destinations reachable inside Preview', async () => {
    await act(async () => root.render(<AppLocalShell app="finance" routePath="/finance/demo/tax"><p>Tax demo</p></AppLocalShell>));
    const links = desktopLinks();
    expect(links.find((link) => link.getAttribute('href') === '/finance/demo/tax')?.getAttribute('aria-current')).toBe('page');
    expect(links.find((link) => link.getAttribute('href') === '/finance/demo/tax')?.closest('details')?.textContent).toContain('Preview reporting');
    expect(links.find((link) => link.getAttribute('href') === '/finance/demo/transactions')?.closest('details')?.textContent).toContain('Preview banking');
    expect(links.filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(1);
  });

  it('lists field operations under Make with Stations selected', async () => {
    await act(async () => root.render(<AppLocalShell app="make" routePath="/wildfire/deployments"><p>Stations</p></AppLocalShell>));
    const current = desktopLinks().find((link) => link.getAttribute('aria-current') === 'page');
    expect(current?.getAttribute('href')).toBe('/wildfire/deployments');
    expect(current?.closest('[role="group"]')?.getAttribute('aria-label')).toBe('Field operations');
    expect(desktopLinks().map((link) => link.getAttribute('href'))).toEqual(expect.arrayContaining(['/make', '/make/projects', '/engineering/flown/station-designs']));
  });
});

describe('App readiness', () => {
  it('treats only missing tables, columns and functions as a preview', () => {
    expect(isMissingSchema({ code: '42P01', message: 'relation "crm_opportunities" does not exist' })).toBe(true);
    expect(isMissingSchema({ code: 'PGRST202', message: 'Could not find the function public.make_access(p_area) in the schema cache' })).toBe(true);
    expect(isMissingSchema({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingSchema(null)).toBe(false);
  });
});
