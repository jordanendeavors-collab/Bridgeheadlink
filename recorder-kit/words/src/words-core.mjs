// Bridgehead Recorder: splitting and clean-up for on-device words. No network.
// Cut 16 kHz mono audio into pieces of at most maxSec, at the quietest spot near the end.
export function segment(audio, sr = 16000, maxSec = 25, minSec = 8) {
  const hop = Math.round(sr * 0.03), n = Math.floor(audio.length / hop);
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; const o = i * hop;
    for (let j = 0; j < hop; j++) { const v = audio[o + j]; s += v * v; }
    rms[i] = Math.sqrt(s / hop);
  }
  const out = []; let start = 0; const maxF = Math.floor(maxSec * sr / hop), minF = Math.floor(minSec * sr / hop);
  while (start < n) {
    if (n - start <= maxF) { out.push([start * hop, audio.length]); break; }
    let best = start + maxF, bestV = Infinity;
    for (let i = start + minF; i < start + maxF; i++) {
      // average over 0.3 s so a gap between words wins over a single quiet frame
      let s = 0; for (let k = -5; k <= 5; k++) s += rms[Math.min(n - 1, Math.max(0, i + k))];
      if (s < bestV) { bestV = s; best = i; }
    }
    out.push([start * hop, best * hop]); start = best;
  }
  return out.map(([a, b]) => audio.subarray(a, b));
}
// True when a piece is near-silent, so the model is not asked to invent words.
export function isQuiet(piece, floor = 0.006) {
  let s = 0; for (let i = 0; i < piece.length; i++) s += piece[i] * piece[i];
  return Math.sqrt(s / Math.max(1, piece.length)) < floor;
}
// Drop a model loop: the same words over and over in a row.
// Short runs (1 to 4 words) need 6 repeats, so a chorus line sung three times stays.
// Longer runs (5 to 24 words) need 4 repeats; a long line sung 4 times in a row is rare.
export function collapseRepeats(text) {
  const w = text.trim().split(/\s+/).filter(Boolean);
  const norm = (x) => x.toLowerCase().replace(/[.,!?;:"']+$/g, '');
  for (let size = 1; size <= 24; size++) {
    const need = size <= 4 ? 6 : 4;
    for (let i = 0; i + size * need <= w.length; i++) {
      const key = w.slice(i, i + size).map(norm).join(' ');
      let j = i + size, reps = 1;
      while (j + size <= w.length && w.slice(j, j + size).map(norm).join(' ') === key) { reps++; j += size; }
      if (reps >= need) {
        // also drop a cut-off copy right after the loop
        let k = j; while (k < w.length && k - j < size && norm(w[k]) === norm(w[i + (k - j)])) k++;
        w.splice(i + size, k - i - size);
      }
    }
  }
  return w.join(' ');
}
export function genOptions(piece, sr = 16000) {
  const sec = piece.length / sr;
  return { language: 'en', task: 'transcribe', max_new_tokens: Math.min(220, Math.ceil(sec * 6) + 16) };
}
