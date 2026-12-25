// Mochiro service worker.
//  - Hashed build files (/assets/*) never change, so they are served from cache first:
//    the second visit starts without downloading the 3D models and code again.
//  - Speed models and garage thumbnails carry their content hash in the URL
//    (?v=<hash>), so they are cache-first too — but in their own bounded
//    cache: past the entry cap the oldest models are evicted, so browsing
//    the whole garage cannot grow the cache without limit (a replaced GLB
//    is a new URL; the stale entry is evicted by newer puts).
//  - Pages are fetched from the network first, so a new release shows up at once; the
//    cached page is only used when the network is down.
//  - The API is never touched: scores, coins and sign-in always go to the server.
const CACHE = 'mochiro-v1'
const MODEL_CACHE = 'mochiro-models-v1'
const MODEL_CACHE_MAX = 28
const SHELL = '/'

/** Drops the oldest entries of the model cache past the cap (keys are in
 *  insertion order; a hit does not refresh, new puts push old models out). */
async function trimModelCache(cache) {
  const keys = await cache.keys()
  for (const key of keys.slice(0, Math.max(0, keys.length - MODEL_CACHE_MAX))) {
    await cache.delete(key)
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE && key !== MODEL_CACHE).map((key) => caches.delete(key)))
      )
      .then(() => caches.open(MODEL_CACHE).then(trimModelCache))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return

  const isModel =
    (url.pathname.startsWith('/speed/supercars/') && url.pathname.endsWith('.glb')) ||
    url.pathname.startsWith('/speed/thumbs/')
  if (isModel) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const hit = await cache.match(request)
        if (hit) return hit
        const response = await fetch(request)
        if (response.ok) {
          await cache.put(request, response.clone())
          await trimModelCache(cache)
        }
        return response
      })
    )
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(request, copy))
            }
            return response
          })
      )
    )
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.pathname === '/') {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(SHELL, copy))
          }
          return response
        })
        .catch(() => caches.match(SHELL).then((hit) => hit || Response.error()))
    )
  }
})
