// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  writes: [] as Record<string, unknown>[],
  level: 2,
  failLoad: false,
  failSave: false,
  refresh: null as null | (() => Promise<void>),
}));
vi.mock('../../context/WorkspaceContext', () => ({ useWorkspace: () => ({ currentUser: { id: 'staff-1', name: 'Morgan' } }) }));
vi.mock('../../lib/useAppAccess', () => ({
  useAppAccess: () => ({ loaded: true, canView: mock.level >= 1, canEdit: mock.level >= 2, error: '', retry: vi.fn() }),
}));
vi.mock('../../hooks/useLiveRefresh', () => ({
  useLiveRefresh: (load: () => Promise<void>) => { mock.refresh = load; React.useEffect(() => { void load(); }, [load]); },
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      let payload: Record<string, unknown> | null = null;
      const result = () => {
        if (payload) {
          if (mock.failSave) return { data: null, error: { message: 'Save failed' } };
          mock.writes.push(payload);
          mock.rows.push({ id: `decision-${mock.rows.length + 1}`, ...payload });
        } else if (mock.failLoad) return { data: null, error: { message: 'Load failed' } };
        return { data: [...mock.rows].sort((a, b) => String(b.decision_date).localeCompare(String(a.decision_date))), error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        range: () => q,
        insert: (values: Record<string, unknown>) => { payload = values; return q; },
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject),
      };
      return q;
    },
  },
}));

import { DecisionLog } from './DecisionLog';
import { getSectionTabs } from '../navigation/sectionTabs';

let container: HTMLDivElement;
let root: Root;
const setValue = async (selector: string, value: string) => {
  const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  expect(element).not.toBeNull();
  await act(async () => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const click = async (label: string) => {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
};
const submit = async () => {
  await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
};

describe('decision log', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.rows = [];
    mock.writes = [];
    mock.level = 2;
    mock.failLoad = false;
    mock.failSave = false;
    mock.refresh = null;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('records a decision with its rationale and searches the chronological log', async () => {
    mock.rows = [{ id: 'older', decision_date: '2024-01-01', decision: 'Old choice', rationale: 'Past reason', decided_by: 'Team' }];
    await act(async () => root.render(<DecisionLog />));
    await click('Log a decision');
    await setValue('[name="decision_date"]', '2025-02-01');
    await setValue('[name="decision"]', 'Use field sensors');
    await setValue('[name="rationale"]', 'Improve coverage');
    await setValue('[name="decided_by"]', 'Morgan and team');
    await submit();
    expect(mock.writes[0]).toMatchObject({ decision_date: '2025-02-01', decision: 'Use field sensors', rationale: 'Improve coverage', decided_by: 'Morgan and team', created_by: 'staff-1' });
    expect([...container.querySelectorAll('ol h2')].map((heading) => heading.textContent)).toEqual(['Use field sensors', 'Old choice']);
    await setValue('[aria-label="Search decisions"]', 'coverage');
    expect(container.textContent).toContain('Use field sensors');
    expect(container.textContent).not.toContain('Old choice');
  });

  it('preserves a failed save through refresh and allows retry', async () => {
    mock.failSave = true;
    await act(async () => root.render(<DecisionLog />));
    await click('Log a decision');
    await setValue('[name="decision"]', 'Use sensors');
    await setValue('[name="rationale"]', 'Coverage');
    await submit();
    expect(container.textContent).toContain('Decision could not be saved');
    await act(async () => { await mock.refresh!(); });
    expect(container.textContent).toContain('Decision could not be saved');
    mock.failSave = false;
    await submit();
    expect(container.textContent).toContain('Use sensors');
    expect(mock.writes).toHaveLength(1);
  });

  it('shows load errors and keeps viewers read-only', async () => {
    mock.level = 1;
    mock.failLoad = true;
    await act(async () => root.render(<DecisionLog />));
    expect(container.textContent).toContain('Decisions could not be loaded');
    expect(container.textContent).not.toContain('No decisions logged');
    expect(container.textContent).not.toContain('Log a decision');
    expect(getSectionTabs('company', '')?.find((item) => item.path === '/company/decisions')?.access).toBe('programs');
    mock.failLoad = false;
    await click('Retry loading');
    expect(container.textContent).toContain('No decisions logged');
  });
});
