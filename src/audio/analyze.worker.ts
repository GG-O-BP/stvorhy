import { installed } from './installed.generated.ts'
import { game } from './game.ts'
import { env } from 'onnxruntime-web/wasm'
import { SR, step, pitchFromFrames, type Frame, type AI, type GuidePitch } from './core.ts'
import { markVibrato } from './vibrato.ts'
import { frame, sample16, refine, PitchState } from './dsp.ts'
import { classifier, swift } from './models.ts'
import { detectFcpe } from './fcpe.ts'
import { detectRmvpe } from './rmvpe.ts'
import { separate, separatorNames } from './separate.ts'
import { applyMelody, detectMelody } from './melody.ts'
import { stretch } from './mix.ts'
const send = (msg: object, transfer: ArrayBufferLike[] = []) =>
  self.postMessage(msg, { transfer: transfer as ArrayBuffer[] })

export const analyzeBlock = async ({ data }: MessageEvent) => {
  let starting = data.threads > 1
  try {
    const { mode, right, gate, tempo, key } = data
    if (starting) {
      env.wasm.numThreads = data.threads
      env.wasm.initTimeout = 30000
    }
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
      wetGuide: Float32Array | undefined = data.wetGuide,
      bgv: Float32Array | undefined = data.bgv,
      backing: Float32Array | undefined,
      pitch: GuidePitch | undefined = data.pitch
    let completed = 0
    if (data.refined && !data.separated)
      throw Error('반주를 정확히 맞출 수 없어 분석을 중단했습니다. 원곡과 반주 파일을 확인하세요.')
    const after = mode === 'rmvpe' || mode === 'fcpe' || mode === 'swift'
    const split = mode === 'split' || mode === 'mftfa' || after
    if ((mode === 'split' || mode === 'mftfa') && !pitch) {
      // Keep both source channels intact until the entire pitch pass ends.
      const stage = data.separated
        ? mode === 'mftfa'
          ? '분리한 보컬 피치 검출 · MF-TFA B'
          : '분리한 보컬 피치 검출 · Mamba B + MF-TFA B'
        : mode === 'mftfa'
          ? '원곡 보컬 피치 검출 · MF-TFA B'
          : '원곡 보컬 피치 검출 · Mamba B + MF-TFA B'
      const start = data.separated ? 0.6 : 0
      send({ stage, progress: start })
      completed = data.separated ? 0.9 : 0.4
      pitch = await detectMelody(
        guide,
        right,
        (n) => {
          starting = false
          send({ stage, progress: start + n * (completed - start) })
        },
        data.threads >= 3,
        mode === 'mftfa',
      )
      if (data.pitchOnly) {
        const buffers = [guide.buffer, pitch.hz.buffer, pitch.confidence.buffer]
        if (right) buffers.push(right.buffer)
        send({ done: true, left: guide, right, pitch }, buffers)
        return
      }
    }
    if (tempo) {
      const stage = '가이드 속도와 키 조정'
      send({ progress: 0, stage })
      const vocals = data.bed ? 0.3 : 0.5
      const share = bgv ? vocals / 2 : vocals
      // Separate the residual before time/pitch processing. Work on the
      // transferred copy, keeping the library's original wet samples intact.
      const paired =
        wetGuide && (tempo !== 1 || key !== 0)
          ? { samples: wetGuide, target: new Float32Array(Math.round(guide.length / tempo)) }
          : undefined
      if (paired) for (let i = 0; i < guide.length; i++) paired.samples[i] -= guide[i]
      guide = await stretch(guide, tempo, key, 'guide', (n) => send({ stage, progress: share * n }), paired)
      if (paired) {
        wetGuide = paired.target
        for (let i = 0; i < guide.length; i++) wetGuide[i] += guide[i]
      }
      if (bgv)
        bgv = await stretch(bgv, tempo, key, 'guide', (n) => send({ stage, progress: share * (1 + n) }))
      if (data.bed) {
        backing = await stretch(data.bed, data.backingTempo ?? tempo, data.backingKey, 'backing', (n) =>
          send({ stage: '반주 속도와 키 조정', progress: vocals + 0.2 * n }),
        )
      }
      completed = 0.5
    } else if (split) {
      const share = after ? 0.6 : 0.5
      if (!data.separated) {
        const stage = separatorNames.neri
        send({ stage, progress: completed })
        starting = false
        const stems = await separate(guide, right ?? guide, (n) =>
          send({ stage, progress: completed + n * share }),
        )
        guide = stems.guide
        backing = stems.backing
        if (data.threads) {
          // Reuse the parallel backend for FCPE's fixed-size windows. RMVPE
          // stays on one thread because reduction order changes its scores.
          if (mode === 'fcpe' && !data.isolateSeparation) {
            try {
              pitch = await detectFcpe(guide, (n) =>
                send({ stage: '분리한 보컬 피치 검출 · FCPE', progress: share + n * 0.3 }),
              )
            } catch (error) {
              // Return both separated tracks intact for a serial FCPE retry.
              console.warn(error)
            }
          }
          const buffers = [guide.buffer, backing.buffer]
          if (pitch) buffers.push(pitch.hz.buffer, pitch.confidence.buffer)
          send({ done: true, guide, backing, pitch }, buffers)
          return
        }
      }
      if (mode === 'rmvpe' || (mode === 'fcpe' && !pitch)) {
        const stage = mode === 'fcpe' ? '분리한 보컬 피치 검출 · FCPE' : '분리한 보컬 피치 검출 · RMVPE'
        send({ stage, progress: share })
        pitch = await (mode === 'fcpe' ? detectFcpe : detectRmvpe)(guide, (n) =>
          send({ stage, progress: share + n * 0.3 }),
        )
      }
      completed = mode === 'swift' ? (data.refined ? 0 : share) : 0.9
    } else if (right) {
      for (let i = 0; i < guide.length; i++) guide[i] = 0.5 * (guide[i] + right[i])
    }
    const runGame = installed.has('game') && !quick && guide.length >= SR * 0.5
    const state = new PitchState()
    let last: AI | undefined
    const swiftGuide = mode === 'solo' || mode === 'swift'
    const swiftStage =
      mode === 'swift' ? '분리한 보컬 피치 검출 · SwiftF0' : '보컬 단독 · SwiftF0와 배음 분석'
    if (swiftGuide && !pitch) send({ stage: swiftStage, progress: completed })
    const neural =
      !quick && !pitch
        ? await swift().catch((e) => {
            if (swiftGuide) throw Error('SwiftF0를 불러오지 못했습니다. 모델과 기기 메모리를 확인하세요.')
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
    const styleInput = ai && new Float32Array(4000)
    const pitchInput = neural && new Float32Array(Math.min(count, stride + 21) * 256)
    const stage = pitch ? '가이드 음량과 음색 분석' : mode === 'swift' ? swiftStage : '피치와 음색 분석'
    for (let first = 0; first < count; first += stride) {
      const end = Math.min(first + stride, count),
        lo = Math.max(0, first - 11),
        hi = Math.min(count, end + 10)
      let prediction
      for (let i = first; i < end; i++) {
        const t = i * step
        const x = frame(guide, SR, t * SR, t, gate, state)
        if (x.level >= gate) {
          // Keep the full context even if the first voiced frame arrives
          // late. A batch entirely below the gate never uses SwiftF0.
          if (neural && !prediction)
            prediction = await neural(
              sample16(guide, SR, (lo + hi) * 0.5 * step * SR, pitchInput!.subarray(0, (hi - lo) * 256)),
            )
          if (ai && (i % 12 === 0 || !last)) last = await ai(sample16(guide, SR, t * SR, styleInput!))
          x.ai = last
          if (prediction) refine(x, prediction.pitch[i - lo], prediction.confidence[i - lo])
        } else last = undefined
        // Neither the mic gate nor the waveform estimate may replace the
        // selected model's predictions, including its unvoiced decisions.
        if (pitch) applyMelody(x, pitch, tempo, key)
        frames.push(x)
        if (i % 80 === 0)
          send({ stage, progress: completed + (i / count) * ((runGame ? 0.94 : 1) - completed) })
      }
    }
    markVibrato(frames, gate)
    if (runGame)
      await game(guide, frames, (n) => send({ stage: 'GAME', progress: 0.94 + 0.06 * n })).catch((error) => {
        console.warn(error)
        send({ warning: 'GAME → F0' })
      })
    if (swiftGuide && !pitch)
      pitch = {
        ...pitchFromFrames(frames),
        solo: mode === 'solo',
        method: mode,
        refined: data.refined || undefined,
      }
    const buffers = [guide.buffer]
    if (wetGuide) buffers.push(wetGuide.buffer)
    if (bgv) buffers.push(bgv.buffer)
    if (backing) buffers.push(backing.buffer)
    if (pitch) buffers.push(pitch.hz.buffer, pitch.confidence.buffer)
    send({ stage, progress: 1 })
    send(
      {
        done: true,
        guide,
        wetGuide,
        bgv,
        backing,
        frames,
        pitch,
        engine: pitch?.method ?? (neural ? 'SwiftF0' : 'DSP'),
      },
      buffers,
    )
  } catch (error) {
    // Some WebViews expose shared memory but block nested workers. Return
    // the untouched PCM to a fresh single-thread worker without cloning it.
    if (starting) {
      const { left, right } = data
      send({ done: true, retry: true, left, right }, right ? [left.buffer, right.buffer] : [left.buffer])
      return
    }
    console.error(error)
    send({ error: error instanceof Error ? error.message : String(error) })
  }
}

self.onmessage = analyzeBlock
