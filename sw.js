/* Offline shell: the app opens even on bad Wi-Fi. Card prices always come live from the network.
 * Network first for the app's own files, so every update shows up on the next launch by itself. */
var CACHE = 'fh-tools-4.1.0';
var LIBS = 'fh-libs-v1';   // the text reader's files from the CDN: versioned URLs, so they never need re-downloading
var SHELL = ['./', './index.html', './styles.css', './app.js', './lib/card-core.js', './lib/art-hash.js', './lib/selling-points.js', './lib/fun-facts.js',
  './tools/scanner.js', './lib/zxing/zxing-reader.js', './lib/zxing/zxing_reader.wasm', './data/cards.json', './data/art.bin', './data/dex.json', './data/ja-sets-en.json', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png'];
var LIB_HOSTS = /^(cdn\.jsdelivr\.net|tessdata\.projectnaptha\.com)$/;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== LIBS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  // v3.9: the OCR reader (tesseract.js script, worker, core, language data) is cached after first use,
  // so the scanner still starts on flaky Wi-Fi. Cache first: these URLs are pinned to a version.
  if (LIB_HOSTS.test(url.hostname)) {
    e.respondWith(caches.open(LIBS).then(function (c) {
      return c.match(e.request, { ignoreVary: true }).then(function (hit) {
        return hit || fetch(e.request).then(function (r) { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; });
      });
    }));
    return;
  }
  if (url.origin !== location.origin) return; // card API and prices: straight to the network
  if (url.pathname.slice(-12) === 'version.json') return; // always live
  if (url.pathname.indexOf('/wheel/') !== -1) return; // the OBS wheel is not part of the phone app
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (r) {
    if (r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
    return r;
  }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
