import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

let speech: Promise<AutomaticSpeechRecognitionPipeline> | undefined;
self.onmessage = async ({ data }: MessageEvent<Float32Array>) => {
  try {
    speech ??= pipeline<'automatic-speech-recognition'>('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', { device: 'wasm', dtype: 'q8' });
    const recognizer = await speech;
    const output = await recognizer(data, { chunk_length_s: 25, stride_length_s: 4 });
    const segments = Array.isArray(output) ? output : [output];
    self.postMessage({ text: segments.map(({ text }) => text.trim()).filter(Boolean).join(' ') });
  } catch (error) {
    console.warn('Local speech transcription failed:', error);
    self.postMessage({ error: 'Could not transcribe audio. Check your connection for the model download and try again.' });
  }
};
