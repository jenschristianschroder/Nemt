const name = 'nemt-v3'
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(name)
      await c.addAll([
        '/',
        '/mark.svg',
        '/food/ai.svg',
        '/app.webmanifest',
        '/icon-192.png',
        ...Array.from({ length: 102 }, (_, i) => '/food/' + i + '.webp'),
      ])
      const html = await (await c.match('/')).text()
      const urls = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((v) =>
        v[1].replaceAll('&amp;', '&'),
      )
      await c.addAll([...new Set(urls)])
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(Promise.all([self.clients.claim(), caches.delete('nemt-v2')])),
)
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (
    u.origin !== location.origin ||
    e.request.method !== 'GET' ||
    u.pathname.startsWith('/api/') ||
    e.request.headers.has('RSC')
  )
    return
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.open(name).then((c) => c.match('/'))))
    return
  }
  e.respondWith(
    (async () => {
      const c = await caches.open(name),
        v = await c.match(e.request)
      if (v) return v
      const r = await fetch(e.request)
      if (r.ok) await c.put(e.request, r.clone())
      return r
    })(),
  )
})
