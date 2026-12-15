/*!
 * Bridgehead Recorder kit v1
 * Record, keep, play back and dictate in the browser. No outside code, no server, $0.
 * Drop this one file into any site (Bridgehead, Math Beats Studio, anything) and call:
 *
 *   var rec = BHRecorder.create({ keep: true });         // keep: save pieces as they come in
 *   rec.start().then(...)                                // asks for the mic on the first tap
 *   rec.stop().then(function (r) { r.blob; r.name; r.ms; r.transcript; });
 *   BHRecorder.toWav(r.blob).then(function (wav) {...}); // WAV for music tools
 *   BHRecorder.toAudioBuffer(r.blob, audioCtx)           // straight into a Web Audio sampler
 *
 *   var d = BHRecorder.dictation({ onFinal: fn, onInterim: fn });  // live speech to text
 *   d.start(); d.stop();
 *
 * Kept recordings live in this browser's IndexedDB ("bh_recorder"). Each piece is written
 * while you talk, so a recording that gets cut off (call, crash, dead battery) can be
 * recovered on the next visit with BHRecorder.recover().
 */
(function (root) {
  'use strict';

  var DB_NAME = 'bh_recorder', DB_VER = 1, db = null;

  /* ---------- small helpers ---------- */
  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
  function stamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + pad(d.getMinutes());
  }
  function clock(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return (h ? h + ':' + pad(m) : String(m)) + ':' + pad(s % 60);
  }
  function cleanLabel(s) {
    s = String(s || '').replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s.slice(0, 60) || 'Recording';
  }
  function fileName(created, label, ext) { return stamp(new Date(created)) + ' ' + cleanLabel(label) + (ext ? '.' + ext : ''); }
  function newId() {
    var a = new Uint8Array(9);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return Date.now().toString(36) + Array.prototype.map.call(a, function (b) { return pad(b.toString(16)); }).join('');
  }

  function pickMime() {
    var list = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/aac'];
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    for (var i = 0; i < list.length; i++) { try { if (MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {} }
    return '';
  }
  function extFor(mime) {
    mime = String(mime || '');
    if (mime.indexOf('mp4') >= 0 || mime.indexOf('aac') >= 0 || mime.indexOf('m4a') >= 0) return 'm4a';
    if (mime.indexOf('ogg') >= 0) return 'ogg';
    if (mime.indexOf('wav') >= 0) return 'wav';
    return 'webm';
  }

  /* ---------- storage (IndexedDB) ---------- */
  function open() {
    if (db) return Promise.resolve(db);
    return new Promise(function (ok, bad) {
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VER); } catch (e) { bad(e); return; }
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('recs')) d.createObjectStore('recs', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('chunks')) d.createObjectStore('chunks', { keyPath: 'k' }).createIndex('rec', 'rec');
      };
      req.onsuccess = function () { db = req.result; ok(db); };
      req.onerror = function () { bad(req.error); };
    });
  }
  function tx(stores, mode, fn) {
    return open().then(function (d) {
      return new Promise(function (ok, bad) {
        var t = d.transaction(stores, mode), out;
        t.oncomplete = function () { ok(out); };
        t.onerror = t.onabort = function () { bad(t.error); };
        out = fn(t);
      });
    });
  }

  function putMeta(meta) { return tx(['recs'], 'readwrite', function (t) { t.objectStore('recs').put(meta); }); }
  function getMeta(id) {
    var res = null;
    return tx(['recs'], 'readonly', function (t) { var r = t.objectStore('recs').get(id); r.onsuccess = function () { res = r.result || null; }; }).then(function () { return res; });
  }
  function putChunk(id, seq, buf) {
    return tx(['chunks'], 'readwrite', function (t) { t.objectStore('chunks').put({ k: id + ':' + pad(seq, 6), rec: id, seq: seq, buf: buf }); });
  }
  function readChunks(id) {
    var out = [];
    return tx(['chunks'], 'readonly', function (t) {
      var r = t.objectStore('chunks').index('rec').openCursor(IDBKeyRange.only(id));
      r.onsuccess = function () { var c = r.result; if (c) { out.push(c.value); c.continue(); } };
    }).then(function () { out.sort(function (a, b) { return a.seq - b.seq; }); return out; });
  }
  function list() {
    var all = [];
    return tx(['recs'], 'readonly', function (t) {
      var r = t.objectStore('recs').openCursor();
      r.onsuccess = function () { var c = r.result; if (c) { all.push(c.value); c.continue(); } };
    }).then(function () { all.sort(function (a, b) { return b.created - a.created; }); return all; });
  }
  function get(id) {
    return Promise.all([getMeta(id), readChunks(id)]).then(function (x) {
      var meta = x[0]; if (!meta) return null;
      var blob = new Blob(x[1].map(function (c) { return c.buf; }), { type: meta.mime || 'audio/webm' });
      return { meta: meta, blob: blob };
    });
  }
  function remove(id) {
    return readChunks(id).then(function (cs) {
      return tx(['recs', 'chunks'], 'readwrite', function (t) {
        t.objectStore('recs').delete(id);
        cs.forEach(function (c) { t.objectStore('chunks').delete(c.k); });
      });
    });
  }
  function rename(id, label) {
    return getMeta(id).then(function (m) { if (!m) return null; m.label = cleanLabel(label); return putMeta(m).then(function () { return m; }); });
  }
  function setTranscript(id, lines) {
    return getMeta(id).then(function (m) { if (!m) return null; m.transcript = lines || []; return putMeta(m).then(function () { return m; }); });
  }
  /* Anything still marked "recording" was cut off. Mark it recovered and keep what was saved. */
  function recover(activeId) {
    return list().then(function (all) {
      var cut = all.filter(function (m) { return m.status === 'recording' && m.id !== activeId; });
      return Promise.all(cut.map(function (m) {
        return readChunks(m.id).then(function (cs) {
          if (!cs.length) return remove(m.id).then(function () { return null; });
          m.status = 'recovered';
          m.bytes = cs.reduce(function (s, c) { return s + (c.buf.byteLength || 0); }, 0);
          return putMeta(m).then(function () { return m; });
        });
      })).then(function (r) { return r.filter(Boolean); });
    });
  }
  function usage() {
    try { if (navigator.storage && navigator.storage.estimate) return navigator.storage.estimate(); } catch (e) {}
    return Promise.resolve(null);
  }
  function persist() {
    try { if (navigator.storage && navigator.storage.persist) return navigator.storage.persist(); } catch (e) {}
    return Promise.resolve(false);
  }

  /* ---------- WAV ---------- */
  function encodeWav(channels, sampleRate) {
    var nCh = channels.length, len = channels[0] ? channels[0].length : 0, bytes = len * nCh * 2;
    var buf = new ArrayBuffer(44 + bytes), v = new DataView(buf), o = 0;
    function str(s) { for (var i = 0; i < s.length; i++) v.setUint8(o++, s.charCodeAt(i)); }
    function u32(x) { v.setUint32(o, x, true); o += 4; }
    function u16(x) { v.setUint16(o, x, true); o += 2; }
    str('RIFF'); u32(36 + bytes); str('WAVE'); str('fmt '); u32(16); u16(1); u16(nCh);
    u32(sampleRate); u32(sampleRate * nCh * 2); u16(nCh * 2); u16(16); str('data'); u32(bytes);
    for (var i = 0; i < len; i++) {
      for (var c = 0; c < nCh; c++) {
        var s = channels[c][i]; s = s > 1 ? 1 : (s < -1 ? -1 : (s || 0));
        v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
      }
    }
    return buf;
  }
  function AC() { return root.AudioContext || root.webkitAudioContext; }
  function toAudioBuffer(blob, ctx) {
    var C = AC(); if (!C) return Promise.reject(new Error('no audio'));
    var own = !ctx; ctx = ctx || new C();
    return blob.arrayBuffer().then(function (ab) {
      return new Promise(function (ok, bad) {
        var p = ctx.decodeAudioData(ab, ok, bad);
        if (p && p.then) p.then(ok, bad);
      });
    }).then(function (ab) { if (own) { try { ctx.close(); } catch (e) {} } return ab; });
  }
  function toWav(blob) {
    return toAudioBuffer(blob).then(function (ab) {
      var ch = []; for (var i = 0; i < ab.numberOfChannels; i++) ch.push(ab.getChannelData(i));
      return new Blob([encodeWav(ch, ab.sampleRate)], { type: 'audio/wav' });
    });
  }

  /* ---------- transcript text file ---------- */
  function transcriptText(meta) {
    var lines = meta.transcript || [], out = [];
    out.push(cleanLabel(meta.label));
    out.push('Recorded ' + new Date(meta.created).toString().replace(/ GMT.*$/, '') + (meta.ms ? ' · ' + clock(meta.ms) + ' long' : ''));
    if (meta.status === 'recovered') out.push('This recording was cut off and recovered. The end may be missing.');
    out.push('');
    if (!lines.length) out.push('(No words for this one yet. Tap Get words in the Recorder to make them on the phone, or hand the audio file to Claude.)');
    lines.forEach(function (l) { out.push('[' + clock(l.t) + '] ' + l.text); });
    return out.join('\n') + '\n';
  }

  /* ---------- the recorder ---------- */
  function create(opts) {
    opts = opts || {};
    var keep = opts.keep !== false, slice = opts.timeslice || 4000, maxMs = opts.maxMs || 0;
    var stream = null, mr = null, ctx = null, an = null, raf = 0, wake = null, chunks = [], seq = 0;
    var meta = null, t0 = 0, pausedAt = 0, pausedMs = 0, writes = Promise.resolve(), stopping = null, tickT = 0;
    var self = { state: 'idle', id: null };

    function elapsed() { if (!t0) return 0; return (pausedAt || Date.now()) - t0 - pausedMs; }
    function emit(name, a) { try { if (typeof opts[name] === 'function') opts[name](a); } catch (e) {} }
    function setState(s) { self.state = s; emit('onState', s); }

    function lockScreen() {
      try {
        if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then(function (w) { wake = w; }, function () {});
      } catch (e) {}
    }
    function onVis() {
      if (document.visibilityState === 'visible' && self.state === 'recording' && !wake) lockScreen();
      if (document.visibilityState === 'hidden' && mr && mr.state === 'recording') { try { mr.requestData(); } catch (e) {} }
    }
    function onHide() { if (mr && mr.state !== 'inactive') { try { mr.requestData(); } catch (e) {} } }

    function meter() {
      if (!an) return;
      var data = new Uint8Array(an.fftSize);
      (function loop() {
        an.getByteTimeDomainData(data);
        var peak = 0; for (var i = 0; i < data.length; i++) { var x = Math.abs(data[i] - 128); if (x > peak) peak = x; }
        emit('onLevel', Math.min(1, peak / 100));
        raf = requestAnimationFrame(loop);
      })();
    }

    self.start = function () {
      if (self.state !== 'idle') return Promise.reject(new Error('busy'));
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
        return Promise.reject(new Error('This browser cannot record. Use Chrome or Safari, updated.'));
      }
      setState('starting');
      var raw = !!opts.raw;
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !raw, noiseSuppression: !raw, autoGainControl: !raw } }).then(function (s) {
        stream = s;
        var mime = pickMime();
        try { mr = mime ? new MediaRecorder(s, { mimeType: mime, audioBitsPerSecond: opts.bitrate || 96000 }) : new MediaRecorder(s); }
        catch (e) { mr = new MediaRecorder(s); }
        mime = mr.mimeType || mime || 'audio/webm';
        chunks = []; seq = 0; pausedMs = 0; pausedAt = 0;
        meta = { id: newId(), label: cleanLabel(opts.label), created: Date.now(), mime: mime, ext: extFor(mime), ms: 0, bytes: 0,
          status: 'recording', source: opts.source || 'recorder', transcript: [] };
        self.id = meta.id;
        var ready = keep ? putMeta(meta).then(persist) : Promise.resolve();
        mr.ondataavailable = function (ev) {
          if (!ev.data || !ev.data.size) return;
          var n = seq++; chunks.push(ev.data);
          meta.bytes += ev.data.size; meta.ms = elapsed();
          emit('onChunk', { seq: n, size: ev.data.size });
          if (keep) {
            var piece = ev.data, m = JSON.parse(JSON.stringify(meta));
            writes = writes.then(function () { return piece.arrayBuffer(); })
              .then(function (ab) { return putChunk(m.id, n, ab); })
              .then(function () { return putMeta(m); })
              .catch(function (e) { emit('onError', new Error('Could not save part of the recording to this phone. Storage may be full.')); });
          }
        };
        mr.onerror = function () { emit('onError', new Error('The recorder stopped unexpectedly. What was recorded so far is kept.')); self.stop(); };
        s.getAudioTracks().forEach(function (tr) { tr.onended = function () { if (self.state === 'recording' || self.state === 'paused') { emit('onError', new Error('The microphone was taken away (a call or another app). Saved what was recorded.')); self.stop(); } }; });
        try {
          var C = AC(); if (C) { ctx = new C(); an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(s).connect(an); meter(); }
        } catch (e) {}
        return ready.then(function () {
          mr.start(slice); t0 = Date.now(); setState('recording'); lockScreen();
          document.addEventListener('visibilitychange', onVis); root.addEventListener('pagehide', onHide);
          tickT = setInterval(function () {
            var ms = elapsed(); emit('onTick', ms);
            if (maxMs && ms >= maxMs && self.state === 'recording') self.stop();
          }, 250);
          return meta;
        });
      }).catch(function (e) {
        cleanup(); setState('idle');
        var msg = e && e.name === 'NotAllowedError' ? 'Microphone permission was turned down. Allow the mic for this site in the browser settings and try again.'
          : (e && e.name === 'NotFoundError' ? 'No microphone was found.' : (e && e.message) || 'Could not start the microphone.');
        throw new Error(msg);
      });
    };
    self.pause = function () { if (mr && mr.state === 'recording' && mr.pause) { mr.pause(); pausedAt = Date.now(); setState('paused'); } };
    self.resume = function () { if (mr && mr.state === 'paused' && mr.resume) { pausedMs += Date.now() - pausedAt; pausedAt = 0; mr.resume(); setState('recording'); } };
    self.elapsed = elapsed;
    self.addWords = function (text, atMs) {
      if (!meta || !text) return;
      meta.transcript.push({ t: atMs == null ? elapsed() : atMs, text: String(text).trim() });
      if (keep) { var m = JSON.parse(JSON.stringify(meta)); writes = writes.then(function () { return putMeta(m); }).catch(function () {}); }
    };

    function cleanup() {
      clearInterval(tickT); tickT = 0;
      if (raf) cancelAnimationFrame(raf); raf = 0;
      try { if (ctx) ctx.close(); } catch (e) {} ctx = null; an = null;
      try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} stream = null;
      try { if (wake) wake.release(); } catch (e) {} wake = null;
      document.removeEventListener('visibilitychange', onVis); root.removeEventListener('pagehide', onHide);
    }

    self.stop = function () {
      if (stopping) return stopping;
      if (!mr || mr.state === 'inactive') { cleanup(); setState('idle'); return Promise.resolve(null); }
      setState('stopping');
      stopping = new Promise(function (ok) {
        if (pausedAt) { pausedMs += Date.now() - pausedAt; pausedAt = 0; }
        var endMs = elapsed();
        mr.onstop = function () {
          setTimeout(function () {  // let the last ondataavailable land
            cleanup();
            meta.ms = endMs; meta.status = 'done';
            var m = JSON.parse(JSON.stringify(meta));
            var blob = new Blob(chunks, { type: m.mime });
            var done = keep ? writes.then(function () { return putMeta(m); }).catch(function () {}) : Promise.resolve();
            done.then(function () {
              var r = { id: m.id, label: m.label, name: fileName(m.created, m.label, m.ext), mime: m.mime, ext: m.ext, ms: m.ms, created: m.created, blob: blob, transcript: m.transcript, meta: m };
              mr = null; stopping = null; t0 = 0; setState('idle'); emit('onStop', r); ok(r);
            });
          }, 60);
        };
        try { mr.stop(); } catch (e) { mr.onstop(); }
      });
      return stopping;
    };
    return self;
  }

  /* ---------- live dictation (browser speech to text) ---------- */
  function dictation(o) {
    o = o || {};
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition, r = null, want = false, self = { supported: !!SR, on: false };
    var gotWords = false, quickEnds = 0, startedAt = 0, told = false;
    function emit(n, a) { try { if (typeof o[n] === 'function') o[n](a); } catch (e) {} }
    function fail(m) { if (told) return; told = true; emit('onError', m); }
    function make() {
      r = new SR(); r.lang = o.lang || navigator.language || 'en-US'; r.continuous = true; r.interimResults = true;
      r.onresult = function (ev) {
        var interim = '';
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var res = ev.results[i], txt = res[0] && res[0].transcript;
          if (!txt) continue;
          gotWords = true;
          if (res.isFinal) emit('onFinal', txt.trim()); else interim += txt;
        }
        emit('onInterim', interim);
      };
      r.onerror = function (e) {
        var c = e && e.error;
        if (c === 'not-allowed' || c === 'service-not-allowed') { want = false; fail('Speech to text is turned off for this site or this browser.'); }
        else if (c === 'network') fail('Speech to text needs a connection in this browser.');
        else if (c === 'audio-capture') { want = false; fail('The microphone is busy with the recording, so this phone can’t make live words at the same time.'); }
        else if (c === 'language-not-supported') { want = false; fail('Speech to text doesn’t support this phone’s language setting.'); }
      };
      r.onend = function () {
        self.on = false; emit('onState', 'off');
        if (!want) return;
        // keeps ending at once with no words: the phone can't share the mic, so stop retrying
        if (!gotWords && Date.now() - startedAt < 1500) quickEnds++; else quickEnds = 0;
        if (quickEnds >= 4) { want = false; fail('This phone stopped live words straight away, most likely because the recording is using the microphone.'); return; }
        setTimeout(function () { if (want) go(); }, 250);
      };
    }
    function go() { try { if (!r) make(); startedAt = Date.now(); r.start(); self.on = true; emit('onState', 'on'); } catch (e) {} }
    self.start = function () { if (!SR) { fail('This browser has no built-in speech to text. Safari on iPhone and Chrome both do.'); return false; } want = true; told = false; quickEnds = 0; go(); return true; };
    self.stop = function () { want = false; try { if (r) r.stop(); } catch (e) {} emit('onInterim', ''); };
    self.heard = function () { return gotWords; };
    return self;
  }

  root.BHRecorder = {
    version: '1.0.0',
    create: create, dictation: dictation,
    list: list, get: get, remove: remove, rename: rename, setTranscript: setTranscript, recover: recover, usage: usage,
    toWav: toWav, toAudioBuffer: toAudioBuffer, encodeWav: encodeWav,
    transcriptText: transcriptText, fileName: fileName, clock: clock, stamp: stamp, extFor: extFor, pickMime: pickMime,
    canRecord: function () { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== 'undefined'); }
  };
})(typeof window !== 'undefined' ? window : this);
