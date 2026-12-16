import { createLocalAudioTrack, createLocalVideoTrack, type LocalAudioTrack, type LocalVideoTrack } from 'livekit-client';

/** Turns background blur on or off. Returns false when this browser cannot blur. */
export const setBlur = async (track: LocalVideoTrack, on: boolean) => {
  try {
    if (!on) {
      if (track.getProcessor()) await track.stopProcessor();
      return true;
    }
    const processors = await import('@livekit/track-processors');
    if (!processors.supportsBackgroundProcessors()) return false;
    if (!track.getProcessor()) await track.setProcessor(processors.BackgroundBlur(14));
    return true;
  } catch {
    return false;
  }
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
