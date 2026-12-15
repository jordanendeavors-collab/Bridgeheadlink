/* Bridgehead Recorder: training sets.
   Packs recordings and the words you checked into one zip, made on this phone.
   Nothing is uploaded. The zip is what we use later to teach our own speech engine.

   Inside the zip, for each recording:
     <name>/audio.<ext>       the original recording
     <name>/words.txt         the words with times
     <name>/clips/0001.wav    one short clip per line of words (16 kHz, mono, 16-bit)
   and at the top:
     metadata.csv             file,text,engine_heard,start_ms,end_ms,checked,recording
     README.txt               what this is

   Needs bh-recorder.js (BHRecorder) and words/bh-words.js (BHWords.decode16k).
   Use:
     BHTrain.build([{ meta, blob }, ...], { onProgress(i, n) }) -> Promise of Blob (application/zip)
*/
(function (root) {
  'use strict';
  var MAX_CLIP_MS = 30000;

  /* ---------- zip (stored, no compression; audio does not shrink anyway) ---------- */
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { var c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function dosTime(d) { return ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF; }
  function dosDate(d) { return (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF; }
  function Zip() {
    var parts = [], central = [], offset = 0, enc = new TextEncoder(), now = new Date();
    function hdr(size) { var b = new ArrayBuffer(size); return { b: b, v: new DataView(b) }; }
    this.add = function (name, data) {
      var u8 = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data);
      var nm = enc.encode(name), crc = crc32(u8), t = dosTime(now), d = dosDate(now);
      var h = hdr(30), v = h.v;
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
      v.setUint16(10, t, true); v.setUint16(12, d, true); v.setUint32(14, crc, true); v.setUint32(18, u8.length, true); v.setUint32(22, u8.length, true);
      v.setUint16(26, nm.length, true); v.setUint16(28, 0, true);
      parts.push(h.b, nm, u8);
      var c = hdr(46), w = c.v;
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true);
      w.setUint16(12, t, true); w.setUint16(14, d, true); w.setUint32(16, crc, true); w.setUint32(20, u8.length, true); w.setUint32(24, u8.length, true);
      w.setUint16(28, nm.length, true); w.setUint32(42, offset, true);
      central.push(c.b, nm);
      offset += 30 + nm.length + u8.length;
    };
    this.blob = function () {
      var size = 0; central.forEach(function (x) { size += x.byteLength; });
      var e = hdr(22), v = e.v, n = central.length / 2;
      v.setUint32(0, 0x06054b50, true); v.setUint16(8, n, true); v.setUint16(10, n, true); v.setUint32(12, size, true); v.setUint32(16, offset, true);
      return new Blob(parts.concat(central, [e.b]), { type: 'application/zip' });
    };
  }

  function csv(x) { x = x == null ? '' : String(x); return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }
  function folder(meta) { return root.BHRecorder.fileName(meta.created, meta.label, '').replace(/\.$/, '').replace(/[\\\/:*?"<>|]+/g, ' ').trim(); }

  // start and end of each line, in ms
  function spans(meta) {
    var L = meta.transcript || [], end = meta.ms || 0;
    return L.map(function (l, i) {
      var t = Math.max(0, l.t || 0), e = l.e || (L[i + 1] ? L[i + 1].t : end) || t + 5000;
      if (end && e > end) e = end;
      if (e - t > MAX_CLIP_MS) e = t + MAX_CLIP_MS;
      return { t: t, e: e, line: l };
    }).filter(function (s) { return s.e - s.t >= 300 && String(s.line.text || '').trim(); });
  }

  function build(items, opt) {
    opt = opt || {};
    var R = root.BHRecorder, W = root.BHWords;
    if (!R || !W || !W.decode16k) return Promise.reject(new Error('Training sets need the Recorder kit and Get words on this page.'));
    var zip = new Zip(), rows = [['file', 'text', 'engine_heard', 'start_ms', 'end_ms', 'checked', 'recording']], used = {};
    var chain = Promise.resolve();
    items.forEach(function (it, i) {
      chain = chain.then(function () {
        if (opt.onProgress) opt.onProgress(i, items.length);
        var m = it.meta, base = folder(m), dir = base, k = 2;
        while (used[dir]) dir = base + ' ' + (k++);
        used[dir] = true;
        return it.blob.arrayBuffer().then(function (ab) {
          zip.add(dir + '/audio.' + (m.ext || 'webm'), ab);
          return W.decode16k(it.blob);
        }).then(function (pcm) {
          var rate = W.RATE || 16000;
          spans(m).forEach(function (s, j) {
            var a = Math.floor(s.t / 1000 * rate), b = Math.min(pcm.length, Math.ceil(s.e / 1000 * rate));
            if (b - a < rate * 0.3) return;
            var name = 'clips/' + ('000' + (j + 1)).slice(-4) + '.wav';
            zip.add(dir + '/' + name, R.encodeWav([pcm.subarray(a, b)], rate));
            rows.push([dir + '/' + name, String(s.line.text).trim(), s.line.heard || '', s.t, s.e, m.wordsChecked ? 'yes' : 'no', R.fileName(m.created, m.label, m.ext)]);
          });
          zip.add(dir + '/words.txt', R.transcriptText(m));
        });
      });
    });
    return chain.then(function () {
      zip.add('metadata.csv', rows.map(function (r) { return r.map(csv).join(','); }).join('\n') + '\n');
      zip.add('README.txt', [
        'Bridgehead Recorder training set',
        'Made ' + new Date().toString().replace(/ GMT.*$/, '') + ' on this device. Nothing was uploaded to make it.',
        '',
        'Each folder is one recording: audio (the original), words.txt, and clips/ with one WAV per line of words.',
        'metadata.csv lists every clip: file, text (the words as you fixed them), engine_heard (what the engine first',
        'wrote, when you changed it), start_ms and end_ms in the original, checked (yes = you checked the words).',
        '',
        'Clips are 16 kHz mono 16-bit WAV, at most 30 seconds, which is what speech engines train on.',
        'Keep this file private. It holds your voice.'
      ].join('\n') + '\n');
      if (opt.onProgress) opt.onProgress(items.length, items.length);
      return zip.blob();
    });
  }

  root.BHTrain = { build: build, Zip: Zip, crc32: crc32 };
})(typeof window !== 'undefined' ? window : this);
