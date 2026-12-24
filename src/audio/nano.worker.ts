import { Tensor } from 'onnxruntime-web/wasm'
import { session } from './runtime.ts'
import { loadNano, type Nano } from './nanoAssets.ts'
import { NanoScore } from './nano.ts'

async function open(model: Nano) {
  const { model: bytes, tokens } = await loadNano(model)
  return { net: await session(bytes, false), tokens, width: model === 'nano-light' ? 1024 : 2048 }
}

async function piano({ net, tokens, width }: Awaited<ReturnType<typeof open>>, bpm: number) {
  const score = new NanoScore(tokens)
  const vocabularySize = Object.keys(tokens).length
  const zero = () => new Tensor('float32', new Float32Array(2 * width), [2, 1, width])
  let h: Tensor = zero(),
    c: Tensor = zero()
  const step = async (input: Tensor) => {
    const result = await net.run({ input, h, c })
    h = result.h_out
    c = result.c_out
    return (result.logits.data as Float32Array).subarray(-vocabularySize)
  }
  const tempo = Math.round(Math.max(40, Math.min(220, bpm)))
  const prompt = ['BOS', 'BPM_' + tempo, 'GRID_64', 'BAR', 'POS_0'].map((name) => tokens[name])
  let logits = await step(new Tensor('int64', BigInt64Array.from(prompt, BigInt), [1, prompt.length]))
  const id = new BigInt64Array(1)
  const input = new Tensor('int64', id, [1, 1])
  return async (vocal?: number) => {
    // At most five note triplets followed by BAR/POS. Preserve both recurrent
    // states across requests and perform no work beyond the playback horizon.
    for (let i = 0; i < 17; i++) {
      const token = score.sample(logits, vocal)
      id[0] = BigInt(token.id)
      logits = await step(input)
      const chord = score.accept(token)
      if (chord) return chord
    }
    throw Error('No position in NanoMaestro output')
  }
}

let model: Awaited<ReturnType<typeof open>>
let next: Awaited<ReturnType<typeof piano>>
self.onmessage = async ({ data }: MessageEvent<{ model?: Nano; bpm?: number; vocal?: number }>) => {
  try {
    if (data.model) {
      model = await open(data.model)
      self.postMessage('ready')
      return
    }
    if (data.bpm != null) next = await piano(model, data.bpm)
    self.postMessage(await next(data.vocal))
  } catch {
    self.postMessage(null)
  }
}
