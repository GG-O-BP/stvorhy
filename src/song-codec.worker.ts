import { nativeWorker, compute } from './audio/nativeCompute.ts'
import { makeCodec, type Codec, type Job } from './song-codec.ts'

let codec: Codec | undefined
let native = nativeWorker
self.onmessage = async ({ data }: MessageEvent<Job & { portable: boolean }>) => {
  try {
    if (
      native &&
      !data.portable &&
      (data.bytes.length >= 1024 || (!data.pack && data.size >= 1024)) &&
      (data.pack || data.encoding !== 'raw')
    ) {
      try {
        const mode = data.pack ? (data.pcm ? 'pcm' : 'pack') : data.encoding
        const bytes = await compute({ op: 'codec', mode, size: data.pack ? 0 : data.size }, [data.bytes])
        const encoding = (['raw', 'zstd', 'dpa'] as const)[new Uint8Array(bytes)[0]]
        if (!encoding || (!data.pack && (data.size !== bytes.byteLength - 1 || data.encoding !== encoding)))
          throw Error('STVS')
        const output = encoding === 'raw' ? data.bytes : new Uint8Array(bytes, 1)
        self.postMessage({ encoding, bytes: output }, { transfer: [output.buffer] })
        return
      } catch {
        native = false
      }
    }
    if (!codec) {
      const res = await fetch(new URL('./song-codec.wasm', import.meta.url))
      if (!res.ok) throw Error('STVS')
      codec = await makeCodec(await res.arrayBuffer())
    }
    const result = await codec(data)
    self.postMessage(result, { transfer: [result.bytes.buffer] })
  } catch {
    self.postMessage(null)
  }
}
