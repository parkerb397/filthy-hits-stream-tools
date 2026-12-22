/* Offline shell: the app opens even on bad Wi-Fi. Card prices always come live from the network.
 * Network first for the app's own files, so every update shows up on the next launch by itself. */
var CACHE = 'fh-tools-4.3.0';
var LIBS = 'fh-libs-v2';   // the text reader's files from the CDN: versioned URLs, so they never need re-downloading
var SHELL = ['./', './index.html', './styles.css', './app.js', './lib/card-core.js', './lib/art-hash.js', './lib/selling-points.js', './lib/fun-facts.js',
  './tools/scanner.js', './lib/zxing/zxing-reader.js', './lib/zxing/zxing_reader.wasm', './data/cards.json', './data/art.bin', './data/dex.json', './data/ja-sets-en.json', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png'];
var LIB_HOSTS = /^(cdn\.jsdelivr\.net|tessdata\.projectnaptha\.com)$/;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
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
        // Ask with CORS so the status is readable: an error page is never kept.
        return hit || fetch(e.request.url, { mode: 'cors', credentials: 'omit' }).then(function (r) { if (r.ok) c.put(e.request, r.clone()); return r; });
      });
    }));
    return;
  }
  if (url.origin !== location.origin) return; // card API and prices: straight to the network
  if (url.pathname.slice(-12) === 'version.json') return; // always live
  if (url.pathname.indexOf('/wheel/') !== -1) return; // the OBS wheel is not part of the phone app
  var live = function () {
    return fetch(e.request, { cache: 'no-cache' }).then(function (r) {
      if (r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
      return r;
    });
  };
  var cached = function () { return caches.open(CACHE).then(function (c) { return c.match(e.request, { ignoreSearch: true }); }); };
  // Big files only change with a new version (new CACHE name), so the phone's copy is served at once.
  if (/\/(data|lib\/zxing)\//.test(url.pathname)) {
    e.respondWith(cached().then(function (hit) { return hit || live(); }));
    return;
  }
  // Everything else: network first, but a silent network only gets 3 seconds before the saved copy is used.
  var net = live();
  e.respondWith(new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { cached().then(function (hit) { if (hit) resolve(hit); }); }, 3000);
    net.then(function (r) { clearTimeout(timer); resolve(r); })
      .catch(function (err) { clearTimeout(timer); cached().then(function (hit) { if (hit) resolve(hit); else reject(err); }); });
  }));
});
