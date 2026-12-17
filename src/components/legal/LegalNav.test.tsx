// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { LegalNavGroups } from './LegalNav';
import type { Section } from './legalModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

function renderNav(section: Section | null, needsSetup: Section[] = []) {
  const element = document.createElement('div');
  document.body.append(element);
  const created = createRoot(element);
  host = element;
  root = created;
  act(() => created.render(<LegalNavGroups section={section} needsSetup={needsSetup} />));
  return element;
}

const HREFS = ['/legal', '/legal/attention', '/legal/deadlines', '/legal/governance', '/legal/contracts', '/legal/compliance', '/legal/insurance',
  '/legal/matters', '/legal/ip', '/legal/people', '/legal/documents', '/legal/assistant', '/legal/audit'];

describe('Legal nav', () => {
  it('keeps every destination linked inside collapsible groups', () => {
    const nav = renderNav('dashboard');
    expect([...nav.querySelectorAll('a')].map((link) => link.getAttribute('href')).sort()).toEqual([...HREFS].sort());
    expect([...nav.querySelectorAll('details > summary')].map((summary) => summary.textContent))
      .toEqual(['Overview', 'Organization & people', 'Agreements & IP', 'Compliance & risk', 'Records & tools']);
  });

  it('opens the current page’s group and marks the page current', () => {
    const nav = renderNav('insurance');
    const open = [...nav.querySelectorAll('details')].filter((group) => group.open);
    expect(open.map((group) => group.querySelector('summary')?.textContent)).toEqual(['Compliance & risk']);
    const current = nav.querySelectorAll('a[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute('href')).toBe('/legal/insurance');
    expect(open[0].contains(current[0])).toBe(true);
  });

  it('labels sections that need setup', () => {
    const nav = renderNav('dashboard', ['governance']);
    expect(nav.querySelector('a[href="/legal/governance"] .lg-nav-flag')?.textContent).toBe('Needs setup');
    expect(nav.querySelectorAll('.lg-nav-flag')).toHaveLength(1);
  });
});
