// SPDX-License-Identifier: MPL-2.0
// For GPLv3 builds see public/NOTICE.txt and MPL 2.0 section 3.3.
import { vowelPath, type VowelInput } from './vowels.ts'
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
    if (data.vowels) {
      self.postMessage({
        paths: data.vowels.map((input: VowelInput | null) => (input ? vowelPath(instance, input) : [])),
        engine: 'analyzeFormants' in instance ? 'Ngan' : 'Praat',
      })
      return
    }
    const transfer: ArrayBuffer[] = []
    const results = data.parts.map((part: { wave: Float32Array; hz: number } | null) => {
      if (!part) return null
      const result = acoustic(part.wave, part.wave.length / 2, part.hz, data.n, instance)
      transfer.push(result.bins.buffer)
      return result
    })
    self.postMessage({ results, time: data.time, revision: data.revision }, { transfer })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
