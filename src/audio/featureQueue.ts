import { features, framesPerBlock, hop, normalizeFeatures } from './cfp.ts'

export const featureStride = 16 * framesPerBlock

// Each 20.48 s group shares one normalization. Process the first group
// locally. Once both models have finished a block, its storage can be
// transferred to the helper for the same position in the next group.
export function featureQueue(samples: Float32Array, parallel: boolean) {
  const frames = Math.ceil(samples.length / hop)
  // Avoid starting another worker solely for a partial final block.
  if (!parallel || frames < featureStride + framesPerBlock) return
  let enabled = true
  const waiting: ((data?: Float32Array) => void)[] = []
  const ready: Promise<Float32Array | undefined>[] = []
  let worker: Worker | undefined

  function close() {
    enabled = false
    worker?.terminate()
    worker = undefined
    for (const resolve of waiting.splice(0)) resolve()
  }

  function prepare(start: number, reuse: Float32Array) {
    if (!enabled || start >= frames) return
    try {
      if (!worker) {
        worker = new Worker(new URL('./cfp.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => waiting.shift()?.(data)
        worker.onerror = (event) => {
          event.preventDefault()
          close()
        }
        worker.onmessageerror = close
      }
      // Keep the hop grid and at least 384 samples of context on both sides.
      const pad = Math.ceil(384 / hop)
      const from = Math.max(0, start - pad)
      const first = start - from
      const count = Math.min(framesPerBlock, frames - start)
      const pcm = samples.slice(from * hop, (start + count + pad) * hop)
      ready.push(new Promise((resolve) => waiting.push(resolve)))
      worker.postMessage({ pcm, first, count, reuse }, [pcm.buffer, reuse.buffer])
    } catch {
      close()
    }
  }

  async function read(start: number) {
    const count = Math.min(featureStride, frames - start)
    if (!ready.length) return features(samples, start, count)
    const timeout = waiting.length ? setTimeout(close, 30000) : undefined
    const prepared = await Promise.all(ready.splice(0))
    clearTimeout(timeout)
    // A blocked or interrupted worker leaves the original signal intact.
    if (
      prepared.length === Math.ceil(count / framesPerBlock) &&
      prepared.every((b): b is Float32Array => !!b)
    )
      return normalizeFeatures(prepared)
    prepared.length = 0
    return features(samples, start, count)
  }

  async function recycle(start: number, block: Float32Array) {
    prepare(start + featureStride, block)
    // WASM inference can resolve in a microtask. Give the browser a turn
    // to start the helper and dispatch transferred blocks between runs.
    if (waiting.length) await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  return { read, recycle, close }
}
