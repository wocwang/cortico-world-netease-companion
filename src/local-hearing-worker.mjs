/**
 * 本机听音 worker：CED-small（sherpa-onnx-node）与 CLAP（@huggingface/transformers）。
 * 独立线程运行，模型只在收到 tag/warm 时才加载；空闲超过 idleMs 自行退出释放内存。
 * 只读本地已下载的模型文件，不会联网下载。
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const viaWorker = Boolean(parentPort);
const send = message => viaWorker ? parentPort.postMessage(message) : process.send(message);
const listen = fn => viaWorker ? parentPort.on('message', fn) : process.on('message', fn);
const root = process.env.MUSIC_LOCAL_MODEL_ROOT || workerData?.modelRoot || '';
// 一个进程只跑一个引擎：sherpa-onnx 与 onnxruntime-node 各自带一份 ORT，
// 同进程先后加载在 Windows 上会冲突，因此 CED 与 CLAP 分进程运行。
const engine = (process.env.MUSIC_LOCAL_ENGINE || workerData?.engine) === 'clap' ? 'clap' : 'ced';

let ced = null;
let clap = null;
let clapModule = null;
let idleMs = 180_000;
let idleTimer = null;
let busy = false;
let queue = Promise.resolve();

function resetIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  if (!idleMs || idleMs <= 0) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (busy) return;
    process.exit(0);
  }, idleMs);
}

/** 解析 16-bit PCM WAV，混合成单声道 Float32；不支持时抛出明确错误。 */
function decodeWav(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('不是有效的 WAV 文件');
  let pos = 12;
  let fmt = null;
  let data = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(pos + 8), channels: buf.readUInt16LE(pos + 10),
        rate: buf.readUInt32LE(pos + 12), bits: buf.readUInt16LE(pos + 22),
      };
    }
    if (id === 'data') { data = buf.subarray(pos + 8, Math.min(buf.length, pos + 8 + size)); break; }
    pos += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV 缺少 fmt 或 data 段');
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error(`仅支持 16-bit PCM WAV（当前 format=${fmt.format}, bits=${fmt.bits}）`);
  const channels = Math.max(1, fmt.channels);
  const frames = Math.floor(data.length / (2 * channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += data.readInt16LE((i * channels + c) * 2) / 32768;
    samples[i] = sum / channels;
  }
  return { rate: fmt.rate, samples };
}

function resample(samples, fromRate, toRate) {
  if (fromRate === toRate || !samples.length) return samples;
  const ratio = toRate / fromRate;
  const length = Math.max(1, Math.round(samples.length * ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = i / ratio;
    const i0 = Math.floor(x);
    const frac = x - i0;
    const a = samples[Math.min(i0, samples.length - 1)];
    const b = samples[Math.min(i0 + 1, samples.length - 1)];
    out[i] = a + (b - a) * frac;
  }
  return out;
}

function ensureCed() {
  if (ced) return ced;
  const model = path.join(root, 'ced-small', 'model.int8.onnx');
  const labels = path.join(root, 'ced-small', 'class_labels_indices.csv');
  if (!existsSync(model) || !existsSync(labels)) throw new Error('CED-small 模型未下载');
  const sherpa = require('sherpa-onnx-node');
  ced = new sherpa.AudioTagging({
    model: { ced: model, numThreads: 1, debug: false },
    labels,
    topK: 16,
  });
  return ced;
}

async function ensureClap() {
  if (clap) return clap;
  const cacheDir = path.join(root, 'clap');
  const modelFile = path.join(cacheDir, 'Xenova', 'clap-htsat-unfused', 'onnx', 'model_quantized.onnx');
  if (!existsSync(modelFile)) throw new Error('CLAP 模型未下载');
  if (!clapModule) clapModule = await import('@huggingface/transformers');
  const { pipeline, env } = clapModule;
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useFSCache = true;
  env.cacheDir = cacheDir;
  env.localModelPath = cacheDir;
  clap = await pipeline('zero-shot-audio-classification', 'Xenova/clap-htsat-unfused', { dtype: 'q8' });
  return clap;
}

async function runCed(mono) {
  const tagger = ensureCed();
  const stream = tagger.createStream();
  stream.acceptWaveform({ sampleRate: mono.rate, samples: mono.samples });
  const events = tagger.compute(stream);
  return events.map(item => ({ name: String(item.name), score: Number(item.prob) }));
}

async function runClap(mono, prompts) {
  const classifier = await ensureClap();
  const audio48 = resample(mono.samples, mono.rate, 48000);
  const window = 48000 * 10;
  const scores = new Map();
  const chunks = Math.max(1, Math.ceil(audio48.length / window));
  for (let c = 0; c < chunks; c++) {
    const slice = audio48.subarray(c * window, Math.min(audio48.length, (c + 1) * window));
    if (!slice.length) continue;
    const out = await classifier(slice, prompts);
    for (const item of out) {
      const current = scores.get(item.label) || 0;
      scores.set(item.label, current + Number(item.score) / chunks);
    }
  }
  return [...scores.entries()].map(([name, score]) => ({ name, score }));
}

async function handle(msg) {
  if (typeof msg.idleMs === 'number' && msg.idleMs >= 0) idleMs = msg.idleMs;
  resetIdle();
  if (msg.cmd === 'warm') {
    if (engine === 'ced') ensureCed();
    else await ensureClap();
    return { ok: true, warm: true };
  }
  if (msg.cmd === 'tag') {
    const mono = decodeWav(msg.wav);
    if (engine === 'ced') return { ok: true, ced: await runCed(mono) };
    const prompts = Array.isArray(msg.prompts) ? msg.prompts : [];
    return { ok: true, clap: await runClap(mono, prompts) };
  }
  return { ok: false, error: '未知指令' };
}

listen(msg => {
  const id = msg?.id;
  queue = queue.then(async () => {
    busy = true;
    try {
      const reply = await handle(msg);
      send({ id, ...reply });
    } catch (error) {
      send({ id, ok: false, error: String(error?.message || error) });
    } finally {
      busy = false;
      resetIdle();
    }
  }).catch(() => {});
});

resetIdle();
