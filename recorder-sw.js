/* Bridgehead Recorder offline helper. Scope: /recorder only. Keeps the page and the kit
   on the phone so the recorder opens with no signal. Recordings themselves live in IndexedDB,
   never in this cache. Get words keeps its speech engine in a separate store, bh-words-m2. */
var CACHE = 'bh-recorder-v5';
var FILES = ['/recorder', '/recorder-kit/bh-recorder.js', '/recorder.webmanifest', '/recorder-icon-192.png', '/recorder-icon-512.png', '/recorder-apple-touch-icon.png', '/recorder-maskable-192.png', '/recorder-maskable-512.png', '/recorder-favicon.svg', '/recorder-favicon-32.png', '/recorder-kit/words/bh-words.js', '/recorder-kit/bh-train.js'];
// Kept once used, not downloaded up front: the Get words engine starter. The engine and
// model themselves are kept by the engine in its own browser store (bh-words-m2).
var LATER = ['/recorder-kit/words/words-worker.js'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('bh-recorder-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  var key = u.pathname === '/recorder' || u.pathname === '/recorder.html' ? '/recorder' : u.pathname;
  if (FILES.indexOf(key) < 0 && LATER.indexOf(key) < 0) return;
  // network first so updates land; cache when offline
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return r;
  }).catch(function () { return caches.match(key); }));
});
