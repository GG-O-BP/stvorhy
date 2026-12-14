import { createNgan } from '@wrinh/ngan'
import { acoustic } from './acoustics.ts'
const engine = fetch('/runtime/ngan.wasm')
  .then((wasmSource) => createNgan({ wasmSource }))
  .catch(async () => {
    const path = '/runtime/praat/js/praat-wasm.mjs'
    const { createPraatWasm } = (await import(/* @vite-ignore */ path)) as typeof import('praat-wasm')
    return createPraatWasm('/runtime/praat/dist/praat.wasm')
  })
self.onmessage = async ({ data }) => {
  try {
    const instance = await engine
    const results = data.parts.map((part: { wave: Float32Array; hz: number } | null) =>
      part ? acoustic(part.wave, part.wave.length / 2, part.hz, data.n, instance) : null,
    )
    self.postMessage({ results, time: data.time, revision: data.revision })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
