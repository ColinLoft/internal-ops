import { describe, expect, it } from 'vitest';
import { statusTone } from './StatusPill';

describe('status tone', () => {
  it('maps common workflow states to semantic tones', () => {
    expect(statusTone('in_progress')).toBe('warning');
    expect(statusTone('Awarded')).toBe('success');
    expect(statusTone('discontinued')).toBe('danger');
    expect(statusTone('researching')).toBe('info');
  });

  it('keeps unknown states neutral', () => {
    expect(statusTone('awaiting board review')).toBe('warning');
    expect(statusTone('custom state')).toBe('neutral');
  });
});
