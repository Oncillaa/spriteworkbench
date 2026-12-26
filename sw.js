'use strict';

// Scope is tied to this directory; never cache uploads, Blob URLs, downloads, or other apps.
const root = new URL(self.registration.scope);
const cachePrefix = `spriteworkbench / ${root.href} / `;
const cacheName = `${cachePrefix}v2-night-lab`;
const urls = new Set([
  'index.html', 'style.css','assets/rainline-hero.jpg','assets/rainline-loop.webp', 'app.mjs', 'core.mjs', 'demo.mjs', 'locale.mjs',
  'manifest.webmanifest', 'assets/icon.svg', 'assets/install-192.png', 'assets/install-512.png',
].map(path => new URL(path, root).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...urls].map(url => new Request(url, {cache:'reload', credentials:'same-origin'})));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(cachePrefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const key = request.url === root.href ? new URL('index.html',root).href : request.url;
  if (!urls.has(key)) return;
  event.respondWith((async () => {
    try {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch { /* Browser storage disabled. Use normal network behavior. */ }
    return fetch(request);
  })());
});
