// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) }, storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) } } }));

import { BrandDashboard } from './BrandDashboard';
import type { List } from './brandData';
import type { Configuration } from './brandModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; invoke.mockReset(); });

const list = <T,>(rows: T[] = [], values: Partial<List<T>> = {}): List<T> => ({ rows, error: '', loading: false, truncated: false, ...values });
const configuration: Configuration = { providers: { x: true, youtube: false, linkedin: true, instagram: true }, scheduling: true, publicYouTube: false };

function render(admin: boolean, overrides: Record<string, unknown> = {}) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<BrandDashboard accounts={list()} campaigns={list()} posts={list()} deliveries={list()} media={list()} metrics={list()}
    configuration={configuration} configError="" admin={admin} {...overrides} />));
  return host;
}

describe('Brand dashboard', () => {
  it('shows connection cards and quiet empty states, with no invented figures, when nothing is connected', () => {
    const el = render(false);
    const cards = [...el.querySelectorAll('.brd-account')];
    expect(cards.map((card) => card.querySelector('strong')?.textContent)).toEqual(['X', 'YouTube', 'LinkedIn', 'Instagram']);
    expect(cards.every((card) => card.getAttribute('data-state') === 'off')).toBe(true);
    expect(cards[0].textContent).toContain('A workspace admin connects accounts.');
    expect(el.textContent).toContain('Analytics start when an account is connected');
    expect(el.querySelector('.brd-metric')).toBeNull();
    expect(el.textContent).toContain('No upcoming posts');
    expect(el.textContent).toContain('No active campaigns');
    expect(el.textContent).not.toMatch(/followers|\b0 published/);
  });

  it('shows loading skeletons instead of empty states while data loads', () => {
    const el = render(true, { accounts: list([], { loading: true }), deliveries: list([], { loading: true }) });
    expect(el.querySelectorAll('.brd-account[data-state="loading"]')).toHaveLength(4);
    expect(el.textContent).not.toContain('No upcoming posts');
  });

  it('starts the existing provider authorization for admins and points unconfigured platforms to setup', async () => {
    invoke.mockResolvedValue({ data: { url: 'https://evil.example/authorize' }, error: null });
    const el = render(true);
    const youtube = [...el.querySelectorAll('.brd-account')][1];
    expect(youtube.querySelector('a')?.getAttribute('href')).toBe('/brand/integrations');
    const connect = [...el.querySelectorAll('.brd-account')][0].querySelector('button')!;
    expect(connect.textContent).toBe('Connect');
    await act(async () => { connect.click(); });
    expect(invoke).toHaveBeenCalledWith('brand', { body: { action: 'connect', provider: 'x' } });
    expect(el.textContent).toContain('Brand returned an unexpected authorization address.');
  });
});
