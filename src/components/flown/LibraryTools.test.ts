import { describe, expect, it } from 'vitest';
import { toCsv } from './LibraryTools';
import { recordErrorMessage } from './FlownWorkspace';

describe('Flown export and rule messages', () => {
  it('writes CSV with quoting and leaves unknown values blank, never zero', () => {
    expect(toCsv([{ title: 'Ridge, north', amount: null, fields: { a: '"x"' } }, { title: 'B', extra: 1 }]))
      .toBe('title,amount,fields,extra\n"Ridge, north",,"{""a"":""\\""x\\""""}",\nB,,,1');
  });

  it('shows database record-rule messages as written', () => {
    expect(recordErrorMessage({ code: 'P0001', message: 'A flight cannot be cleared while a gate is open.' }, 'fallback'))
      .toBe('A flight cannot be cleared while a gate is open.');
  });
});
