// SPDX-License-Identifier: MPL-2.0
// For GPLv3 builds see public/NOTICE.txt and MPL 2.0 section 3.3.
import { vowelPath, type VowelInput } from './vowels.ts'
import { vowelPaths } from './vowelPool.ts'
import { compileNganWasmModule, createNgan } from '@wrinh/ngan'
import { acoustic, VoiceWindow } from './acoustics.ts'
const windows: VoiceWindow[] = []
const compiled = fetch('/runtime/ngan.wasm').then(compileNganWasmModule)
const engine = compiled
  .then((wasmSource) => createNgan({ wasmSource }))
  .catch(async () => {
    const path = '/runtime/praat/js/praat-wasm.mjs'
    const { createPraatWasm } = (await import(/* @vite-ignore */ path)) as typeof import('praat-wasm')
    return createPraatWasm('/runtime/praat/dist/praat.wasm')
  })
self.onmessage = async ({ data }) => {
  try {
    const instance = await engine
    if (data.compare || data.variants) {
      if (!('analyzeVoiceReport' in instance)) throw Error('Ngan')
      const { compareReports, variantFormants } = await import('../coach/next/comparison.ts')
      if (data.variants) {
        const { samples, ceiling, window } = data.variants
        self.postMessage({ result: variantFormants(instance, samples, ceiling, window) })
      } else {
        const path = '/runtime/praat/js/praat-wasm.mjs'
        const { createPraatWasm } = (await import(/* @vite-ignore */ path)) as typeof import('praat-wasm')
        const p = await createPraatWasm('/runtime/praat/dist/praat.wasm')
        try {
          self.postMessage({ result: compareReports(instance, p, data.compare.samples, data.compare.frames) })
        } finally {
          p.destroy()
        }
      }
      return
    }
    if (data.micro) {
      const { micro } = await import('../coach/tools/research.ts')
      let reason: string | undefined
      self.postMessage({
        report:
          'analyzeVoiceReport' in instance
            ? micro(instance, data.micro.samples, data.micro.frames, (why) => {
                reason = why
              })
            : undefined,
        reason,
      })
      return
    }
    if (data.vowels) {
      self.postMessage({
        paths:
          'analyzeFormants' in instance
            ? await vowelPaths(instance, await compiled, data.vowels)
            : data.vowels.map((input: VowelInput | null) => (input ? vowelPath(instance, input) : [])),
        engine: 'analyzeFormants' in instance ? 'Ngan' : 'Praat',
      })
      return
    }
    const transfer: ArrayBuffer[] = []
    const results = data.parts.map((part: { wave: Float32Array; hz: number } | null, i: number) => {
      if (!part) return null
      const result = acoustic(
        part.wave,
        part.wave.length / 2,
        part.hz,
        data.n,
        instance,
        (windows[i] ??= new VoiceWindow()),
      )
      transfer.push(result.bins.buffer)
      return result
    })
    self.postMessage({ results, time: data.time, revision: data.revision }, { transfer })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
