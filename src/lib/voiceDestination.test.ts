// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { captureVoiceTarget } from './voiceDestination';

describe('voice destination', () => {
  it('inserts at the saved selection and dispatches input for controlled fields', () => {
    const field = document.createElement('textarea');
    field.value = 'Order the old changed';
    document.body.append(field);
    field.setSelectionRange(10, 13);
    const insert = captureVoiceTarget(field)!;
    const input = vi.fn();
    field.addEventListener('input', input);
    field.focus();
    expect(insert('station parts')).toBe(true);
    expect(field.value).toBe('Order the station parts changed');
    expect(field.selectionStart).toBe('Order the station parts'.length);
    expect(input).toHaveBeenCalledOnce();
    field.remove();
  });

  it('preserves the current value rather than overwriting edits during recording', () => {
    const field = document.createElement('input');
    field.value = 'Before after';
    document.body.append(field);
    field.setSelectionRange(7, 7);
    const insert = captureVoiceTarget(field)!;
    field.value = 'Changed by the user';
    expect(insert('dictated text')).toBe(false);
    expect(field.value).toBe('Changed by the user');
    field.remove();
  });

  it('rejects disabled and read-only input destinations', () => {
    const field = document.createElement('input');
    field.disabled = true;
    expect(captureVoiceTarget(field)).toBeUndefined();
    field.disabled = false;
    field.readOnly = true;
    expect(captureVoiceTarget(field)).toBeUndefined();
  });
});
