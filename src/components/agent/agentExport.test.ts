import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { buildCsv, buildDocx, buildXlsx, fileName, parseDocLines } from './agentExport';
import type { DocBlock, SheetBlock } from './agentTypes';

describe('Agent file exports', () => {
  it('creates a Word package with escaped, formatted content', () => {
    const block: DocBlock = {
      type: 'document',
      format: 'doc',
      title: 'Field plan & review',
      markdown: '## Site visit\n\nCheck **wind** and _visibility_.\n\n- Bring the sensor\n- Confirm <access>',
    };
    const files = unzipSync(buildDocx(block));
    const document = new TextDecoder().decode(files['word/document.xml']);
    expect(document).toContain('Field plan &amp; review');
    expect(document).toContain('Heading2');
    expect(document).toContain('<w:b/>');
    expect(document).toContain('&lt;access&gt;');
  });

  it('creates an Excel package with headers, typed numbers, and formula-safe strings', () => {
    const block: SheetBlock = {
      type: 'document',
      format: 'sheet',
      title: 'Grant budget',
      columns: ['Line', 'Amount'],
      rows: [['Supplies', 1250], ['=1+1', 0]],
    };
    const files = unzipSync(buildXlsx(block));
    const sheet = new TextDecoder().decode(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('topLeftCell="A2"');
    expect(sheet).toContain('<v>1250</v>');
    expect(sheet).toContain('<v>0</v>');
    expect(sheet).toContain('<t xml:space="preserve">=1+1</t>');
  });

  it('quotes CSV fields and parses tables and numbered sections', () => {
    const block: SheetBlock = {
      type: 'document',
      format: 'sheet',
      title: 'Report',
      columns: ['Name', 'Note'],
      rows: [['Station 1', 'wind, rain'], ['Station 2', 'said "ready"']],
    };
    expect(buildCsv(block)).toBe('Name,Note\r\nStation 1,"wind, rain"\r\nStation 2,"said ""ready"""');
    expect(parseDocLines('## Steps\n\n1. Inspect\n2. Install\n\n| A | B |\n| --- | --- |\n| x | y |')).toEqual([
      { kind: 'h2', text: 'Steps' },
      { kind: 'number', text: 'Inspect', n: 1 },
      { kind: 'number', text: 'Install', n: 2 },
      { kind: 'table', rows: [['A', 'B'], ['x', 'y']] },
    ]);
  });

  it('normalizes unsafe filenames and keeps HTML metacharacters out of the filename', () => {
    expect(fileName(' ../budget: & receipts ', 'xlsx')).toBe('..budget & receipts.xlsx');
  });
});
