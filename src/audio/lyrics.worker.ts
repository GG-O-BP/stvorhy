import { nativeWorker, compute } from './nativeCompute.ts'
import { installed } from './installed.generated.ts'
import { loadPack } from './runtime.ts'
import { streamingKorean } from './streamingKorean.ts'
import { Tensor } from 'onnxruntime-web/wasm'
import { SR, type Cue, type LyricLanguage } from './core.ts'
import { sample16 } from './dsp.ts'
import { filterBanks } from './fbank.ts'
import { loadModel, predict } from './models.ts'
import { JapaneseLine, peaks } from './japanese.ts'
import { koreanCues, phoneticCues } from './hangul.ts'

import { alignCues, type Diction } from './articulation.ts'
async function vocabulary(name: string, size: number) {
  const response = await fetch('/models/' + name + '.txt')
  const tokens = (await response.text())
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(' ')[0])
  if (!response.ok || tokens.length !== size) throw Error('발음 기호를 불러올 수 없습니다.')
  return tokens
}
function best(values: Float32Array) {
  let index = 0
  for (let i = 1; i < values.length; i++) if (values[i] > values[index]) index = i
  return index
}
function features(pcm: Float32Array) {
  const banks = filterBanks(pcm),
    count = banks.length / 80
  return {
    x: new Tensor('float32', banks, [1, count, 80]),
    x_lens: new Tensor('int64', [BigInt(count)], [1]),
  }
}

async function zipaModel() {
  for (const name of ['zipa-ns', 'zipa-large']) {
    if (installed.has(name))
      try {
        return await loadPack(name + '/model.int8', false)
      } catch (error) {
        console.warn(error)
      }
  }
  return loadModel('zipa')
}
async function phoneRecognizer() {
  const phones = await vocabulary('zipa', 127)
  const model = await zipaModel()
  return async (pcm: Float32Array) => {
    const { log_probs } = await model.run(features(pcm))
    return peaks(log_probs.data as Float32Array, phones)
  }
}
async function moraRecognizer() {
  const vocab = await vocabulary('romaji', 161)
  const model = await loadModel('romaji')
  const line = new JapaneseLine()
  return async (pcm: Float32Array, anchors: Cue[], start: number, end: number) => {
    // HuBERT's feature extractor has a 400-sample receptive field and 320-sample stride.
    const frames = 1 + Math.floor((pcm.length - 400) / 320)
    const logits = await predict(model, pcm, [1, pcm.length], [1, frames, vocab.length])
    line.append(pcm, peaks(logits, vocab), anchors, start, end)
    return line
  }
}
async function koreanRecognizer() {
  if (installed.has('ko-stream'))
    try {
      return await streamingKorean()
    } catch (error) {
      console.warn(error)
    }
  const pieces = await vocabulary('ko', 5000)
  const encoder = await loadModel('ko-encoder')
  const decoder = await loadModel('ko-decoder')
  const joiner = await loadModel('ko-joiner')
  let native = nativeWorker
  return async (pcm: Float32Array) => {
    const { encoder_out } = await encoder.run(features(pcm))
    const vectors = encoder_out.data as Float32Array
    if (native) {
      try {
        const ids = new Uint32Array(await compute({ op: 'korean' }, [vectors]))
        if (ids.length !== encoder_out.dims[1]) throw Error('Korean')
        const result: Cue[] = []
        for (const [i, id] of ids.entries()) if (id >= 3) result.push({ t: i * 0.04, text: pieces[id] })
        return result
      } catch {
        native = false
      }
    }
    const context = [-1n, 0n]
    const predict = async () => (await decoder.run({ y: new Tensor('int64', context, [1, 2]) })).decoder_out
    let prediction = await predict()
    const tokens: Cue[] = []
    for (let i = 0; i < encoder_out.dims[1]; i++) {
      const vector = vectors.subarray(512 * i, 512 * (i + 1))
      const { logit } = await joiner.run({
        encoder_out: new Tensor('float32', vector, [1, 512]),
        decoder_out: prediction,
      })
      const id = best(logit.data as Float32Array)
      if (id < 3) continue
      tokens.push({ t: i * 0.04, text: pieces[id] })
      context[0] = context[1]
      context[1] = BigInt(id)
      prediction = await predict()
    }
    return tokens
  }
}

let recognize: Awaited<ReturnType<typeof phoneRecognizer>>
const tokens: Cue[] = []
let zipa: Awaited<ReturnType<typeof loadModel>> | undefined, phones: string[] | undefined
const blocks: Cue[][] = []
let japanese: Awaited<ReturnType<typeof moraRecognizer>> | undefined
const aligned: (Diction | null)[] = []
type Block = {
  anchors?: Cue[]
  align?: { cues: Cue[]; offset: number }
  samples: Float32Array
  language: LyricLanguage
  start: number
  end: number
  duration: number
}
export const recognizeBlock = async ({ data }: MessageEvent<Block>) => {
  try {
    const { samples, language, start, end, duration } = data

    // Each block has one second of context at both ends. Keep absolute
    // timestamps only for the central interval, including on the final block.
    const pcm = sample16(
      samples,
      SR,
      samples.length / 2,
      new Float32Array(Math.round((samples.length * 16000) / SR)),
    )
    if (data.align) {
      const { cues, offset } = data.align
      phones ??= await vocabulary('zipa', 127)
      zipa ??= await zipaModel()
      const { log_probs } = await zipa.run(features(pcm))
      const marks = alignCues(cues, phones, log_probs.data as Float32Array, samples, start, end, offset)
      for (const [i, d] of marks) aligned[i] = d
      self.postMessage(end < duration ? { next: end } : { done: true, aligned })
      return
    }
    if (language === 'ja') {
      if (!data.anchors) {
        recognize ??= await phoneRecognizer()
        blocks.push(await recognize(pcm))
        self.postMessage(end < duration ? { next: end } : { done: true, blocks })
      } else {
        japanese ??= await moraRecognizer()
        const line = await japanese(pcm, data.anchors, start, end)
        self.postMessage(end < duration ? { next: end } : { done: true, cues: line.cues(duration) })
      }
      return
    }
    recognize ??= await (language === 'ko' ? koreanRecognizer() : phoneRecognizer())
    for (const token of await recognize(pcm)) {
      const t = start + (token.t - 1)
      if (t < start || t >= end) continue
      // Suppress spurious predictions on padding and silent instrumental breaks.
      const center = Math.round(token.t * 16000)
      const nearby = pcm.subarray(center - 2400, center + 2400)
      if (nearby.some((sample) => Math.abs(sample) > 0.001)) tokens.push({ ...token, t })
    }
    if (end < duration) {
      self.postMessage({ next: end })
      return
    }
    const cues = language === 'ko' ? koreanCues(tokens, duration) : phoneticCues(tokens, false)
    self.postMessage({ done: true, cues })
  } catch (e) {
    console.error(e)
    const stage =
      data.language === 'ja'
        ? data.anchors
          ? 'RomajiASR'
          : 'ZIPA'
        : data.language === 'ko'
          ? '한국어'
          : 'ZIPA'
    self.postMessage({
      error: stage + ' 한글 발음 분석에 실패했습니다. 모델 파일과 기기 메모리를 확인하세요.',
    })
  }
}

self.onmessage = recognizeBlock
