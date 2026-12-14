import { SR, step, vibrato, type Frame, type AI } from './core.ts'
import { frame, sample16, refine, PitchState } from './dsp.ts'
import { classifier, swift } from './models.ts'
import { separate } from './separate.ts'
import { stretch } from './mix.ts'
const send = (msg: object, transfer: ArrayBufferLike[] = []) =>
  self.postMessage(msg, { transfer: transfer as ArrayBuffer[] })
let last: AI | undefined, ai: Awaited<ReturnType<typeof classifier>> | undefined
let neural: Awaited<ReturnType<typeof swift>> | undefined
const state = new PitchState()
async function initAI() {
  try {
    neural = await swift()
  } catch (e) {
    console.warn(e)
    send({ warning: 'SwiftF0 로드 실패 · 파형과 배음으로 분석합니다.' })
  }
  try {
    ai = await classifier()
  } catch (e) {
    console.warn(e)
    send({ warning: '음색 AI를 불러오지 못해 음향 지표만 표시합니다.' })
  }
}

self.onmessage = async ({ data }) => {
  try {
    const { split, right, gate, quick, tempo, key } = data
    if (data.backingOnly) {
      send({ stage: '반주 속도와 키 조정', progress: 0 })
      const backing = stretch(data.backingOnly, tempo, key)
      send({ done: true, backing }, [backing.buffer])
      return
    }
    let guide: Float32Array = data.left,
      backing: Float32Array | undefined
    if (tempo) {
      send({ progress: 0, stage: '템포와 키 조정' })
      guide = stretch(guide, tempo, key)
      if (data.bed) backing = stretch(data.bed, tempo, key)
    } else if (split) {
      send({ progress: 0, stage: '반주 분리 준비' })
      const res = await separate(guide, right ?? guide, (n) =>
        send({ progress: n * 0.8, stage: '보컬과 반주 분리' }),
      )
      guide = res.guide
      backing = res.backing
    } else if (right) {
      for (let i = 0; i < guide.length; i++) guide[i] = 0.5 * (guide[i] + right[i])
    }
    const frames: Frame[] = []
    if (!quick) await initAI()
    const count = Math.floor(guide.length / (step * SR))
    const stride = 512
    for (let first = 0; first < count; first += stride) {
      const end = Math.min(first + stride, count),
        lo = Math.max(0, first - 11),
        hi = Math.min(count, end + 10)
      const pcm = sample16(guide, SR, (lo + hi) * 0.5 * step * SR, new Float32Array((hi - lo) * 256))
      const prediction = await neural?.(pcm)
      for (let i = first; i < end; i++) {
        const t = i * step
        const x = frame(guide, SR, t * SR, t, gate, state)
        if (x.level >= gate) {
          if (ai && (i % 12 === 0 || !last))
            last = await ai(sample16(guide, SR, t * SR, new Float32Array(4000)))
          x.ai = last
          if (prediction) refine(x, prediction.pitch[i - lo], prediction.confidence[i - lo])
        } else last = undefined
        frames.push(x)
        if (i % 6 === 0) x.vibrato = vibrato(frames)
        else if (x.hz) x.vibrato = frames[i - 1]?.vibrato
        if (i % 80 === 0)
          send({ stage: '피치와 음색 분석', progress: (split ? 0.8 : 0) + (i / count) * (split ? 0.2 : 1) })
      }
    }
    send({ done: true, guide, backing, frames }, backing ? [guide.buffer, backing.buffer] : [guide.buffer])
  } catch (error) {
    console.error(error)
    send({ error: String(error) })
  }
}
