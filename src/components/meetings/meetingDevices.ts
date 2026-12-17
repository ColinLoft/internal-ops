import { createLocalAudioTrack, createLocalVideoTrack, type LocalAudioTrack, type LocalVideoTrack } from 'livekit-client';

export type MeetingBackground = 'none' | 'blur' | 'mountains';

export const supportsSpeakerSelection = () => 'setSinkId' in HTMLMediaElement.prototype;

export const setMeetingBackground = async (track: LocalVideoTrack, background: MeetingBackground) => {
  try {
    if (background === 'none') {
      if (track.getProcessor()) await track.stopProcessor();
      return true;
    }
    const processors = await import('@livekit/track-processors');
    if (!processors.supportsBackgroundProcessors()) return false;
    const options = background === 'blur'
      ? { mode: 'background-blur' as const, blurRadius: 14 }
      : { mode: 'virtual-background' as const, imagePath: '/signin-background.png' };
    const current = track.getProcessor();
    if (current instanceof processors.BackgroundProcessorWrapper) await current.switchTo(options);
    else await track.setProcessor(processors.BackgroundProcessor(options));
    return true;
  } catch {
    return false;
  }
};

export const makeSpeakerTestTone = () => {
  const rate = 16_000;
  const samples = 12_800;
  const wav = new DataView(new ArrayBuffer(44 + samples * 2));
  wav.setUint32(0, 0x52494646); // RIFF/WAVE PCM header.
  wav.setUint32(4, wav.byteLength - 8, true);
  wav.setUint32(8, 0x57415645);
  wav.setUint32(12, 0x666d7420);
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461);
  wav.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) {
    const envelope = Math.min(1, i / 600, (samples - i) / 2400);
    wav.setInt16(44 + i * 2, 4500 * envelope * Math.sin(2 * Math.PI * 523 * i / rate), true);
  }
  return new Blob([wav.buffer], { type: 'audio/wav' });
};

export const openMicrophone = async (deviceId?: string): Promise<LocalAudioTrack | null> => {
  try {
    return await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId ? { deviceId } : {}) });
  } catch {
    return null;
  }
};

export const openCamera = async (deviceId?: string): Promise<LocalVideoTrack | null> => {
  try {
    return await createLocalVideoTrack({ resolution: { width: 1280, height: 720, frameRate: 24 }, ...(deviceId ? { deviceId } : {}) });
  } catch {
    return null;
  }
};
