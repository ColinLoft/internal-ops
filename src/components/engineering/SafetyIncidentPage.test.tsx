// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  incidents: [] as Record<string, unknown>[],
  writes: [] as { action: string; payload: Record<string, unknown>; id?: string }[],
}));

vi.mock('../../context/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentUser: { id: 'staff-1' } }),
}));
vi.mock('../../lib/useAppAccess', () => ({
  useAppAccess: () => ({ level: 2, loaded: true, error: '', retry: vi.fn() }),
}));
vi.mock('../../hooks/useLiveRefresh', () => ({
  useLiveRefresh: (load: () => Promise<void>) => {
    React.useEffect(() => { void load(); }, [load]);
  },
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      let action = 'select';
      let payload: Record<string, unknown> | null = null;
      let id: string | undefined;
      const query = {
        select: () => query,
        order: () => query,
        limit: () => query,
        insert: (values: Record<string, unknown>) => {
          action = 'insert';
          payload = values;
          mock.writes.push({ action, payload: values });
          mock.incidents.push({ id: `incident-${mock.incidents.length + 1}`, ...values });
          return query;
        },
        update: (values: Record<string, unknown>) => {
          action = 'update';
          payload = values;
          return query;
        },
        eq: (_field: string, value: string) => { id = value; return query; },
        then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) => {
          if (action === 'update' && payload) {
            mock.writes.push({ action, payload, id });
            const incident = mock.incidents.find((item) => item.id === id);
            if (incident) Object.assign(incident, payload);
          }
          return Promise.resolve({ data: [...mock.incidents], error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  },
}));

import { SafetyIncidentPage } from './SafetyIncidentPage';

let root: Root;
let container: HTMLDivElement;

const click = async (text: string) => {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
};
const setValue = async (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};
const submit = async (form: HTMLFormElement) => {
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('safety incident log', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.incidents = [];
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('records an incident and saves its follow-up status', async () => {
    await act(async () => root.render(<SafetyIncidentPage />));
    await click('Log an incident');
    const form = container.querySelector<HTMLFormElement>('form[aria-label="Log safety incident"]')!;
    const fields = form.elements;
    await setValue(fields.namedItem('incident_type') as HTMLSelectElement, 'near_miss');
    await setValue(fields.namedItem('severity') as HTMLSelectElement, 'high');
    await setValue(fields.namedItem('people_involved') as HTMLInputElement, 'Pilot A');
    await setValue(fields.namedItem('description') as HTMLTextAreaElement, 'A battery slipped from its fixture.');
    await submit(form);
    expect(mock.writes[0]).toMatchObject({
      action: 'insert',
      payload: {
        incident_type: 'near_miss',
        severity: 'high',
        people_involved: 'Pilot A',
        description: 'A battery slipped from its fixture.',
        created_by: 'staff-1',
      },
    });
    expect(mock.incidents[0]).toMatchObject({ status: 'open', description: 'A battery slipped from its fixture.' });
    expect(container.querySelector<HTMLInputElement>('input[name="incident_search"]')?.value).toBe('');
    expect(container.querySelector<HTMLSelectElement>('select[name="incident_status_filter"]')?.value).toBe('all');
    expect(container.textContent).toContain('A battery slipped from its fixture.');

    const followUpForm = container.querySelector<HTMLFormElement>('article form')!;
    await setValue(followUpForm.elements.namedItem('follow_up') as HTMLTextAreaElement, 'Replace the retaining strap.');
    await setValue(followUpForm.elements.namedItem('status') as HTMLSelectElement, 'in_progress');
    await submit(followUpForm);
    expect(mock.writes[1]).toMatchObject({
      action: 'update',
      id: 'incident-1',
      payload: { follow_up: 'Replace the retaining strap.', status: 'in_progress' },
    });
  });
});
