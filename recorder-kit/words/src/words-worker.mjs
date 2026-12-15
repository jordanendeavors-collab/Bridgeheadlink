// Bridgehead Recorder: Get words. Runs in a worker on the phone. Audio never leaves the device.
// The speech model (Whisper tiny, q8) and its runtime are served from this site, not a CDN.
import { pipeline, env } from '@huggingface/transformers';
import { segment, isQuiet, collapseRepeats, genOptions } from './words-core.mjs';

const BASE = new URL('./', self.location.href).href; // .../recorder-kit/words/
env.allowRemoteModels = false;
env.allowLocalModels = true;
// a path, not a full URL: this version only checks that local files exist when given a path
env.localModelPath = new URL('m1/', BASE).pathname;
env.useBrowserCache = typeof caches !== 'undefined';
env.cacheKey = 'bh-words-m1';
env.useWasmCache = true;
env.backends.onnx.wasm.wasmPaths = { wasm: BASE + 'ort-wasm-simd-threaded.wasm', mjs: BASE + 'ort-wasm-simd-threaded.mjs' };
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

const MODEL = 'Xenova/whisper-tiny';
const SIZES = {}; // file -> [loaded, total]
let asrP = null;

function post(m) { self.postMessage(m); }
function load() {
  if (!asrP) {
    asrP = pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8', device: 'wasm',
      progress_callback: (p) => {
        if (p && p.status === 'progress' && p.file) {
          SIZES[p.file] = [p.loaded || 0, p.total || 0];
          let l = 0, t = 0; for (const k in SIZES) { l += SIZES[k][0]; t += SIZES[k][1]; }
          post({ type: 'progress', stage: 'download', loaded: l, total: t });
        }
      }
    }).catch((e) => { asrP = null; throw e; });
  }
  return asrP;
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'warm') { post({ type: 'progress', stage: 'download', loaded: 0, total: 0 }); await load(); post({ type: 'ready' }); return; }
    if (m.type !== 'run') return;
    const audio = m.audio, sr = 16000;
    post({ type: 'progress', stage: 'download', loaded: 0, total: 0 });
    const asr = await load();
    const pieces = segment(audio, sr);
    const lines = []; let at = 0;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      post({ type: 'progress', stage: 'words', done: i, of: pieces.length });
      if (!isQuiet(p)) {
        const r = await asr(p, genOptions(p, sr));
        const text = collapseRepeats(String((r && r.text) || '')).trim();
        if (text) { lines.push({ t: Math.round(at / sr * 1000), text }); post({ type: 'part', t: Math.round(at / sr * 1000), text }); }
      }
      at += p.length;
    }
    post({ type: 'done', lines });
  } catch (err) {
    post({ type: 'error', message: String((err && err.message) || err) });
  }
};
