import { SR, type GuidePitch } from './core.ts'
import { sample16 } from './dsp.ts'
import { loadModel, predict } from './models.ts'
import { sameSamples } from './blocks.ts'

const bins = 360
const hop = 160
const rate = 100
const stride = 640
const context = 96
// F1 within 50 cents after SC-Former on the MIR-1K subset in docs/import-methods.md.
const voicingThreshold = 0.5

// RMVPE reports independent saliences, not a probability distribution.
// The model's pitch scale is relative to 10 Hz, in steps of 20 cents.
export function decodeRmvpe(scores: Float32Array, index: number, threshold = voicingThreshold) {
  const start = index * bins
  if (start < 0 || start + bins > scores.length) throw Error('RMVPE 시간축을 확인할 수 없습니다.')
  let peak = 0
  for (let i = 0; i < bins; i++) {
    const x = scores[start + i]
    if (!Number.isFinite(x)) throw Error('RMVPE 검출값이 올바르지 않습니다.')
    if (x > scores[start + peak]) peak = i
  }
  const confidence = scores[start + peak]
  if (confidence <= threshold) return { hz: 0, confidence }
  let total = 0,
    mass = 0
  for (let i = Math.max(0, peak - 4); i <= Math.min(peak + 4, bins - 1); i++) {
    const w = Math.max(0, scores[start + i])
    total += w * i
    mass += w
  }
  return { hz: 10 * 2 ** ((1997.3794084376191 + (20 * total) / mass) / 1200), confidence }
}

export async function rmvpeBlocks(
  guide: Float32Array,
  run: (pcm: Float32Array) => Promise<Float32Array>,
  progress: (fraction: number) => void,
  threshold = voicingThreshold,
) {
  const count = Math.ceil(guide.length / (SR / rate))
  const pitch: GuidePitch = {
    hz: new Float32Array(count),
    confidence: new Float32Array(count),
    frameRate: rate,
    solo: false,
    method: 'rmvpe',
  }
  // The graph includes its own centred STFT. Align the pooling grid (32
  // frames), give both directions of the GRU context and keep only the core.
  let previous: { pcm: Float32Array; first: number; offset: number; size: number } | undefined
  for (let first = 0; first < count; first += stride) {
    const last = Math.min(first + stride, count)
    const lo = Math.max(0, first - context)
    const hi = Math.min(count, last + context)
    const length = Math.max(
      1600,
      Math.min((hi - lo) * hop, Math.ceil((guide.length * 16000) / SR) - lo * hop),
    )
    const center = ((lo * hop + length / 2) * SR) / 16000
    const pcm = sample16(guide, SR, center, new Float32Array(length))
    const offset = first - lo,
      size = last - first
    if (previous && previous.offset === offset && previous.size === size && sameSamples(previous.pcm, pcm)) {
      pitch.hz.copyWithin(first, previous.first, previous.first + size)
      pitch.confidence.copyWithin(first, previous.first, previous.first + size)
    } else {
      const scores = await run(pcm)
      for (let i = first; i < last; i++) {
        const { hz, confidence } = decodeRmvpe(scores, i - lo, threshold)
        pitch.hz[i] = hz
        pitch.confidence[i] = confidence
      }
      previous = { pcm, first, offset, size }
    }
    progress(last / count)
  }
  return pitch
}

export async function detectRmvpe(guide: Float32Array, progress: (fraction: number) => void) {
  const model = await loadModel('rmvpe')
  try {
    return await rmvpeBlocks(
      guide,
      (pcm) => predict(model, pcm, [1, pcm.length], [1, 1 + Math.floor(pcm.length / hop), bins]),
      progress,
    )
  } finally {
    await model.release()
  }
}
