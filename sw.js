/* مكتب الشغل — service worker: شبكة أولاً للتحديثات، كاش للأوفلاين */
var CACHE = 'office3d-v2';
var SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg',
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var sameOrigin = url.origin === self.location.origin;

  // المهام: شبكة أولاً دايماً عشان الملف يتحدّث
  if (url.pathname.indexOf('tasks.json') >= 0) {
    e.respondWith(fetch(req).then(function (r) {
      var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, cp); });
      return r;
    }).catch(function () { return caches.match(req); }));
    return;
  }
  // مكتبة three من CDN: كاش أولاً (مش بتتغير)
  if (!sameOrigin) {
    e.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (r) {
        var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, cp); });
        return r;
      }).catch(function () { return hit; });
    }));
    return;
  }
  // باقي الملفات: شبكة أولاً، ولو مفيش نت نرجّع الكاش
  e.respondWith(fetch(req).then(function (r) {
    var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, cp); });
    return r;
  }).catch(function () {
    return caches.match(req).then(function (hit) { return hit || caches.match('./index.html'); });
  }));
});
