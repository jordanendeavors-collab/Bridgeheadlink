/* Bridgehead Scan Inbox offline helper. Scope: /scan-inbox only. Keeps the page and icons on
   the device so the inbox opens with no signal (to open a locked file saved on the device).
   Scan lists and keys are never cached here. On Android, a locked scan shared to the installed app
   is held (still locked) until the inbox opens it, then removed. */
var CACHE = 'bh-scan-inbox-v2';
var SHARED = 'bh-scan-inbox-shared', SHARED_KEY = '/scan-inbox/shared-file';
var SHELL = ['/scan-inbox', '/scan-inbox.webmanifest', '/scan-inbox-icon-192.png', '/scan-inbox-icon-512.png', '/scan-inbox-apple-touch-icon.png', '/favicon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('bh-scan-inbox-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname === '/scan-inbox') {
    // share target: keep the shared locked file on this phone, then open the inbox
    e.respondWith(e.request.formData().then(function (fd) {
      var f = fd.get('file');
      if (!f || typeof f === 'string' || f.size > 25 * 1024 * 1024) return null;
      return caches.open(SHARED).then(function (c) { return c.put(SHARED_KEY, new Response(f, { headers: { 'Content-Type': 'text/plain' } })); });
    }).catch(function () {}).then(function () { return Response.redirect(location.origin + '/scan-inbox?shared=1', 303); }));
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  var key = u.pathname === '/scan-inbox' || u.pathname === '/scan-inbox.html' ? '/scan-inbox' : u.pathname;
  if (SHELL.indexOf(key) < 0) return;
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && r.ok && r.type === 'basic') { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return r;
  }).catch(function () { return caches.match(key); }));
});
