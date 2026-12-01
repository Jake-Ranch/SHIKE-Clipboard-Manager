/* 拾刻 service worker：只做静态缓存，离线也能打开 */
var CACHE = 'shike-v1';
var ASSETS = ['./', './index.html', './styles.css', './core.js', './app.js', './tests.js', './manifest.json',
  './memes/01.png', './memes/02.png', './memes/03.png', './memes/04.png', './memes/05.png', './memes/06.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS).catch(function () { }); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(function (hit) {
    return hit || fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); }).catch(function () { });
      return res;
    }).catch(function () { return caches.match('./index.html'); });
  }));
});
