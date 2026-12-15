// Bridgehead Recorder: Get words. Runs in a worker on the phone. Audio never leaves the device.
// Engine: Moonshine tiny (MIT, Useful Sensors), run with ONNX Runtime Web (MIT).
// Every file comes from this site and is kept on the phone after the first time.
// No other server is ever asked for anything.
import * as ort from 'onnxruntime-web/wasm';
import tokenizer from 'llama-tokenizer-js';
import { segment, isQuiet, collapseRepeats } from './words-core.mjs';

const BASE = new URL('./', self.location.href).href; // .../recorder-kit/words/
const DIR = BASE + 'm2/';
const STORE = 'bh-words-m2';
const OLD_STORES = ['bh-words-m1'];
// file, size in bytes (for the progress bar when the server sends no length)
const FILES = [
  ['ort-wasm-simd-threaded.wasm', 14264838],
  ['moonshine-tiny/encoder_model.onnx', 7937661],
  ['moonshine-tiny/decoder_model_merged.onnx', 20243286]
];
const SHAPE = { layers: 6, heads: 8, dim: 36 }; // Moonshine tiny
const START = 1, EOS = 2;

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

function post(m) { self.postMessage(m); }

async function getFile(store, name, size, tick) {
  const url = DIR + name;
  if (store) {
    const hit = await store.match(url);
    if (hit) { const b = await hit.arrayBuffer(); tick(name, b.byteLength, b.byteLength); return b; }
  }
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error('The speech engine didn’t download (' + r.status + '). Check your signal and try again.');
  const total = Number(r.headers.get('content-length')) || size;
  let buf;
  if (r.body && r.body.getReader) {
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; tick(name, got, total); }
    const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    buf = all.buffer;
  } else { buf = await r.arrayBuffer(); }
  tick(name, buf.byteLength, buf.byteLength);
  if (store) { try { await store.put(url, new Response(buf.slice(0), { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (e) { /* full phone: works this time, downloads again next time */ } }
  return buf;
}

let engineP = null;
function load() {
  if (engineP) return engineP;
  engineP = (async () => {
    let store = null;
    try {
      if (self.caches) {
        store = await caches.open(STORE);
        for (const s of OLD_STORES) { try { await caches.delete(s); } catch (e) {} } // old engine, no longer used
      }
    } catch (e) { store = null; }
    const seen = {};
    const tick = (n, l, t) => {
      seen[n] = [l, t]; let L = 0, T = 0;
      for (const [f, s] of FILES) { const v = seen[f] || [0, s]; L += v[0]; T += v[1]; }
      post({ type: 'progress', stage: 'download', loaded: L, total: T });
    };
    const [wasm, enc, dec] = await Promise.all(FILES.map(([n, s]) => getFile(store, n, s, tick)));
    ort.env.wasm.wasmBinary = wasm;
    const opt = { executionProviders: ['wasm'] };
    const encoder = await ort.InferenceSession.create(new Uint8Array(enc), opt);
    const decoder = await ort.InferenceSession.create(new Uint8Array(dec), opt);
    return { encoder, decoder };
  })().catch((e) => { engineP = null; throw e; });
  return engineP;
}

function argMax(a) { let b = 0, v = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > v) { v = a[i]; b = i; } return b; }
function emptyPast() {
  const p = {};
  for (let i = 0; i < SHAPE.layers; i++) for (const a of ['decoder', 'encoder']) for (const b of ['key', 'value']) {
    p[`past_key_values.${i}.${a}.${b}`] = new ort.Tensor('float32', new Float32Array(0), [0, SHAPE.heads, 1, SHAPE.dim]);
  }
  return p;
}

// One piece of audio (up to about 20 s) to text. Same steps as the maker's reference code.
async function transcribe(eng, audio) {
  const maxLen = Math.max(8, Math.trunc(audio.length / 16000 * 6));
  const encOut = await eng.encoder.run({ input_values: new ort.Tensor('float32', audio, [1, audio.length]) });
  const hidden = encOut.last_hidden_state;
  let past = emptyPast();
  const tokens = [START];
  let next = START;
  for (let i = 0; i < maxLen; i++) {
    const feeds = Object.assign({
      input_ids: new ort.Tensor('int64', BigInt64Array.from([BigInt(next)]), [1, 1]),
      encoder_hidden_states: hidden,
      use_cache_branch: new ort.Tensor('bool', [i > 0], [1])
    }, past);
    const out = await eng.decoder.run(feeds);
    const logits = out.logits.data, vocab = out.logits.dims[out.logits.dims.length - 1];
    next = argMax(logits.subarray(logits.length - vocab));
    if (next === EOS) break;
    tokens.push(next);
    const np = {};
    for (const k of Object.keys(past)) {
      const v = out[k.replace('past_key_values', 'present')];
      np[k] = (i === 0 || k.includes('.decoder.')) && v ? v : past[k];
    }
    past = np;
  }
  return tokenizer.decode(tokens, true, true);
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'warm') { post({ type: 'progress', stage: 'download', loaded: 0, total: 0 }); await load(); post({ type: 'ready' }); return; }
    if (m.type !== 'run') return;
    const audio = m.audio, sr = 16000;
    post({ type: 'progress', stage: 'download', loaded: 0, total: 0 });
    const eng = await load();
    const pieces = segment(audio, sr, 20, 6);
    const lines = []; let at = 0;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      post({ type: 'progress', stage: 'words', done: i, of: pieces.length });
      if (!isQuiet(p) && p.length >= sr * 0.3) {
        const text = collapseRepeats(String(await transcribe(eng, p) || '')).trim();
        if (text) { const t = Math.round(at / sr * 1000), e = Math.round((at + p.length) / sr * 1000); lines.push({ t, e, text }); post({ type: 'part', t, e, text }); }
      }
      at += p.length;
    }
    post({ type: 'done', lines });
  } catch (err) {
    post({ type: 'error', message: String((err && err.message) || err) });
  }
};
