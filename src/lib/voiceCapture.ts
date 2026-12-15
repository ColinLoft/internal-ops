export const MAX_VOICE_MS = 60_000;

export async function openMicrophone(device: string) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone recording requires a supported browser and a secure connection.');
  return navigator.mediaDevices.getUserMedia({ audio: device ? { deviceId: { exact: device } } : true });
}

export function voiceError(error: unknown) {
  const reason = typeof error === 'object' && error !== null ? error : {};
  switch ('name' in reason ? reason.name : '') {
    case 'NotAllowedError': return 'Microphone access was denied. Allow it in your browser and retry.';
    case 'NotFoundError':
    case 'OverconstrainedError': return 'Microphone not found. Choose another device in Preferences.';
    case 'NotReadableError': return 'Microphone unavailable. Check that it is connected and not in use.';
    default: return 'message' in reason && typeof reason.message === 'string' ? reason.message : 'Voice input failed. Try again.';
  }
}

export function recordVoice(stream: MediaStream) {
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const audio = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
    recorder.onerror = () => reject(new Error('Audio recording failed. Try again.'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
  });
  recorder.start();
  return {
    audio,
    stop: () => { if (recorder.state !== 'inactive') recorder.stop(); },
  };
}

async function decodeVoice(recording: Blob) {
  if (!recording.size) throw new Error('No speech was recorded. Try again.');
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await recording.arrayBuffer());
    const resampler = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16_000), 16_000);
    const input = resampler.createBufferSource();
    input.buffer = decoded;
    input.connect(resampler.destination);
    input.start();
    return (await resampler.startRendering()).getChannelData(0);
  } finally {
    await context.close();
  }
}

let worker: Worker | undefined;

export async function transcribeVoice(recording: Blob, signal: AbortSignal) {
  const samples = await decodeVoice(recording);
  signal.throwIfAborted();
  if (samples.length < 2400 || !samples.some((sample) => Math.abs(sample) > 0.003)) {
    throw new Error('No speech was detected. Check your microphone and try again.');
  }
  const engine = worker ??= new Worker(new URL('./voiceTranscription.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<string>((resolve, reject) => {
    const clean = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      engine.removeEventListener('message', complete);
      engine.removeEventListener('error', unavailable);
    };
    const fail = (error: unknown) => {
      clean();
      engine.terminate();
      worker = undefined;
      reject(error);
    };
    const abort = () => fail(signal.reason);
    const unavailable = () => fail(new Error('Could not load the speech model. Check your connection and try again.'));
    const timeout = setTimeout(unavailable, 180_000);
    const complete = ({ data }: MessageEvent<{ text?: string; error?: string }>) => {
      if (data.error) { fail(new Error(data.error)); return; }
      clean();
      if (data.text) resolve(data.text);
      else reject(new Error('No speech was detected. Try again.'));
    };
    signal.addEventListener('abort', abort, { once: true });
    engine.addEventListener('message', complete);
    engine.addEventListener('error', unavailable);
    try { engine.postMessage(samples, [samples.buffer]); }
    catch (error) { fail(error); }
  });
}
