// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DictationPanel } from './Dictation';

class SpeechMock {
  static current: SpeechMock;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  onend?: () => void;
  onresult?: (event: { results: unknown[] }) => void;
  constructor() { SpeechMock.current = this; }
  speak(...results: [string, boolean][]) {
    this.onresult?.({ results: results.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })) });
  }
}

describe('voice input', () => {
  let host: HTMLDivElement;
  let root: Root;
  const insert = vi.fn();
  const click = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find((item) => item.textContent === label);
    await act(async () => button!.click());
  };
  const edit = async (text: string) => {
    const textarea = host.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, text);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal('SpeechRecognition', SpeechMock);
    insert.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<DictationPanel onInsert={insert} onCancel={() => root.render(null)} />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('updates interim results, preserves edits and resumes without submitting', async () => {
    await click('Start recording');
    await act(async () => SpeechMock.current.speak(['Grant', false]));
    expect(host.querySelector('textarea')?.value).toBe('Grant');
    await edit('Station');
    await act(async () => SpeechMock.current.speak(['Grants', true], ['parts', false]));
    expect(host.querySelector('textarea')?.value).toBe('Station parts');
    await click('Stop recording');
    expect(SpeechMock.current.stop).toHaveBeenCalledOnce();
    await act(async () => {
      SpeechMock.current.speak(['Grants', true], ['parts inventory', true]);
      SpeechMock.current.onend?.();
    });
    await click('Start recording');
    await act(async () => SpeechMock.current.speak(['list', true]));
    await act(async () => SpeechMock.current.onend?.());
    expect(insert).not.toHaveBeenCalled();
    await click('Insert');
    expect(insert).toHaveBeenCalledWith('Station parts inventory list');
  });

  it('aborts on cancel without inserting', async () => {
    await click('Start recording');
    await click('Cancel');
    expect(SpeechMock.current.abort).toHaveBeenCalledOnce();
    expect(insert).not.toHaveBeenCalled();
  });
});
