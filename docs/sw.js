// Service Worker: «Мой План» — сборка mxwvttk9
const CACHE = 'myplan-mxwvttk9';
const ASSETS = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './icon-180.png', './icon-192.png', './icon-512.png',
  './js/env.js', './js/utils.js', './js/nlp.js', './js/store.js', './js/ui.js',
  './js/sync.js', './js/dashboard.js', './js/tasks.js', './js/goals.js',
  './js/habits.js', './js/stats.js', './js/settings.js', './js/app.js', './js/pwa.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !k.startsWith('myplan-')).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // GitHub API — всегда сеть, не кэшируем
  if (url.hostname === 'api.github.com') return;
  if (e.request.method !== 'GET') return;
  // сеть прежде всего: свежие файлы при наличии сети, кэш — офлайн
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && url.origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() =>
      caches.match(e.request, { ignoreSearch: true })
        .then(hit => hit || caches.match('./index.html'))
    )
  );
});
