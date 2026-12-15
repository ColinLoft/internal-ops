import { useEffect, useState } from 'react';

export type VoicePreferences = {
  mode: 'toggle' | 'hold';
  shortcut: string;
  doubleTap: boolean;
  microphone: string;
};

const key = 'flown-voice-input';
const defaults: VoicePreferences = { mode: 'toggle', shortcut: 'Alt+Shift+KeyV', doubleTap: false, microphone: '' };
const change = 'flown:voice-preferences';
const valid = /^(?:(?:Ctrl|Alt|Meta)\+)(?:(?:Alt|Meta|Shift)\+)*(?:Key[A-Z]|Digit[0-9])$/;

export function voiceShortcut(event: KeyboardEvent) {
  if (event.isComposing || event.getModifierState('AltGraph')) return '';
  const shortcut = [
    event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.metaKey && 'Meta', event.shiftKey && 'Shift', event.code,
  ].filter(Boolean).join('+');
  // Avoid overriding browser or system shortcuts such as Ctrl+V or Cmd+K.
  return valid.test(shortcut) && shortcut.split('+').length >= 3 ? shortcut : '';
}

export const voiceShortcutLabel = (shortcut: string) => shortcut.replace(/\+(?:Key|Digit)/, '+').replace(/\+/g, ' + ');

function readVoicePreferences(): VoicePreferences {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!data) return defaults;
    return {
      mode: data.mode === 'hold' ? 'hold' : 'toggle',
      shortcut: typeof data.shortcut === 'string' && valid.test(data.shortcut) && data.shortcut.split('+').length >= 3 ? data.shortcut : defaults.shortcut,
      doubleTap: data.doubleTap === true,
      microphone: typeof data.microphone === 'string' ? data.microphone : '',
    };
  } catch (error) {
    console.warn('Could not load voice preferences:', error);
    return defaults;
  }
}

export function saveVoicePreferences(value: VoicePreferences) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(change));
}

export function useVoicePreferences() {
  const [preferences, setPreferences] = useState(readVoicePreferences);
  useEffect(() => {
    const update = () => setPreferences(readVoicePreferences());
    window.addEventListener(change, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(change, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return preferences;
}
