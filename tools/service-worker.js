const contentCache = 'stvorhy-content-v1'
const files = new Set(assets)
const content = new Map()
for (const path of assets) {
  if (path.startsWith('/assets/')) content.set(path, new URL(path, location.origin).href)
  else if (resources[path]) content.set(path, new URL(path + '?v=' + resources[path], location.origin).href)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      const shared = await caches.open(contentCache)
      const added = []
      try {
        const reload = (url) => new Request(url, { cache: 'reload' })
        const shell = assets.filter((path) => !content.has(path))
        for (let i = 0; i < shell.length; i += 12) await cache.addAll(shell.slice(i, i + 12).map(reload))
        // Inspect keys only. Never read an unchanged model into the worker.
        const stored = new Set((await shared.keys()).map((request) => request.url))
        const missing = [...content.values()].filter((url) => !stored.has(url))
        for (let i = 0; i < missing.length; i += 12) {
          const batch = missing.slice(i, i + 12)
          await shared.addAll(batch.map(reload))
          added.push(...batch)
        }
      } catch (e) {
        await caches.delete(version)
        await Promise.all(added.map((url) => shared.delete(url)))
        throw e
      }
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('stvorhy-') && key !== version && key !== contentCache) await caches.delete(key)
      // Activation waits for the previous version's last client to close.
      const shared = await caches.open(contentCache)
      const keep = new Set(content.values())
      for (const request of await shared.keys()) {
        if (!keep.has(request.url)) await shared.delete(request)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  const file = url.pathname === '/' ? '/index.html' : url.pathname
  if (event.request.method !== 'GET' || url.origin !== location.origin || !files.has(file)) return
  event.respondWith(
    (async () => {
      const resource = content.get(file)
      const cached = await caches.match(resource ?? file, { cacheName: resource ? contentCache : version })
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

// Only inspect our own version. The client needs to distinguish a missing
// resource from one that the normal online fetch handler could refill.
self.addEventListener('message', (event) => {
  if (event.data !== 'stvorhy-lesson-check' || !event.ports[0]) return
  const port = event.ports[0]
  event.waitUntil(
    (async () => {
      const shell = await caches.open(version)
      const shared = await caches.open(contentCache)
      const keys = new Set((await shared.keys()).map((r) => r.url))
      const files = assets.filter((path) => content.has(path) && !keys.has(content.get(path)))
      for (const path of assets.filter((path) => !content.has(path))) {
        if (!(await shell.match(path))) files.push(path)
      }
      const models = assets.filter(
        (path) => path.startsWith('/models/') && path.endsWith('.onnx') && !files.includes(path),
      )
      port.postMessage({ version, files, models, entryFiles })
    })().catch(() => port.postMessage(null)),
  )
})
