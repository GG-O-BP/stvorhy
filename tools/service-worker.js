self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      try {
        for (let i = 0; i < assets.length; i += 12)
          await cache.addAll(assets.slice(i, i + 12).map((asset) => new Request(asset, { cache: 'reload' })))
      } catch (e) {
        await caches.delete(version)
        throw e
      }
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('stvorhy-') && key !== version) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  const file = url.pathname === '/' ? '/index.html' : url.pathname
  if (event.request.method !== 'GET' || url.origin !== location.origin || !assets.includes(file)) return
  event.respondWith(
    (async () => {
      const cached = await caches.match(file, { cacheName: version })
      if (!cached) return fetch(event.request)
      const request = event.request.headers.get('Range')
      if (!request || !/\.(?:wav|webm)$/.test(file)) return cached
      const data = await cached.blob()
      const range = byteRange(request, data.size)
      const headers = { 'Accept-Ranges': 'bytes', 'Content-Type': data.type }
      if (!range) return new Response(data, { headers })
      return new Response(range.status === 416 ? null : data.slice(range.start, range.end + 1), {
        status: range.status,
        headers: { ...headers, ...range.headers },
      })
    })(),
  )
})
