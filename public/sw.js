// Toolzify service worker: keeps page loads working when a connection to Cloudflare is dropped or reset.
//
// - Page loads (navigations): network first, one quick retry, then the last good copy of the app shell.
//   The shell is the same index.html for every route, so /sales/new etc. all work from it.
// - /assets/*: file names carry a content hash, so a saved copy is always correct (cache first).
// - /api/* and /cdn-cgi/* are never touched: business data always comes live from the server.
const SHELL_CACHE = 'tz-shell-v1';
const ASSET_CACHE = 'tz-assets-v1';
const KEEP = [SHELL_CACHE, ASSET_CACHE];
const SHELL_URL = '/';
const NAV_TIMEOUT_MS = 8000;
const MAX_ASSETS = 80;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((c) => c.addAll([SHELL_URL, '/icon.png']))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fetchWithTimeout(request, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  return fetch(request, { signal: ctl.signal }).finally(() => clearTimeout(timer));
}

/** Two tries: a reset connection is usually fine on the very next attempt (a new connection). */
async function fetchRetry(request, ms) {
  try {
    return await fetchWithTimeout(request, ms);
  } catch (e) {
    await sleep(300);
    return fetchWithTimeout(request, ms);
  }
}

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Toolzify</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f6f3fb;color:#27144a}
div{text-align:center;padding:2rem}button{margin-top:1rem;border:0;border-radius:14px;padding:.6rem 1.2rem;color:#fff;font-weight:600;background:linear-gradient(135deg,#27144a,#61279b 55%,#8450bd)}</style></head>
<body><div><h2>Reconnecting…</h2><p>The connection to the server dropped. Retrying automatically.</p><button onclick="location.reload()">Try now</button></div>
<script>setTimeout(function(){location.reload()},4000)</script></body></html>`;

async function handleNavigation(request) {
  try {
    const res = await fetchRetry(request, NAV_TIMEOUT_MS);
    const type = res.headers.get('content-type') || '';
    if (res.ok && type.includes('text/html')) {
      const copy = res.clone();
      caches.open(SHELL_CACHE).then((c) => c.put(SHELL_URL, copy)).catch(() => {});
    }
    return res;
  } catch (e) {
    const cached = await caches.match(SHELL_URL, { cacheName: SHELL_CACHE });
    if (cached) return cached;
    return new Response(OFFLINE_HTML, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
}

async function trimAssets(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ASSETS; i++) await cache.delete(keys[i]);
}

async function handleAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetchRetry(request, 20000);
  if (res.ok) {
    cache.put(request, res.clone()).then(() => trimAssets(cache)).catch(() => {});
  }
  return res;
}

async function handleStatic(request) {
  try {
    const res = await fetchRetry(request, 15000);
    if (res.ok) {
      const copy = res.clone();
      caches.open(SHELL_CACHE).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  } catch (e) {
    const cached = await caches.match(request, { cacheName: SHELL_CACHE });
    if (cached) return cached;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cdn-cgi/') || url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleAsset(request));
  } else if (url.pathname === '/icon.png' || url.pathname === '/logo-side.png') {
    event.respondWith(handleStatic(request));
  }
});
