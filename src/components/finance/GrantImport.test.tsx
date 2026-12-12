// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { GrantImport, parseTable, reconcileRow, toMoney } from './GrantImport';

const saved = vi.hoisted(() => vi.fn(async (rows: Record<string, unknown>[]) => ({ data: rows, error: null })));
vi.mock('../../lib/supabase', () => ({ supabase: { from: () => ({ insert: saved }) } }));

describe('grant import sample reconciliation', () => {
  it('does not turn unknown or descriptive money fields into zero', () => {
    for (const value of ['', 'Unknown', '—', 'two cameras', '$5k']) expect(toMoney(value)).toBeNull();
    expect(toMoney('$1,200')).toBe(1200);
    expect(toMoney('0')).toBe(0);
    expect(parseTable('Name,Notes\nA,"Camera, mount"\nB,"Two\nlines"')).toEqual([['Name', 'Notes'], ['A', 'Camera, mount'], ['B', 'Two\nlines']]);
  });

  it('reports sheet values that differ from the app and ignores blank sheet cells', () => {
    const app = { funder_name: 'Hack Club', stage: 'applied', amount_awarded: null, next_action: 'Send budget', next_follow_up_at: '2026-12-01' };
    expect(reconcileRow({ funder_name: 'Hack Club', stage: 'awarded', amount_awarded: 5000, next_action: '', next_follow_up_at: '2026-12-01' }, app)).toEqual([
      { label: 'Status', app: 'applied', sheet: 'awarded' },
      { label: 'Amount awarded', app: 'blank', sheet: '5000' },
    ]);
    expect(reconcileRow({ funder_name: 'hack club ', next_follow_up_at: '2026-12-01' }, app)).toEqual([]);
  });

  it('matches and saves three sample rows with cash, goods, next steps and dates intact', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    saved.mockClear();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const done = vi.fn();
    const sample = 'Grant name,Funder,Amount awarded,Product / in-kind,Status,Next action,Follow-up date\nCash award,Fund A,"$1,200",,awarded,Send report,2026-12-05\nGoods award,Fund B,Unknown,"Camera, mount",awarded,Send photos,2026-12-06\nZero award,Fund C,0,,awarded,Confirm terms,2026-12-07';
    try {
      await act(async () => root.render(<GrantImport userId="staff" existing={[]} onClose={() => {}} onDone={done} />));
      const paste = host.querySelector('textarea')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(paste, sample);
        paste.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Continue')!.click());
      expect(host.textContent).toContain('3 grants will be added');
      await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Import 3')!.click());
      const rows = saved.mock.calls[0][0];
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({ name: 'Cash award', funder_name: 'Fund A', amount_awarded: 1200, next_action: 'Send report', next_follow_up_at: '2026-12-05' });
      expect(rows[1]).toMatchObject({ name: 'Goods award', amount_awarded: null, grant_type: 'product', in_kind_awarded: 'Camera, mount', next_action: 'Send photos' });
      expect(rows[2]).toMatchObject({ name: 'Zero award', amount_awarded: 0 });
      expect(done).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
