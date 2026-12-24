import { gunzipSync } from 'fflate'
import { lexicon } from './reading.ts'
async function load(name: string) {
  const r = await fetch('/dictionaries/' + name + '.bin')
  if (!r.ok) throw Error(name)
  return gunzipSync(new Uint8Array(await r.arrayBuffer()))
}
self.onmessage = async (e: MessageEvent<string>) => {
  try {
    const [data, costs] = await Promise.all([load('ipadic'), load('connections')])
    const tokenize = lexicon(
      new TextDecoder().decode(data),
      new Int16Array(costs.buffer, costs.byteOffset, costs.length / 2),
    )
    self.postMessage(tokenize(e.data))
  } catch {
    self.postMessage(null)
  }
}
