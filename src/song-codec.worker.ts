import { makeCodec, type Codec, type Job } from './song-codec.ts'

let codec: Codec | undefined
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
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
