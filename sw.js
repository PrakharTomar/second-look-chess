// Second Look: lets the website work offline and install like an app. Code is fetched fresh when there is a
// connection; the engine, fonts and data come from the cache. License: GPL-3.0-or-later.
const V = 'second-look-2.0.0';
const SHELL = ['./', 'index.html', 'app.js', 'coach.js', 'engine.js', 'icons.js', 'importer.js', 'library.js', 'pieces.js', 'pieces-classic.js', 'pieces-studio.js', 'pipeline.js', 'review.js', 'settings.js', 'sound.js', 'updater.js', 'lib/chess.js',
  'app/insights.js', 'app/online.js', 'app/puzzles.js', 'app/report.js', 'app/router.js', 'app/share-card.js', 'app/story.js', 'app/sync.js', 'app/ui.js', 'app/views/dashboard.js', 'app/views/library.js', 'app/views/online.js', 'app/views/profile.js', 'app/views/stats.js',
  'styles/tokens.css', 'styles/base.css', 'styles/layout.css', 'styles/components.css', 'styles/board.css', 'styles/views.css', 'styles/studio.css', 'manifest.webmanifest',
  'fonts/inter-latin-400-normal.woff2', 'fonts/inter-latin-500-normal.woff2', 'fonts/inter-latin-600-normal.woff2', 'fonts/outfit-latin-600-normal.woff2', 'fonts/outfit-latin-700-normal.woff2', 'data/openings.json', 'data/samples.json', 'engine/stockfish.js', 'engine/stockfish.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k.startsWith('second-look')).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const keep = async r => { if (r.ok && r.status === 200) (await caches.open(V)).put(e.request, r.clone()); return r; };
  const cached = () => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined));
  if (/\/(engine|fonts|data|icons)\//.test(u.pathname)) { e.respondWith(cached().then(r => r || fetch(e.request).then(keep))); return; }
  e.respondWith((async () => {
    const net = fetch(e.request).then(keep);
    const slow = new Promise(r => setTimeout(r, 3500)).then(cached).then(r => r || net);
    try { return await Promise.race([net, slow]); } catch { return (await cached()) || Response.error(); }
  })());
});
