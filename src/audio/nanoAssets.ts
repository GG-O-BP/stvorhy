import packs from '../../tools/engine-packs.json' with { type: 'json' }
import { installed } from './installed.generated.ts'

export type Nano = 'nano-light' | 'nano-pro'
const cacheName = 'nanomaestro-rt-v1'
const assets = (id: Nano) =>
  Object.entries(packs[id].files).map(([name, hash]) => ({
    name,
    hash,
    path: '/runtime/engines/' + id + '/' + name,
    url: packs[id].url + name,
  }))

export async function hasNano(id: Nano) {
  if (installed.has(id)) return true
  if (!globalThis.caches) return false
  const cache = await caches.open(cacheName)
  const keys = new Set((await cache.keys()).map((r) => r.url))
  return assets(id).every(({ url }) => keys.has(url))
}

async function checked(response: Response | undefined, expected: string) {
  if (!response?.ok) throw Error('Missing NanoMaestro model')
  const bytes = await response.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== expected)
    throw Error('Invalid NanoMaestro model')
  return bytes
}

// Only the explicit model installation button contacts the publisher. The
// inference worker below never refills the cache or requests remote assets.
export async function installNano(id: Nano, signal: AbortSignal) {
  const cache = await caches.open(cacheName)
  const files = assets(id)
  const data = await Promise.all(
    files.map(async ({ url, hash }) =>
      checked(await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }), hash),
    ),
  )
  signal.throwIfAborted()
  await Promise.all(files.map(({ url }, i) => cache.put(url, new Response(data[i]))))
}

export async function removeNano(id: Nano) {
  const cache = await caches.open(cacheName)
  await Promise.all(assets(id).map(({ url }) => cache.delete(url)))
}

export async function loadNano(id: Nano) {
  const cache = installed.has(id) ? undefined : await caches.open(cacheName)
  const files = assets(id)
  const read = async (extension: string) => {
    const file = files.find(({ name }) => name.endsWith(extension))!
    return checked(await (cache ? cache.match(file.url) : fetch(file.path)), file.hash)
  }
  const [model, vocab] = await Promise.all([read('.onnx'), read('.json')])
  return {
    model: new Uint8Array(model),
    tokens: JSON.parse(new TextDecoder().decode(vocab)).stoi as Record<string, number>,
  }
}
