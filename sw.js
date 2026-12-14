// Bump CACHE_NAME on every release so stale precached assets are removed on activate.
const CACHE_NAME = 'entropy-vault-v3';
const ASSETS = [
    './',
    'index.html',
    'style.css',
    'app.js',
    'qr.js',
    'crypto.js',
    'stego.js',
    'wordlist.js',
    'manifest.json'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(ASSETS);
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME) {
                        return caches.delete(cacheName);
                    }
                    return Promise.resolve();
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;

    // Ignore non-GET and cross-origin requests
    if (request.method !== 'GET') {
        return;
    }

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) {
        return;
    }

    // Network-first with cache fallback; update cache on successful same-origin responses
    event.respondWith(
        fetch(request)
            .then((networkResponse) => {
                if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(request, responseToCache);
                    }).catch(() => {});
                }
                return networkResponse;
            })
            .catch(async () => {
                const cached = await caches.match(request);
                if (cached) {
                    return cached;
                }
                if (request.mode === 'navigate') {
                    const fallback = await caches.match('index.html') || await caches.match('./');
                    if (fallback) {
                        return fallback;
                    }
                }
                return new Response('Offline: requested resource is not cached.', {
                    status: 503,
                    statusText: 'Service Unavailable',
                    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
                });
            })
    );
});
