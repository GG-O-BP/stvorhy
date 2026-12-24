import type { Lexeme } from './reading.ts'
// The recognition worker is released after each request, including cancellation.
export function suggestReading(text: string, signal: AbortSignal) {
  return new Promise<Lexeme[]>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const worker = new Worker(new URL('./reading.worker.ts', import.meta.url), { type: 'module' })
    function end() {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    function abort() {
      end()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = () => {
      end()
      reject(Error('IPADIC'))
    }
    worker.onmessage = (e: MessageEvent<Lexeme[] | null>) => {
      end()
      if (e.data) resolve(e.data)
      else reject(Error('IPADIC'))
    }
    worker.postMessage(text)
  })
}
