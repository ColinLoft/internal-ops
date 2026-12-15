import React, { useEffect, useState } from 'react';
import { openMicrophone, voiceError } from '../../lib/voiceCapture';
import { saveVoicePreferences, useVoicePreferences, voiceShortcut, voiceShortcutLabel, type VoicePreferences } from '../../lib/voicePreferences';

const field = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500';

export function VoiceInputSettings() {
  const preferences = useVoicePreferences();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState('');
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let active = true;
    const refresh = () => media.enumerateDevices().then(
      (items) => { if (active) setDevices(items.filter(({ kind, deviceId }) => kind === 'audioinput' && deviceId !== '' && deviceId !== 'default')); },
      (reason: unknown) => { if (active) setError(voiceError(reason)); },
    );
    void refresh();
    media.addEventListener('devicechange', refresh);
    return () => { active = false; media.removeEventListener('devicechange', refresh); };
  }, []);

  const update = (patch: Partial<VoicePreferences>) => {
    try { saveVoicePreferences({ ...preferences, ...patch }); setError(''); }
    catch { setError('Could not save voice preferences on this device.'); }
  };
  const listMicrophones = async () => {
    setRequesting(true);
    setError('');
    try {
      const stream = await openMicrophone('');
      try {
        const items = await navigator.mediaDevices.enumerateDevices();
        setDevices(items.filter(({ kind, deviceId }) => kind === 'audioinput' && deviceId !== '' && deviceId !== 'default'));
      } finally { stream.getTracks().forEach((track) => track.stop()); }
    } catch (reason) { setError(voiceError(reason)); }
    finally { setRequesting(false); }
  };

  return <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="voice-preferences-heading">
    <h2 id="voice-preferences-heading" className="text-lg font-bold text-slate-900">Voice input</h2>
    <p className="mt-1 text-sm text-slate-500">English dictation runs on this device. The first transcription downloads the speech model. These settings apply to this browser.</p>
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-medium text-slate-800">
        Shortcut
        <input data-voice-shortcut readOnly className={field} value={voiceShortcutLabel(preferences.shortcut)} aria-describedby="voice-shortcut-help" onKeyDown={(event) => {
          if (['Tab', 'Escape', 'Control', 'Alt', 'Meta', 'Shift'].includes(event.key)) return;
          event.preventDefault();
          const shortcut = voiceShortcut(event.nativeEvent);
          if (shortcut) update({ shortcut });
          else setError('Use at least two modifiers and a letter or number.');
        }} />
      </label>
      <label className="grid gap-1 text-sm font-medium text-slate-800">
        Recording mode
        <select className={field} value={preferences.mode} onChange={(event) => update({ mode: event.target.value === 'hold' ? 'hold' : 'toggle' })}>
          <option value="toggle">Toggle recording</option>
          <option value="hold">Hold to talk</option>
        </select>
      </label>
    </div>
    <p id="voice-shortcut-help" className="mt-2 text-xs text-slate-500">Focus the shortcut field and press your new combination.{preferences.mode === 'hold' ? ' Double-tap it to start or stop hands-free.' : ''}</p>
    {preferences.mode === 'toggle' && <label className="mt-4 flex items-center gap-2 text-sm text-slate-800">
      <input type="checkbox" checked={preferences.doubleTap} onChange={(event) => update({ doubleTap: event.target.checked })} />
      Require a double-tap to start and stop
    </label>}
    <label className="mt-4 grid gap-1 text-sm font-medium text-slate-800">
      Microphone
      <select className={field} value={preferences.microphone} onChange={(event) => update({ microphone: event.target.value })}>
        <option value="">System default</option>
        {preferences.microphone && !devices.some(({ deviceId }) => deviceId === preferences.microphone) && <option value={preferences.microphone}>Saved microphone (unavailable)</option>}
        {devices.map(({ deviceId, label }, index) => <option key={deviceId} value={deviceId}>{label || `Microphone ${index + 1}`}</option>)}
      </select>
    </label>
    <button type="button" className="mt-2 rounded-full px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-slate-50" onClick={() => void listMicrophones()} disabled={requesting}>{requesting ? 'Checking microphone…' : 'Allow access to list microphones'}</button>
    {error && <p role="status" className="mt-2 text-sm text-rose-600">{error}</p>}
  </section>;
}
