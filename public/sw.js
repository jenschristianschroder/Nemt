// Never store a document, Next.js payload or API response. A new launch must
// validate the HttpOnly session on the server before any household data is read.
const name = 'nemt-v4'
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      await cache.addAll(['/offline.html', '/mark.svg'])
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      ...['nemt-v1', 'nemt-v2', 'nemt-v3'].map((key) => caches.delete(key)),
    ]),
  )
})
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (
    url.origin !== location.origin ||
    request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    request.headers.has('RSC')
  )
    return
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(async () =>
        (await caches.open(name)).match('/offline.html'),
      ),
    )
    return
  }
  if (
    request.destination !== 'image' ||
    !(url.pathname.startsWith('/food/') || url.pathname === '/mark.svg')
  )
    return
  event.respondWith(
    (async () => {
      const cache = await caches.open(name)
      const match = await cache.match(request)
      if (match) return match
      const result = await fetch(request)
      if (result.ok) await cache.put(request, result.clone())
      return result
    })(),
  )
})
