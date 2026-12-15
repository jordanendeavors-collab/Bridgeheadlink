/* Bridgehead Scan offline helper. Scope: /scan only. Keeps the page, its icons and the
   text reader on the phone so Scan opens with no signal. Pictures, locked files and keys are
   never put in this cache; sending still needs signal. */
var CACHE = 'bh-scan-v2';
var SHELL = ['/scan', '/scan.webmanifest', '/scan-icon-192.png', '/scan-icon-512.png', '/scan-apple-touch-icon.png', '/scan-maskable-192.png', '/scan-maskable-512.png', '/scan-favicon.svg', '/scan-favicon-32.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('bh-scan-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  var p = u.pathname;
  if (p.indexOf('/scan-kit/') === 0) {
    // text reader files are large and versioned: keep the first copy, fetch once
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(p).then(function (hit) {
        return hit || fetch(e.request).then(function (r) { if (r && r.ok && r.type === 'basic') c.put(p, r.clone()); return r; });
      });
    }));
    return;
  }
  var key = p === '/scan' || p === '/scan.html' ? '/scan' : p;
  if (SHELL.indexOf(key) < 0) return;
  // network first so updates land; cached copy when offline
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && r.ok && r.type === 'basic') { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return r;
  }).catch(function () { return caches.match(key); }));
});
