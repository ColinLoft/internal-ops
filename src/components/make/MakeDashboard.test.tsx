// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fail: new Set<string>() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const result = mock.fail.has(table) ? { data: null, error: { message: 'denied' }, count: null } : { data: [], error: null, count: 0 };
      const query: Record<string, unknown> = { then: (resolve: (value: unknown) => void) => resolve(result) };
      for (const method of ['select', 'eq', 'neq', 'in', 'is', 'not', 'lt', 'lte', 'gte', 'order', 'limit', 'range', 'or', 'contains', 'filter']) query[method] = () => query;
      return query;
    },
    rpc: async () => ({ data: true, error: null }),
  },
}));
import { MakeDashboard } from './MakeDashboard';

describe('make dashboard', () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    mock.fail.clear();
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('shows designed empty states instead of fabricated records', async () => {
    await act(async () => root.render(<MakeDashboard me="u1" people={[]} canCreateProject />));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain('Your engineering workspace starts here.');
    expect(container.textContent).toContain('No assigned tasks.');
  });

  it('shows an unreadable count as unknown, never as zero', async () => {
    mock.fail.add('make_ncrs');
    await act(async () => root.render(<MakeDashboard me="u1" people={[]} canCreateProject />));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const quality = [...container.querySelectorAll('.mk-summary > div')].find(node => node.textContent?.includes('Open quality issues'));
    expect(quality?.textContent).not.toMatch(/issues0/);
    expect(quality?.textContent).toMatch(/—|Unknown|unavailable/i);
  });
});
