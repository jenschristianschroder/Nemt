// Never store a document, Next.js payload or API response. A new launch must
// validate the HttpOnly session on the server before any household data is read.
const name = 'nemt-v5'
// Push payloads contain an opaque job ID. Never cache the notification
// details or accept an arbitrary navigation URL from an incoming message.
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let message, job
      try {
        job = event.data.json().job
        if (/^[a-f0-9-]{36}$/.test(job)) {
          const response = await fetch('/api/push?job=' + job, {
            cache: 'no-store',
            credentials: 'same-origin',
            signal: AbortSignal.timeout(4500),
          })
          if (response.ok) message = await response.json()
        }
      } catch {}
      // User-visible push must always display, even offline or after a switch.
      const day = message?.day
      const url = /^\d{4}-\d{2}-\d{2}$/.test(day)
        ? message.shopping
          ? '/?indkoeb=' + day + '&til=' + day
          : '/?middag=' + day
        : '/'
      await self.registration.showNotification(message?.title || 'Nemt', {
        body: message?.body || 'Åbn Nemt for at se din aktuelle madplan.',
        icon: '/icon-192.png',
        tag: 'nemt-' + job,
        lang: 'da',
        data: { url },
      })
    })(),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const url = new URL(event.notification.data?.url || '/', self.location.origin)
      if (url.origin !== self.location.origin || url.pathname !== '/') return
      const windows = await self.clients.matchAll({ type: 'window' })
      if (windows.length) {
        const target = await windows[0].navigate(url.href)
        if (target) return target.focus()
      }
      return self.clients.openWindow(url.href)
    })(),
  )
})
self.addEventListener('message', (event) => {
  if (event.data === 'clear-notifications')
    event.waitUntil(self.registration.getNotifications().then((list) => list.forEach((n) => n.close())))
})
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
      ...['nemt-v1', 'nemt-v2', 'nemt-v3', 'nemt-v4'].map((key) => caches.delete(key)),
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
