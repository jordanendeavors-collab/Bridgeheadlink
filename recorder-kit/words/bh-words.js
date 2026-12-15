/* Bridgehead Recorder: Get words.
   Turns a saved recording into words on this phone. The audio is never uploaded.
   The speech engine (Moonshine tiny, about 43 MB with its runtime) downloads once from
   this site, is kept on the phone, and then works with no signal. No other server is used.

   Use:
     BHWords.supported()                      -> true or false
     BHWords.run(blob, { maxMs, onProgress, onPart }) -> Promise of [{ t: start ms, e: end ms, text }]
       onProgress({ stage: 'download', loaded, total }) or ({ stage: 'words', done, of })
     BHWords.cancel()                         stops a run (the promise rejects with 'cancelled')
     BHWords.DOWNLOAD_MB                      size of the one-time download
     BHWords.decode16k(blob)                  -> Promise of Float32Array, 16 kHz mono (no engine needed)
*/
(function (root) {
  'use strict';
  var WORKER = '/recorder-kit/words/words-worker.js';
  var RATE = 16000;
  var MAX_MS = 30 * 60 * 1000;
  var current = null;

  function Ctx() { return root.OfflineAudioContext || root.webkitOfflineAudioContext; }
  function supported() {
    return typeof root.Worker === 'function' && typeof root.WebAssembly === 'object' && !!Ctx() && typeof Blob !== 'undefined' && !!Blob.prototype.arrayBuffer;
  }

  function decodeAt(buf, rate) {
    var C = Ctx(), ctx = new C(1, rate, rate);
    return new Promise(function (ok, no) {
      var p = ctx.decodeAudioData(buf, ok, no);
      if (p && typeof p.then === 'function') p.then(ok, no);
    });
  }
  function mono(ab) {
    var n = ab.length, out = new Float32Array(n), ch = ab.numberOfChannels;
    for (var c = 0; c < ch; c++) { var d = ab.getChannelData(c); for (var i = 0; i < n; i++) out[i] += d[i] / ch; }
    return out;
  }
  // Fallback for browsers that refuse a 16 kHz context: average down from the native rate.
  function resample(a, from) {
    if (from === RATE) return a;
    var ratio = from / RATE, n = Math.floor(a.length / ratio), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var s = Math.floor(i * ratio), e = Math.min(a.length, Math.floor((i + 1) * ratio)), sum = 0;
      for (var j = s; j < e; j++) sum += a[j];
      out[i] = e > s ? sum / (e - s) : a[s] || 0;
    }
    return out;
  }
  function decode16k(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var copy = buf.slice(0); // decodeAudioData may take the buffer
      return decodeAt(buf, RATE).then(function (ab) { return ab.sampleRate === RATE ? mono(ab) : resample(mono(ab), ab.sampleRate); }, function () {
        return decodeAt(copy, 48000).then(function (ab) { return resample(mono(ab), ab.sampleRate); });
      });
    });
  }

  function cancel() { if (current) current.cancel(); }

  function run(blob, opt) {
    opt = opt || {};
    if (!supported()) return Promise.reject(new Error('This browser can’t make words on the phone. Use Chrome or Safari, updated.'));
    if (current) return Promise.reject(new Error('Words are already being made for another recording. Wait for it to finish.'));
    var maxMs = opt.maxMs || MAX_MS;
    var w = null, done = false;
    var job = new Promise(function (resolve, reject) {
      current = { cancel: function () { if (done) return; done = true; if (w) w.terminate(); reject(new Error('cancelled')); } };
      decode16k(blob).then(function (audio) {
        if (done) return;
        if (audio.length / RATE * 1000 > maxMs) throw new Error('Get words works on recordings up to ' + Math.round(maxMs / 60000) + ' minutes.');
        w = new Worker(WORKER, { type: 'module' });
        w.onerror = function (e) { if (done) return; done = true; w.terminate(); reject(new Error((e && e.message) || 'The speech engine didn’t start.')); };
        w.onmessage = function (e) {
          var m = e.data || {};
          if (done) return;
          if (m.type === 'progress' && opt.onProgress) opt.onProgress(m);
          else if (m.type === 'part' && opt.onPart) opt.onPart({ t: m.t, e: m.e, text: m.text });
          else if (m.type === 'done') { done = true; w.terminate(); resolve(m.lines || []); }
          else if (m.type === 'error') { done = true; w.terminate(); reject(new Error(m.message || 'The speech engine stopped.')); }
        };
        w.postMessage({ type: 'run', audio: audio }, [audio.buffer]);
      }).catch(function (e) {
        if (done) return; done = true; if (w) w.terminate();
        reject(e && e.message ? e : new Error('This phone couldn’t read the recording to make words.'));
      });
    });
    return job.then(function (x) { current = null; return x; }, function (e) { current = null; throw e; });
  }

  // Is the engine already on this phone? (true, false, or null when unknown)
  function downloaded() {
    try {
      if (!root.caches) return Promise.resolve(null);
      return root.caches.open('bh-words-m2').then(function (c) { return c.keys(); }).then(function (k) { return k.length >= 3; }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  root.BHWords = { supported: supported, run: run, cancel: cancel, downloaded: downloaded, busy: function () { return !!current; }, decode16k: decode16k, RATE: RATE, DOWNLOAD_MB: 43, MAX_MS: MAX_MS };
})(typeof window !== 'undefined' ? window : this);
