// Worker requests are separate from the job protocol and its cancellation
// channel. Transfer a single packed buffer, never JSON arrays of PCM.
type Bridge = {
  postMessage(bytes: ArrayBuffer): void
  onmessage: ((e: MessageEvent<ArrayBuffer | string>) => void) | null
}
const android = (globalThis as { StvorhyCompute?: Bridge }).StvorhyCompute
function packaged() {
  const local = globalThis.location
  return local?.protocol === 'tauri:' || local?.hostname === 'tauri.localhost'
}
export const nativeWorker = typeof window === 'undefined' && packaged()
const encoder = new TextEncoder()
export function packet(header: object, arrays: ArrayBufferView[] = []) {
  const metadata = encoder.encode(JSON.stringify(header))
  let offset = 8 + metadata.byteLength
  const size = arrays.reduce((n, x) => n + x.byteLength, offset)
  if (size > 32 * 1024 * 1024) throw Error('compute size')
  const bytes = new Uint8Array(size)
  new DataView(bytes.buffer).setUint32(4, metadata.byteLength, true)
  bytes.set(metadata, 8)
  for (const x of arrays) {
    bytes.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength), offset)
    offset += x.byteLength
  }
  return bytes.buffer
}

let queue = Promise.resolve()
let stopped = false
function androidCall(channel: Bridge, bytes: ArrayBuffer) {
  // A reply proxy is shared by every worker in this document. Never hand a
  // late response to another job, even when the original worker was killed.
  const result = queue.then(
    () =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        if (stopped) return reject(Error('compute closed'))
        const timer = setTimeout(() => {
          stopped = true
          channel.onmessage = null
          reject(Error('compute timeout'))
        }, 300000)
        channel.onmessage = ({ data }) => {
          clearTimeout(timer)
          channel.onmessage = null
          if (typeof data === 'string') reject(Error(data))
          else resolve(data)
        }
        try {
          channel.postMessage(bytes)
        } catch (error) {
          clearTimeout(timer)
          channel.onmessage = null
          reject(error)
        }
      }),
  )
  queue = result.then(
    () => {},
    () => {},
  )
  return result
}

async function send(worker: number, bytes: ArrayBuffer) {
  new DataView(bytes).setUint32(0, worker, true)
  if (android) return androidCall(android, bytes)
  if (!('__TAURI_INTERNALS__' in globalThis) || /Android/i.test(navigator.userAgent)) throw Error('compute')
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<ArrayBuffer>('audio_compute', bytes)
}

let nextWorker = 0
export function computeWorker(worker: Worker) {
  // An Android processing document may lack both bridges on an older
  // WebView or a translated ABI. Its worker still sees the packaged URL.
  // Reply with a failure there so it can fall back instead of waiting.
  if (!packaged() && !android && !('__TAURI_INTERNALS__' in globalThis)) return worker
  const id = ++nextWorker
  const terminate = worker.terminate.bind(worker)
  let closed = false,
    used = false
  worker.addEventListener('message', (event) => {
    if (!(event.data?.compute instanceof ArrayBuffer) || !event.ports[0]) return
    event.stopImmediatePropagation()
    const reply = event.ports[0]
    if (closed) return
    used = true
    void send(id, event.data.compute)
      .then(
        (bytes) => reply.postMessage(bytes, [bytes]),
        () => reply.postMessage(null),
      )
      .finally(() => reply.close())
  })
  worker.terminate = () => {
    if (closed) return
    closed = true
    terminate()
    if (used) void send(id, packet({ op: 'close' })).catch(() => {})
  }
  return worker
}

export function compute(header: object, arrays?: ArrayBufferView[]) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    if (!nativeWorker) return reject(Error('compute'))
    const bytes = packet(header, arrays)
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      port1.close()
      if (data instanceof ArrayBuffer) resolve(data)
      else reject(Error('native compute unavailable'))
    }
    self.postMessage({ compute: bytes }, { transfer: [bytes, port2] })
  })
}
