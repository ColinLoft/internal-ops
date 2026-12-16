// Downloads the Whisper model used by voice input into public/models so Flown serves it from its own origin.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const model = 'onnx-community/whisper-tiny.en';
const files = [
  ['config.json', 2197, '251ea843b5901a99efa58c0b99b8052c6019aa3e7d2baf46693a1128ff606233'],
  ['generation_config.json', 1646, '7b2e8451ed5f118e75fdd991409d72119d21d2fef1eba9723f68fb9c57fe5dc9'],
  ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
  ['tokenizer.json', 2405679, '5eb60cec1e77aeeb6869a2bb5a8e01a84c3fe5d072d75369343021fe6f5310d0'],
  ['tokenizer_config.json', 282662, '93879c3dccdd4b976f709acd85b44778873f30c275e67026f30ca1e4c975230c'],
  ['onnx/encoder_model_quantized.onnx', 10124993, 'e93ec822f16a8fd264e7de972ad17d615ea7334b75a52d54c50c2e18dd503a25'],
  ['onnx/decoder_model_merged_quantized.onnx', 30718858, 'c0592d0749413c960569e1c7fb806b060d5d18f3ebad4a95cbf9a77dc6e9be52'],
];
// The same files, verified by hash, from two hosts in case one is unreachable.
const sources = [
  (file) => `https://huggingface.co/${model}/resolve/main/${file}`,
  (file) => `https://www.modelscope.cn/models/${model}/resolve/master/${file}`,
];
const root = join(import.meta.dirname, '..', 'public', 'models', model);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function present(path, hash) {
  try { return sha256(await readFile(path)) === hash; }
  catch { return false; }
}

async function download(file, size, hash) {
  const failures = [];
  for (const source of sources) {
    const url = source(file);
    const abort = new AbortController();
    let timer = setTimeout(() => abort.abort(new Error('no response within 20s')), 20_000);
    try {
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(new Error('download took over 5 minutes')), 300_000);
      const data = Buffer.from(await response.arrayBuffer());
      if (data.length !== size || sha256(data) !== hash) throw new Error('checksum mismatch');
      return data;
    } catch (error) {
      failures.push(`${new URL(url).host}: ${error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Could not download ${file} (${failures.join('; ')})`);
}

for (const [file, size, hash] of files) {
  const path = join(root, file);
  if (await present(path, hash)) continue;
  console.log(`Downloading voice model file ${file}…`);
  const data = await download(file, size, hash);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.part`, data);
  await rename(`${path}.part`, path);
}
