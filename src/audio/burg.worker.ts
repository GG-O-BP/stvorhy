import { createNgan, type NganEngine } from '@wrinh/ngan'
import { activeCandidate, ceilings } from './vowels.ts'
let engine: NganEngine | undefined
self.onmessage = async ({ data }) => {
  try {
    engine ??= await createNgan({ wasmSource: data.module })
    const tracks: { index: number; values: Float64Array }[] = []
    // Claim work only when ready. The parent or faster workers can cover
    // more ceilings while a cold or throttled worker is still starting.
    while (true) {
      const index = Atomics.add(data.next as Int32Array, 0, 1)
      if (index >= ceilings.length) break
      if (!tracks.length) engine.writeSamples(data.samples)
      const points = activeCandidate(engine, ceilings[index])
      // Preserve doubles and missing formants. Only these three columns
      // enter consensus, so avoid cloning five sets of poles and bandwidths.
      const values = new Float64Array(3 * points.length)
      for (let i = 0; i < points.length; i++) {
        values[3 * i] = points[i].t
        values[3 * i + 1] = points[i].f1
        values[3 * i + 2] = points[i].f2
      }
      tracks.push({ index, values })
    }
    self.postMessage(tracks, { transfer: tracks.map(({ values }) => values.buffer) })
  } catch {
    self.postMessage(null)
  }
}
