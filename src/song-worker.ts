import { computeWorker } from './audio/nativeCompute.ts'
import type { Codec, Result } from './song-codec.ts'

// One operation owns one worker. The caller processes blocks serially,
// transferring their buffers instead of queuing copies of an entire song.
export async function withSongCodec<T>(signal: AbortSignal, task: (codec: Codec) => Promise<T>) {
  signal.throwIfAborted()
  let worker: Worker | undefined
  let rejectJob: ((error: unknown) => void) | undefined
  const stop = () => {
    worker?.terminate()
    rejectJob?.(signal.reason)
  }
  signal.addEventListener('abort', stop)
  const codec: Codec = (job) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted()
      worker ??= computeWorker(
        new Worker(new URL('./song-codec.worker.ts', import.meta.url), { type: 'module' }),
      )
      rejectJob = reject
      worker.onmessage = (e: MessageEvent<Result | null>) => {
        rejectJob = undefined
        if (e.data) resolve(e.data)
        else reject(Error('STVS'))
      }
      worker.onerror = worker.onmessageerror = () => reject(Error('STVS'))
      worker.postMessage(job, [job.bytes.buffer])
    })
  try {
    return await task(codec)
  } finally {
    signal.removeEventListener('abort', stop)
    worker?.terminate()
  }
}
