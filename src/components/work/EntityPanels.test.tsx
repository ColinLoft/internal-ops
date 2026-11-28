// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type LinkRecord = { id: string; link_type: string; target_id: string | null; label: string; url: string | null };
const mock = vi.hoisted(() => ({
  links: [] as LinkRecord[],
  inserts: [] as Record<string, unknown>[],
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      let action = 'select';
      let payload: Record<string, unknown> | null = null;
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        limit: () => builder,
        insert: (values: Record<string, unknown>) => {
          action = 'insert';
          payload = values;
          mock.inserts.push(values);
          mock.links = [...mock.links, { id: 'link-new', ...values } as LinkRecord];
          return builder;
        },
        delete: () => { action = 'delete'; return builder; },
        then: (resolve: (value: { data: LinkRecord[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) => {
          const data = action === 'select' && table === 'entity_links' ? mock.links : [];
          void payload;
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  },
}));

import { LinksPanel } from './EntityPanels';

describe('record Drive links', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.links = [];
    mock.inserts = [];
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const render = async (canEdit = true) => {
    await act(async () => root.render(<LinksPanel entityType="company" entityId="company-1" canEdit={canEdit} />));
    await act(async () => { await Promise.resolve(); });
  };
  const setValue = async (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector);
    expect(input).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const click = async (text: string) => {
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim().startsWith(text));
    expect(button).toBeDefined();
    await act(async () => {
      button!.click();
      await Promise.resolve();
    });
  };

  it('saves HTTPS Drive URLs against the selected company record', async () => {
    await render();
    await setValue('input[aria-label="Google Drive or document URL"]', 'https://drive.google.com/file/d/record-1/view');
    await setValue('input[aria-label="Link label"]', 'Project source folder');
    await click('Link');

    expect(mock.inserts).toContainEqual(expect.objectContaining({
      entity_type: 'company',
      entity_id: 'company-1',
      link_type: 'url',
      label: 'Project source folder',
      url: 'https://drive.google.com/file/d/record-1/view',
    }));
    expect(container.textContent).toContain('Project source folder');
  });

  it('rejects non-HTTPS links before saving', async () => {
    await render();
    await setValue('input[aria-label="Google Drive or document URL"]', 'javascript:alert(1)');
    await click('Link');

    expect(mock.inserts).toHaveLength(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('valid HTTPS link');
  });

  it('keeps links visible without exposing edit controls to read-only users', async () => {
    mock.links = [{ id: 'link-1', link_type: 'url', target_id: null, label: 'Source folder', url: 'https://drive.google.com/drive/folders/source' }];
    await render(false);

    expect(container.textContent).toContain('Source folder');
    expect(container.querySelector('input[aria-label="Google Drive or document URL"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Remove link"]')).toBeNull();
  });

  it('does not open unsafe URLs already stored in the database', async () => {
    mock.links = [{ id: 'link-1', link_type: 'url', target_id: null, label: 'Unsafe link', url: 'javascript:alert(1)' }];
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await render(false);
    await click('Unsafe link');

    expect(open).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('invalid and cannot be opened');
  });
});
