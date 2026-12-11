/*!
 * Bridgehead Lock v1 — locks a voicemail on the visitor's phone before it leaves.
 * Same key as Bridgehead Scan: a fresh AES-256-GCM key per message, wrapped with
 * Wayne's public RSA-OAEP-4096 (SHA-256) key. Only the owner key opens it.
 * Standard Web Crypto only. Works in the browser and in Node 20+ (for tests).
 */
(function (root) {
  'use strict';
  var C = root.crypto || (typeof globalThis !== 'undefined' && globalThis.crypto);
  var enc = new TextEncoder(), dec = new TextDecoder();
  var RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
  var ALG = 'RSA-OAEP-4096-SHA256+AES-256-GCM';
  var AAD = 'bridgehead-voicemail-v1|';

  function b64(buf) { var u = new Uint8Array(buf), s = '', i, CH = 0x8000; for (i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH)); return btoa(s); }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function fingerprint(jwk) {
    return C.subtle.digest('SHA-256', enc.encode(jwk.n + '.' + jwk.e)).then(function (h) { return b64(h).replace(/[^A-Za-z0-9]/g, '').slice(0, 16); });
  }
  function importPublic(jwk) {
    if (typeof jwk === 'string') jwk = JSON.parse(jwk);
    if (!jwk || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) return Promise.reject(new Error('bad key'));
    var clean = { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RSA-OAEP-256', ext: true, key_ops: ['wrapKey'] };
    return Promise.all([C.subtle.importKey('jwk', clean, RSA, false, ['wrapKey']), fingerprint(clean)]).then(function (x) { return { key: x[0], kid: x[1] }; });
  }
  /* payload: plain object (audio inside as base64). Returns the locked file as a string. */
  function lock(payload, pub) {
    var iv = C.getRandomValues(new Uint8Array(12)), k;
    return C.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']).then(function (key) {
      k = key;
      return C.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode(AAD + pub.kid) }, k, enc.encode(JSON.stringify(payload)));
    }).then(function (ct) {
      return C.subtle.wrapKey('raw', k, pub.key, RSA).then(function (wk) {
        return JSON.stringify({ v: 1, type: 'voicemail', alg: ALG, kid: pub.kid, wk: b64(wk), iv: b64(iv), ct: b64(ct) });
      });
    });
  }
  /* priv: an RSA-OAEP private CryptoKey with unwrapKey. */
  function unlock(str, priv) {
    var f = typeof str === 'string' ? JSON.parse(str) : str;
    if (!f || f.v !== 1 || f.alg !== ALG || f.type !== 'voicemail') return Promise.reject(new Error('not a voicemail'));
    return C.subtle.unwrapKey('raw', unb64(f.wk), priv, RSA, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
      .then(function (k) { return C.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv), additionalData: enc.encode(AAD + f.kid) }, k, unb64(f.ct)); })
      .then(function (pt) { return JSON.parse(dec.decode(pt)); });
  }
  /* For practice mode and tests: a throwaway key pair. */
  function practiceKeys() {
    return C.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['wrapKey', 'unwrapKey'])
      .then(function (kp) { return C.subtle.exportKey('jwk', kp.publicKey).then(function (j) { return importPublic(j).then(function (p) { return { pub: p, priv: kp.privateKey, jwk: j }; }); }); });
  }
  function blobToB64(blob) { return blob.arrayBuffer().then(b64); }

  var api = { ALG: ALG, b64: b64, unb64: unb64, fingerprint: fingerprint, importPublic: importPublic, lock: lock, unlock: unlock, practiceKeys: practiceKeys, blobToB64: blobToB64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BHLock = api;
})(typeof window !== 'undefined' ? window : globalThis);
