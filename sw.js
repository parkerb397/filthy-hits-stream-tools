/* Offline shell: the app opens even on bad Wi-Fi. Card prices always come live from the network. */
var CACHE = 'fh-tools-1.0.0';
var SHELL = ['./', './index.html', './styles.css', './app.js', './lib/card-core.js', './lib/giveaway-core.js',
  './tools/scanner.js', './tools/wheel.js', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // API + reader files: straight to the network
  // Network first so updates land immediately; fall back to cache when offline.
  e.respondWith(fetch(e.request).then(function (r) {
    var copy = r.clone();
    caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return r;
  }).catch(function () { return caches.match(e.request); }));
});
