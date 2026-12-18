// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { LegalNavGroups } from './LegalNav';
import { legalRoute, navItemFor } from './legalModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

function renderNav(path: string, search = '', needsSetup: string[] = [], counts: Record<string, number> = {}) {
  const element = document.createElement('div');
  document.body.append(element);
  const created = createRoot(element);
  host = element;
  root = created;
  act(() => created.render(<LegalNavGroups route={legalRoute(path)} search={search} needsSetup={needsSetup} counts={counts} />));
  return element;
}
const current = (nav: HTMLElement) => [...nav.querySelectorAll('a[aria-current="page"]')].map((link) => link.getAttribute('href'));

describe('Legal nav', () => {
  it('groups every destination under the five headings', () => {
    const nav = renderNav('/legal');
    expect([...nav.querySelectorAll('details > summary')].map((summary) => summary.textContent)).toEqual(['Legal', 'Organization', 'Agreements', 'Compliance & risk', 'Records']);
    expect([...nav.querySelectorAll('a')].map((link) => link.textContent)).toEqual([
      'Overview', 'Needs Attention', 'Deadlines', 'Organization Records', 'Governance', 'People & Representatives', 'Contracts', 'Signatures', 'Intellectual Property', 'NDAs',
      'Compliance Requirements', 'Insurance', 'Risk Register', 'Incidents', 'Legal Documents', 'Filings', 'Policies', 'Document Archive']);
    expect(nav.querySelectorAll('a svg')).toHaveLength(18);
  });

  it('marks exactly one entry current, using the sub-tab or query when entries share a page', () => {
    expect(current(renderNav('/legal/insurance/risks'))).toEqual(['/legal/insurance/risks']);
    act(() => root?.unmount()); host?.remove();
    expect(current(renderNav('/legal/insurance/claims'))).toEqual(['/legal/insurance']);
    act(() => root?.unmount()); host?.remove();
    expect(current(renderNav('/legal/contracts', '?type=nda'))).toEqual(['/legal/contracts?type=nda']);
    act(() => root?.unmount()); host?.remove();
    expect(current(renderNav('/legal/documents', '?view=archive&preview=x'))).toEqual(['/legal/documents?view=archive']);
  });

  it('maps governance tabs to Organization Records, Governance or Filings', () => {
    const key = (path: string) => navItemFor(legalRoute(path))?.key;
    expect([key('/legal/governance'), key('/legal/governance/articles'), key('/legal/governance/board'), key('/legal/governance/meetings'), key('/legal/governance/registrations')])
      .toEqual(['org-records', 'org-records', 'governance', 'governance', 'filings']);
    expect(key('/legal/assistant')).toBeUndefined();
  });

  it('shows setup flags and open counts', () => {
    const nav = renderNav('/legal', '', ['org-records'], { attention: 4, signatures: 0 });
    expect(nav.querySelector('a[href="/legal/governance"] .lg-nav-flag')?.textContent).toBe('Needs setup');
    expect(nav.querySelector('a[href="/legal/attention"] .lg-nav-count')?.textContent).toBe('4');
    expect(nav.querySelector('a[href="/legal/signatures"] .lg-nav-count')).toBeNull();
  });
});
