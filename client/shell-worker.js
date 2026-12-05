const prefix = 'spectov-shell-';
const cacheName = prefix + version;
const assets = new Set(manifest.map(([path]) => path));

self.addEventListener('install', event => {
  // addAll commits as a batch. Integrity binds every response to this build.
  event.waitUntil(caches.open(cacheName).then(async cache => {
    try {
      await cache.addAll(manifest.map(([path, integrity]) =>
        new Request(new URL(path, self.location.origin), {
          cache: 'no-store', credentials: 'omit', redirect: 'error', integrity,
        })));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  }));
});

// Hosted server only: the page asks a waiting version to take over without waiting for old tabs to close.
self.addEventListener('message', event => { if (event.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('activate', event => {
  // Default activation waits for the old worker's clients to close.
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const entry = request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html');
  const path = entry ? '/index.html' : url.pathname;
  if (!entry && (url.search || !assets.has(path))) return;

  event.respondWith(caches.open(cacheName).then(async cache =>
    await cache.match(path) ?? fetch(request)));
});
