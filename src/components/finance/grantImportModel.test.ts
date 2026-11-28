import { describe, expect, it } from 'vitest';
import { parseTable, prepareGrantImport, suggestGrantImportMapping } from './grantImportModel';

describe('grant import mapping', () => {
  it('maps company, ask, amounts, dates, status, next action, and owner without confusing amount columns', () => {
    expect(suggestGrantImportMapping([
      'Company Name', 'Ask', 'Amount', 'Amount Awarded', 'Next Date', 'Next Action', 'Status', 'Owner', 'Product Requested',
    ])).toEqual({
      funder_name: 0,
      name: 1,
      amount_requested: 2,
      amount_awarded: 3,
      next_follow_up_at: 4,
      next_action: 5,
      stage: 6,
      owner_id: 7,
      in_kind_requested: 8,
    });
  });

  it('resolves owners, parses dates and values, and skips company-name duplicates', () => {
    const table = [
      ['Company', 'Ask', 'Amount', 'Amount Awarded', 'Status', 'Next Date', 'Next Action', 'Owner', 'Product Requested'],
      ['Northstar Labs', 'Hardware award', '$4,500', '$0', 'In Motion', '2026-11-30', 'Send the budget', 'alex@example.com', '20 laptops'],
      ['Northstar Labs', 'Travel award', '$2,000', '', '', '2026-02-31', '', 'Alex Rivera', ''],
      ['Known Co', 'Renewal', '$900', '', 'Prospect', '', '', '', ''],
      ['Other Co', 'New opportunity', '$500', '', 'Research', '', '', 'Unmatched Person', ''],
    ];
    const map = suggestGrantImportMapping(table[0]);
    const items = prepareGrantImport({
      table,
      map,
      fallback: 'not_started',
      type: 'money',
      existing: [{ name: 'Existing opportunity', funder_name: 'Known Co' }],
      users: [{ id: 'user-1', name: 'Alex Rivera', email: 'alex@example.com' }],
      userId: 'current-user',
    });

    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      dupe: false,
      row: {
        name: 'Hardware award',
        funder_name: 'Northstar Labs',
        stage: 'in_motion',
        grant_type: 'both',
        amount_requested: 4500,
        amount_awarded: 0,
        next_follow_up_at: '2026-11-30',
        next_action: 'Send the budget',
        owner_id: 'user-1',
        in_kind_requested: '20 laptops',
      },
    });
    expect(items[1]).toMatchObject({ dupe: true, row: { stage: 'not_started', next_follow_up_at: null, owner_id: 'user-1' } });
    expect(items[2].dupe).toBe(true);
    expect(items[3].unmatchedOwner).toBe('Unmatched Person');
  });

  it('parses quoted CSV cells and retains all rows in a 312-record import', () => {
    const rows = Array.from({ length: 312 }, (_, index) => `"Company ${index + 1}","Ask, ${index + 1}",$100`);
    const parsed = parseTable(['Company,Ask,Amount', ...rows].join('\n'));

    expect(parsed).toHaveLength(313);
    expect(parsed[1]).toEqual(['Company 1', 'Ask, 1', '$100']);
    expect(parsed[312][0]).toBe('Company 312');
  });
});
