import { Tensor, type InferenceSession } from 'onnxruntime-web/wasm'
import { filterBanks } from './fbank.ts'
import { loadPack, packRoot } from './runtime.ts'
import type { Cue } from './core.ts'

// Icefall 174M chunk-64 expects 128 new fbank frames and 13 frames of
// right context. State lives for one context-padded lyrics block only.
export async function streamingKorean() {
  const root = 'ko-stream/'
  const result = await fetch(packRoot + root + 'tokens.txt')
  const words = (await result.text())
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(' ')[0])
  if (!result.ok || words.length !== 2460) throw Error('Zipformer 음절 사전 오류')
  const load = (part: string) => loadPack(root + part + '-epoch-99-avg-1-chunk-64-left-128.int8', false)
  const encoder = await load('encoder'),
    decoder = await load('decoder'),
    joiner = await load('joiner')
  return async (pcm: Float32Array) => {
    const feeds: Record<string, Tensor> = {}
    for (const entry of encoder.inputMetadata.slice(1)) {
      if (!entry.isTensor) throw Error(entry.name)
      const dims = entry.shape.map((x) => (x === 'N' ? 1 : Number(x))),
        length = dims.reduce((x, y) => x * y, 1)
      feeds[entry.name] =
        entry.type === 'int64'
          ? new Tensor('int64', new BigInt64Array(length), dims)
          : new Tensor('float32', new Float32Array(length), dims)
    }
    const input = new Float32Array(141 * 80),
      banks = filterBanks(pcm),
      tokens: Cue[] = []
    const history = [-1n, 0n]
    const decode = async () => (await decoder.run({ y: new Tensor('int64', history, [1, 2]) })).decoder_out
    let pred = await decode()
    feeds.x = new Tensor('float32', input, [1, 141, 80])
    for (let first = 0; first * 80 < banks.length; first += 128) {
      const block = banks.subarray(first * 80, (first + 141) * 80)
      input.set(block)
      input.fill(Math.log(1.1920929e-7), block.length)
      const out: InferenceSession.ReturnType = await encoder.run(feeds)
      for (let j = 1; j < encoder.inputNames.length; j++)
        feeds[encoder.inputNames[j]] = out[encoder.outputNames[j]]
      const vectors = out.encoder_out.data as Float32Array
      for (let j = 0; j < out.encoder_out.dims[1] && (first + 4 * j) * 80 < banks.length; j++) {
        const { logit } = await joiner.run({
          encoder_out: new Tensor('float32', vectors.subarray(j * 512, (j + 1) * 512), [1, 512]),
          decoder_out: pred,
        })
        const scores = logit.data as Float32Array
        let id = 0
        for (let k = 1; k < scores.length; k++) if (scores[k] > scores[id]) id = k
        if (id < 3) continue
        tokens.push({ text: words[id], t: (first + 4 * j) * 0.01 })
        history[0] = history[1]
        history[1] = BigInt(id)
        pred = await decode()
      }
    }
    return tokens
  }
}
