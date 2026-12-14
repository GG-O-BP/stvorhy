import { SR, step, vibrato, type Frame, type AI } from './core.ts'
import { frame, sample16, refine, PitchState } from './dsp.ts'
import { classifier, swift } from './models.ts'
import { separate } from './separate.ts'
import { stretch } from './mix.ts'
const send = (msg: object, transfer: ArrayBufferLike[] = []) =>
  self.postMessage(msg, { transfer: transfer as ArrayBuffer[] })
let last: AI | undefined, ai: Awaited<ReturnType<typeof classifier>> | undefined
let neural: Awaited<ReturnType<typeof swift>> | undefined
let init = false,
  pitchFailed = false
const state = new PitchState()
async function initAI() {
  if (init) return
  init = true
  try {
    neural = await swift()
    void runPitch()
  } catch (e) {
    console.warn(e)
    pitchFailed = true
    batches.length = pending.length = 0
    send({ warning: 'SwiftF0 로드 실패 · 파형과 배음으로 분석합니다.' })
  }
  try {
    ai = await classifier()
  } catch (e) {
    console.warn(e)
    send({ warning: '음색 AI를 불러오지 못해 음향 지표만 표시합니다.' })
  }
}

const liveHistory: Frame[] = []
const pending: Frame[] = []
const batches: { input: Float32Array; end: number; frames: Frame[]; run: number }[] = []
let run = -1,
  pitchAt = -Infinity,
  styleAt = -Infinity
let pitching = false,
  styling = false

// Save the audio together with its timestamps while the model is loading or
// busy. Waiting until inference is idle loses frames from the rolling window.
function queuePitch(pcm: Float32Array, rate: number, end: number) {
  if (pitchFailed || end - pitchAt < 4 * step) return
  // A discontinuous audio clock can leave stale points outside the PCM.
  while (pending.length && pending[0].t < end - 21 * step) pending.shift()
  let count = 0
  while (count < pending.length && pending[count].t <= end - 11 * step) count++
  if (!count) return
  pitchAt = end
  const frames = pending.splice(0, count)
  const input = sample16(pcm, rate, pcm.length - 16 * step * rate, new Float32Array(32 * 256))
  // Bound the backlog to 2 MiB even on a stalled device.
  if (batches.length === 64) batches.shift()
  batches.push({ input, end, frames, run })
  void runPitch()
}

async function runPitch() {
  if (!neural || pitching) return
  pitching = true
  try {
    while (batches.length) {
      const batch = batches.shift()!
      const { pitch, confidence } = await neural(batch.input)
      if (batch.run !== run) continue
      for (const f of batch.frames) {
        const i = Math.round(32 + (f.t - batch.end) / step)
        refine(f, pitch[i], confidence[i])
      }
      send({ refined: batch.frames, run })
    }
  } catch (e) {
    console.warn(e)
    pitchFailed = true
    batches.length = pending.length = 0
    send({ warning: 'SwiftF0 보정 오류 · 파형과 배음으로 분석을 계속합니다.' })
  } finally {
    pitching = false
  }
}

async function liveStyle(pcm: Float32Array, rate: number, end: number) {
  if (!ai || styling || end - styleAt < 0.16) return
  styleAt = end
  styling = true
  try {
    const result = await ai(sample16(pcm, rate, pcm.length - 0.125 * rate, new Float32Array(4000)))
    if (styleAt === end) last = result
  } catch (e) {
    console.warn(e)
    ai = undefined
    send({ warning: '음색 AI 오류 · 피치 분석은 계속됩니다.' })
  } finally {
    styling = false
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.live) {
      void initAI()
      const { pcm, rate, t, gate } = data
      if (data.run !== run) {
        run = data.run
        liveHistory.length = pending.length = batches.length = 0
        pitchAt = styleAt = state.time = -Infinity
        last = undefined
      }
      const x = frame(pcm, rate, pcm.length - 0.032 * rate, t - 0.032, gate, state)
      if (x.level < gate) {
        last = undefined
        styleAt = -Infinity
      } else {
        x.ai = last
        if (!pitchFailed) pending.push(x)
      }
      liveHistory.push(x)
      if (liveHistory.length > 48) liveHistory.shift()
      x.vibrato = vibrato(liveHistory)
      send({ frame: x, run })
      queuePitch(pcm, rate, t)
      if (x.level >= gate) void liveStyle(pcm, rate, t)
      return
    }
    const { split, right, gate, quick, tempo, key } = data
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
