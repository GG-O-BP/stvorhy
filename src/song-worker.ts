import { computeWorker } from './audio/nativeCompute.ts'
import type { Codec, Result } from './song-codec.ts'

// Workers are created lazily for the bounded batch in song-file. Each has
// one outstanding request, so replies never need to carry block IDs.
export async function withSongCodec<T>(signal: AbortSignal, task: (codec: Codec) => Promise<T>) {
  signal.throwIfAborted()
  const idle: Worker[] = []
  const pending = new Map<Worker, (error: unknown) => void>()
  let closed = false
  const stop = () => {
    closed = true
    for (const worker of idle) worker.terminate()
    for (const [worker, reject] of pending) {
      worker.terminate()
      reject(signal.reason)
    }
    idle.length = 0
    pending.clear()
  }
  signal.addEventListener('abort', stop)
  const codec: Codec = (job) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted()
      // A sibling file read can finish after another block failed.
      if (closed) throw Error('STVS')
      const worker =
        idle.pop() ??
        computeWorker(new Worker(new URL('./song-codec.worker.ts', import.meta.url), { type: 'module' }))
      pending.set(worker, reject)
      worker.onmessage = (e: MessageEvent<Result | null>) => {
        pending.delete(worker)
        idle.push(worker)
        if (e.data) resolve(e.data)
        else reject(Error('STVS'))
      }
      worker.onerror = worker.onmessageerror = () => reject(Error('STVS'))
      // The native codec owns a single workspace and the Android bridge
      // serializes requests. Additional jobs use independent WASM memories.
      worker.postMessage({ ...job, portable: pending.size > 1 }, [job.bytes.buffer])
    })
  try {
    return await task(codec)
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
