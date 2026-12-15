// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));

import { insertIntoField, isDictationTarget, tidyTranscript } from './Dictation';

describe('dictation', () => {
  it('only targets fields that take free text', () => {
    const input = (type: string) => Object.assign(document.createElement('input'), { type });
    expect(isDictationTarget(input('text'))).toBe(true);
    expect(isDictationTarget(document.createElement('textarea'))).toBe(true);
    expect(isDictationTarget(input('checkbox'))).toBe(false);
    expect(isDictationTarget(input('date'))).toBe(false);
    expect(isDictationTarget(Object.assign(input('text'), { readOnly: true }))).toBe(false);
  });

  it('types into the saved caret position and tells React-style listeners', () => {
    const field = document.createElement('textarea');
    field.value = 'Call  tomorrow';
    document.body.append(field);
    const onInput = vi.fn();
    field.addEventListener('input', onInput);
    insertIntoField(field, 'Maria', [5, 5]);
    expect(field.value).toBe('Call Maria tomorrow');
    expect(onInput).toHaveBeenCalledTimes(1);
    field.remove();
  });

  it('capitalises only at the start of an empty field', () => {
    expect(tidyTranscript('  follow up   with adobe ', true)).toBe('Follow up with adobe');
    expect(tidyTranscript('with adobe', false)).toBe('with adobe');
  });
});
