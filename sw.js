// Offline-Betrieb: sofort aus dem Cache, im Hintergrund aktualisieren.
// Neue Inhalte erscheinen daher beim zweiten Öffnen mit Internet.
const CACHE = 'tagalog-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/theme.js', 'js/app.js', 'js/audio.js', 'js/backup.js', 'js/db.js', 'js/exercises.js', 'js/session.js',
  'js/speech.js', 'js/srs.js', 'js/state.js', 'js/text.js', 'js/ui.js',
  'content/items.json', 'content/scenes.json', 'content/minimal-pairs.json', 'content/respect.json',
  'assets/icons/icon.svg', 'assets/icons/icon-180.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png'];

/** Alle Bilder, die in einer Inhaltsdatei vorkommen, mit in den Cache legen. */
async function cacheImages(cache, response) {
  const paths = new Set((await response.text()).match(/(?<=")assets\/[^"]+\.(svg|png|jpe?g|webp|gif|avif)(?=")/gi) || []);
  await Promise.all([...paths].map(async (p) => {
    if (await cache.match(p)) return;
    try { const r = await fetch(p); if (r.ok) await cache.put(p, r); } catch { /* fehlendes Bild blockiert nichts */ }
  }));
}

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
  for (const f of SHELL.filter((u) => u.startsWith('content/'))) await cacheImages(cache, await cache.match(f));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('tagalog-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === 'navigate' ? 'index.html' : e.request;
    const hit = await cache.match(key, { ignoreSearch: true });
    const update = fetch(e.request.mode === 'navigate' ? 'index.html' : url.href, { cache: 'no-cache' }).then(async (r) => {
      if (r.ok) {
        await cache.put(key, r.clone());
        if (url.pathname.includes('/content/')) await cacheImages(cache, r.clone());
      }
      return r;
    });
    if (hit) { e.waitUntil(update.catch(() => {})); return hit; }
    return update;
  })());
});
