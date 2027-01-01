/* TELCOMFORT PWA — faqat ilova qobig‘i keshlanadi; Supabase ma’lumotlari keshga olinmaydi. */
const CACHE_NAME = 'telcomfort-pwa-v13';
const APP_ROOT = new URL('./', self.registration.scope);
const APP_SHELL = [
  APP_ROOT.href,
  new URL('manifest.webmanifest', APP_ROOT).href,
  new URL('telcomfort-ai-polish.css', APP_ROOT).href,
  new URL('data/phone-specs.json', APP_ROOT).href
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Bitta yordamchi fayl vaqtincha yuklanmasa ham Service Worker o‘rnatilishi to‘xtab qolmasin.
    await Promise.allSettled(APP_SHELL.map(url => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('telcomfort-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(new Request(request, { cache: 'no-store' }));
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(APP_ROOT.href, response.clone());
        }
        return response;
      } catch (error) {
        const cached = await caches.match(APP_ROOT.href);
        if (cached) return cached;
        return new Response('Internet aloqasi yo‘q. TELCOMFORT sahifasini internet bilan bir marta ochib oling.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (url.pathname.endsWith('/data/phone-specs.json')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(new Request(request, { cache: 'no-store' }));
        if (response && response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        const cached = await cache.match(request) || await cache.match(new URL('data/phone-specs.json', APP_ROOT).href);
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  if (APP_SHELL.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.ok) await cache.put(request, response.clone());
      return response;
    })());
  }
});