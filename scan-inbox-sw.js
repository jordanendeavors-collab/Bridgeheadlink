/* Bridgehead Scan Inbox offline helper. Scope: /scan-inbox only. Keeps the page and icons on
   the device so the inbox opens with no signal (to open a locked file saved on the device).
   Scan lists, scans, keys and anything from the portal script are never cached here. */
var CACHE = 'bh-scan-inbox-v1';
var SHELL = ['/scan-inbox', '/scan-inbox.webmanifest', '/scan-inbox-icon-192.png', '/scan-inbox-icon-512.png', '/scan-inbox-apple-touch-icon.png', '/favicon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('bh-scan-inbox-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  var key = u.pathname === '/scan-inbox' || u.pathname === '/scan-inbox.html' ? '/scan-inbox' : u.pathname;
  if (SHELL.indexOf(key) < 0) return;
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && r.ok && r.type === 'basic') { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return r;
  }).catch(function () { return caches.match(key); }));
});
