// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceDictation } from './Dictation';
import { saveVoicePreferences } from '../../lib/voicePreferences';
import { toggleVoiceInputFor } from '../../lib/voiceRequest';

const mock = vi.hoisted(() => ({
  open: vi.fn(),
  stop: vi.fn(),
  release: vi.fn(),
  transcribe: vi.fn(),
  copy: vi.fn(),
}));
vi.mock('../../lib/voiceCapture', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/voiceCapture')>(),
  openMicrophone: mock.open,
  recordVoice: () => ({ audio: Promise.resolve(new Blob(['recording'])), stop: mock.stop }),
  transcribeVoice: mock.transcribe,
}));

function Fixture() {
  const [value, setValue] = useState('Before old after');
  return <><textarea aria-label="Original field" value={value} onChange={(event) => setValue(event.target.value)} />
    <output>{value}</output><input aria-label="Other field" /><VoiceDictation /></>;
}

describe('voice input', () => {
  const settings = { mode: 'toggle' as const, shortcut: 'Alt+Shift+KeyV', doubleTap: false, microphone: 'usb-mic' };
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const key = (type: 'keydown' | 'keyup', code = 'KeyV') => act(async () => {
    document.activeElement?.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Escape' ? 'Escape' : 'v', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  });
  const tap = async () => { await key('keydown'); await key('keyup'); };
  const enter = () => {
    const field = host.querySelector('textarea')!;
    field.focus();
    field.setSelectionRange(7, 10);
    return field;
  };

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.useFakeTimers();
    vi.stubGlobal('MediaRecorder', class {});
    vi.stubGlobal('ClipboardItem', undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mock.copy } });
    vi.clearAllMocks();
    mock.open.mockResolvedValue({ getAudioTracks: () => [], getTracks: () => [{ stop: mock.release }] });
    mock.transcribe.mockResolvedValue('Station parts, please.');
    mock.copy.mockResolvedValue(undefined);
    saveVoicePreferences(settings);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Fixture />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    Reflect.deleteProperty(navigator, 'clipboard');
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses the selected mic, inserts at the original selection, and copies even after focus moves', async () => {
    const field = enter();
    await tap();
    expect(mock.open).toHaveBeenCalledWith('usb-mic');
    const other = host.querySelector('input')!;
    other.focus();
    await tap();
    expect(field.value).toBe('Before Station parts, please. after');
    expect(host.querySelector('output')?.textContent).toBe(field.value);
    expect(other.value).toBe('');
    expect(document.activeElement).toBe(other);
    expect(mock.copy).toHaveBeenCalledWith('Station parts, please.');
    expect(mock.release).toHaveBeenCalled();
  });

  it('requires two taps to start and stop in double-tap mode', async () => {
    await act(async () => saveVoicePreferences({ ...settings, doubleTap: true }));
    enter();
    await tap();
    expect(mock.open).not.toHaveBeenCalled();
    await tap();
    expect(mock.open).toHaveBeenCalledOnce();
    await tap();
    expect(mock.stop).not.toHaveBeenCalled();
    await tap();
    expect(mock.stop).toHaveBeenCalledOnce();
    expect(mock.copy).toHaveBeenCalledWith('Station parts, please.');
  });

  it('accepts a composer request without a toolbar microphone', async () => {
    const field = enter();
    await act(async () => toggleVoiceInputFor(field));
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Listening');
    await act(async () => toggleVoiceInputFor(field));
    expect(field.value).toBe('Before Station parts, please. after');
  });

  it('cancels recording with Escape without sending audio to the transcriber', async () => {
    enter();
    await tap();
    await key('keydown', 'Escape');
    expect(mock.stop).toHaveBeenCalledOnce();
    expect(mock.transcribe).not.toHaveBeenCalled();
    expect(mock.copy).not.toHaveBeenCalled();
  });

  it('explains microphone permission errors without copying', async () => {
    mock.open.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    await tap();
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Microphone access was denied');
    expect(mock.copy).not.toHaveBeenCalled();
  });

  it('stops hold-to-talk on release and leaves an externally edited field untouched', async () => {
    await act(async () => saveVoicePreferences({ ...settings, mode: 'hold' }));
    const field = enter();
    await key('keydown');
    await act(async () => vi.advanceTimersByTimeAsync(170));
    field.value = 'Changed while recording';
    await key('keyup');
    expect(field.value).toBe('Changed while recording');
    expect(mock.copy).toHaveBeenCalledWith('Station parts, please.');
  });
});
