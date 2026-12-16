import { SR, step, vibrato, pitchFromFrames, type Frame, type AI, type GuidePitch } from './core.ts'
import { frame, sample16, refine, PitchState } from './dsp.ts'
import { classifier, swift } from './models.ts'
import { detectRmvpe } from './rmvpe.ts'
import { separate } from './separate.ts'
import { applyMelody, detectMelody } from './melody.ts'
import { stretch } from './mix.ts'
const send = (msg: object, transfer: ArrayBufferLike[] = []) =>
  self.postMessage(msg, { transfer: transfer as ArrayBuffer[] })

self.onmessage = async ({ data }) => {
  try {
    const { mode, right, gate, tempo, key } = data
    const quick = mode === 'student' && data.quick
    if (data.backingOnly) {
      const stage = '반주 속도와 키 조정'
      send({ stage, progress: 0 })
      const backing = await stretch(data.backingOnly, tempo, key, 'backing', (progress) =>
        send({ stage, progress }),
      )
      send({ done: true, backing }, [backing.buffer])
      return
    }
    let guide: Float32Array = data.left,
      backing: Float32Array | undefined,
      pitch: GuidePitch | undefined = data.pitch
    let completed = 0
    const split = mode === 'split' || mode === 'rmvpe'
    if (mode === 'split') {
      // Keep both source channels intact until the entire pitch pass ends.
      const stage = '원곡 보컬 피치 검출 · Mamba B + MF-TFA B'
      send({ stage, progress: 0 })
      completed = 0.4
      pitch = await detectMelody(guide, right, (n) => send({ stage, progress: n * completed }))
    }
    if (tempo) {
      const stage = '가이드 속도와 키 조정'
      send({ progress: 0, stage })
      const share = data.bed ? 0.3 : 0.5
      guide = await stretch(guide, tempo, key, 'guide', (n) => send({ stage, progress: share * n }))
      if (data.bed) {
        backing = await stretch(data.bed, tempo, data.backingKey, 'backing', (n) =>
          send({ stage: '반주 속도와 키 조정', progress: share + 0.2 * n }),
        )
      }
      completed = 0.5
    } else if (split) {
      const stage = '보컬과 반주 분리 · SC-Former'
      send({ stage, progress: completed })
      const share = mode === 'rmvpe' ? 0.6 : 0.5
      const res = await separate(guide, right ?? guide, (n) =>
        send({ stage, progress: completed + n * share }),
      )
      guide = res.guide
      backing = res.backing
      if (mode === 'rmvpe') {
        const stage = '분리한 보컬 피치 검출 · RMVPE'
        send({ stage, progress: share })
        pitch = await detectRmvpe(guide, (n) => send({ stage, progress: share + n * 0.3 }))
      }
      completed = 0.9
    } else if (right) {
      for (let i = 0; i < guide.length; i++) guide[i] = 0.5 * (guide[i] + right[i])
    }
    const state = new PitchState()
    let last: AI | undefined
    if (mode === 'solo' && !pitch) send({ stage: '보컬 단독 · SwiftF0와 배음 분석', progress: 0 })
    const neural =
      !quick && !pitch
        ? await swift().catch((e) => {
            if (mode === 'solo')
              throw Error('SwiftF0를 불러오지 못했습니다. 모델과 기기 메모리를 확인하세요.')
            console.warn(e)
            send({ warning: 'SwiftF0 로드 실패 · 파형과 배음으로 분석합니다.' })
          })
        : undefined
    const ai = !quick
      ? await classifier().catch((e) => {
          console.warn(e)
          send({ warning: '음색 AI를 불러오지 못해 음향 지표만 표시합니다.' })
        })
      : undefined
    const frames: Frame[] = []
    const count = Math.floor(guide.length / (step * SR))
    const stride = 512
    const stage = pitch ? '가이드 음량과 음색 분석' : '피치와 음색 분석'
    for (let first = 0; first < count; first += stride) {
      const end = Math.min(first + stride, count),
        lo = Math.max(0, first - 11),
        hi = Math.min(count, end + 10)
      const prediction =
        neural &&
        (await neural(sample16(guide, SR, (lo + hi) * 0.5 * step * SR, new Float32Array((hi - lo) * 256))))
      for (let i = first; i < end; i++) {
        const t = i * step
        const x = frame(guide, SR, t * SR, t, gate, state)
        if (x.level >= gate) {
          if (ai && (i % 12 === 0 || !last))
            last = await ai(sample16(guide, SR, t * SR, new Float32Array(4000)))
          x.ai = last
          if (prediction) refine(x, prediction.pitch[i - lo], prediction.confidence[i - lo])
        } else last = undefined
        // Neither the mic gate nor the waveform estimate may replace the
        // selected model's predictions, including its unvoiced decisions.
        if (pitch) applyMelody(x, pitch, tempo, key)
        frames.push(x)
        if (x.hz && x.level >= gate) {
          const previous = frames[i - 1]
          if (i % 3 === 0) x.vibrato = vibrato(frames)
          else if (previous?.hz && Math.abs(12 * Math.log2(x.hz / previous.hz)) <= 1.6)
            x.vibrato = previous.vibrato
        }
        if (i % 80 === 0) send({ stage, progress: completed + (i / count) * (1 - completed) })
      }
    }
    if (mode === 'solo' && !pitch) pitch = { ...pitchFromFrames(frames), solo: true, method: 'solo' }
    const buffers = [guide.buffer]
    if (backing) buffers.push(backing.buffer)
    if (pitch) buffers.push(pitch.hz.buffer, pitch.confidence.buffer)
    send({ stage, progress: 1 })
    send({ done: true, guide, backing, frames, pitch }, buffers)
  } catch (error) {
    console.error(error)
    send({ error: String(error) })
  }
}
