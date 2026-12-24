import type { NganEngine } from '@wrinh/ngan'
import { SR } from './core.ts'
import { deviceLanes } from './capacity.ts'
import { activeCandidate, ceilings, consensus, vowelPath, type VowelInput } from './vowels.ts'

// One idle pool per expert worker. Lease the entire set until both tracks
// finish, so overlapping messages never overwrite another request's handlers.
let idle: Worker[] = []
let expiry: ReturnType<typeof setTimeout> | undefined
function dispose(workers: Worker[]) {
  for (const worker of workers.splice(0)) worker.terminate()
}

// Partition ceilings, never the waveform. Each worker sees the same time
// lattice and boundary samples even when the resampling ratio is fractional.
function dispatch(worker: Worker, module: WebAssembly.Module, samples: Float32Array, next: Int32Array) {
  return new Promise<{ index: number; values: Float64Array }[]>((resolve, reject) => {
    worker.onmessage = ({ data }) => (Array.isArray(data) ? resolve(data) : reject(Error('Burg')))
    worker.onerror = worker.onmessageerror = () => reject(Error('Burg worker'))
    worker.postMessage({ module, samples, next })
  })
}
export async function vowelPaths(
  engine: NganEngine,
  module: WebAssembly.Module,
  inputs: (VowelInput | null)[],
) {
  clearTimeout(expiry)
  const workers = idle
  idle = []
  const lanes = deviceLanes()
  while (workers.length > lanes - 1) workers.pop()!.terminate()
  const results = []
  try {
    for (const input of inputs) {
      if (!input || !input.frames.length || input.samples.length < 0.12 * SR) {
        results.push([])
        continue
      }
      if (lanes < 2 || input.samples.length < SR || typeof Worker === 'undefined') {
        results.push(vowelPath(engine, input))
        continue
      }
      try {
        while (workers.length < lanes - 1)
          workers.push(new Worker(new URL('./burg.worker.ts', import.meta.url), { type: 'module' }))
        const shared = new SharedArrayBuffer(input.samples.byteLength + 4)
        const next = new Int32Array(shared, 0, 1)
        const samples = new Float32Array(shared, 4)
        samples.set(input.samples)
        const sets = new Array<ReturnType<typeof activeCandidate>>(ceilings.length)
        const [others] = await Promise.all([
          Promise.all(workers.map((worker) => dispatch(worker, module, samples, next))),
          Promise.resolve().then(() => {
            engine.writeSamples(input.samples)
            while (true) {
              const index = Atomics.add(next, 0, 1)
              if (index >= ceilings.length) break
              sets[index] = activeCandidate(engine, ceilings[index])
            }
          }),
        ])
        for (const tracks of others)
          for (const { index, values: v } of tracks) {
            sets[index] = Array.from({ length: v.length / 3 }, (_, k) => ({
              t: v[3 * k],
              f1: v[3 * k + 1],
              f2: v[3 * k + 2],
            }))
          }
        if (sets.filter(Boolean).length !== ceilings.length) throw Error('Burg')
        results.push(consensus(sets, input.frames, input.start, input.gate))
      } catch {
        // No partial vote if a nested worker or shared buffer is unavailable.
        dispose(workers)
        results.push(vowelPath(engine, input))
      }
    }
    return results
  } finally {
    if (idle.length) dispose(workers)
    else if (workers.length) {
      for (const worker of workers) worker.onmessage = worker.onerror = worker.onmessageerror = null
      idle = workers
      expiry = setTimeout(() => dispose(workers), 8000)
    }
  }
}
