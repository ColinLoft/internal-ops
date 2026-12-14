import { describe, expect, it } from 'vitest';
import { allowedPages, matchPages } from './pageIndex';

describe('navigation page search', () => {
  const pages = allowedPages(
    { programs: 1, customers: 1, finance: 1, engineering: 1, wildfire: 1, legal: 1 },
    () => true,
  );

  it('includes the four rail pages and all permitted workspace modules', () => {
    expect(pages.map((page) => page.path)).toEqual(expect.arrayContaining([
      '/home', '/assistant', '/chat', '/calendar', '/programs/tasks', '/company/grants',
    ]));
  });

  it('does not duplicate pinned pages in their area lists', () => {
    expect(pages.filter((page) => page.path === '/calendar')).toHaveLength(1);
    expect(pages.filter((page) => page.path === '/company/grants')).toHaveLength(1);
  });

  it('ranks label prefixes before other matches', () => {
    const results = matchPages([
      { path: '/company/grants', label: 'Grant Resources', area: 'Money' },
      { path: '/company/find-grants', label: 'Find Grants', area: 'Money' },
      { path: '/home', label: 'Home', area: 'Home' },
    ], 'grant');
    expect(results.map((page) => page.label)).toEqual(['Grant Resources', 'Find Grants']);
  });
});
