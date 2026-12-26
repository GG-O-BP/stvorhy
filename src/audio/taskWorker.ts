import { computeWorker } from './nativeCompute.ts'
// Keep the same worker entry points for the browser, desktop and the Android service.
export const workers = {
  match: () => new Worker(new URL('./match.worker.ts', import.meta.url), { type: 'module' }),
  analyze: () =>
    computeWorker(new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' })),
  lyrics: () => computeWorker(new Worker(new URL('./lyrics.worker.ts', import.meta.url), { type: 'module' })),
  structure: () =>
    computeWorker(new Worker(new URL('./structure.worker.ts', import.meta.url), { type: 'module' })),
  choir: () => new Worker(new URL('./choir.worker.ts', import.meta.url), { type: 'module' }),
  movie: () => new Worker(new URL('../charts/movie.worker.ts', import.meta.url), { type: 'module' }),
}
export type TaskKind = keyof typeof workers

// Only the job that acquired this service may launch its workers there. Other
// uses (in particular live microphone inference) keep their normal lifetime.
export const taskPorts = new WeakMap<AbortSignal, MessagePort>()

export function taskWorker(kind: TaskKind, signal: AbortSignal) {
  const host = taskPorts.get(signal)
  if (!host) return workers[kind]()
  const { port1, port2 } = new MessageChannel()
  host.postMessage(kind, [port2])
  return Object.assign(port1, {
    terminate() {
      port1.postMessage(null)
      port1.close()
    },
    onerror: null as Worker['onerror'],
  })
}
export type TaskWorker = ReturnType<typeof taskWorker>

// A whole multi-pass job must run in the service. Relaying each worker step
// through a suspended Activity would leave the next pass waiting indefinitely.
export function serviceJob<T>(
  signal: AbortSignal,
  kind: 'import' | 'export' | 'lyrics' | 'diction',
  request: unknown,
  progress: (status: import('./io.ts').Status) => void,
  transfer: Transferable[],
) {
  const host = taskPorts.get(signal)
  if (!host) return
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted()
    const { port1, port2 } = new MessageChannel()
    function close() {
      port1.close()
      signal.removeEventListener('abort', cancel)
    }
    function cancel() {
      close()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    port1.onmessage = ({ data }) => {
      if (data.stage) return progress(data)
      close()
      if (data.error) reject(Error(data.error))
      else resolve(data.value)
    }
    port1.onmessageerror = () => {
      close()
      reject(Error('분석 작업을 시작할 수 없습니다.'))
    }
    try {
      host.postMessage({ kind, request }, [port2, ...transfer])
    } catch (error) {
      close()
      reject(error)
    }
  })
}
