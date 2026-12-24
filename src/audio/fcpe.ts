import { SR, type GuidePitch } from './core.ts'
import { sample16From } from './dsp.ts'
import { transform } from './fft.ts'
import { loadModel, predict } from './models.ts'

const block = 512,
  context = 64,
  stride = block - 2 * context
// TorchFCPE's cent table is linearly spaced *including* both endpoints.
// Confidence is a sigmoid activation, not a calibrated voicing probability.
export function decodeFcpe(scores: Float32Array, offset: number) {
  let peak = 0
  for (let i = 0; i < 360; i++) {
    const v = scores[offset + i]
    if (!Number.isFinite(v)) throw Error('FCPE 출력값을 확인하세요.')
    if (v > scores[offset + peak]) peak = i
  }
  const confidence = scores[offset + peak]
  let sum = 0,
    mass = 0
  for (let i = peak - 4; i <= peak + 4; i++) {
    const j = Math.max(0, Math.min(359, i)),
      v = scores[offset + j]
    sum += v * j
    mass += v
  }
  return { confidence, hz: confidence > 0.006 ? 32.7 * (1975.5 / 32.7) ** (sum / mass / 359) : 0 }
}
// Compute only the new STFT columns for each 512-frame input. Retain one
// FFT window of history for reflection at the true end of the recording.
export function* fcpeWindows(guide: Float32Array) {
  const length = Math.round((guide.length * 16000) / SR)
  const count = Math.ceil(length / 160)
  const samples = new Float32Array(Math.min(length, block * 160 + 2048))
  const input = new Float32Array(block * 513),
    edge = new Float32Array(1024),
    fft = transform(1024)
  let position = ((length / 2) * SR) / 16000 - ((SR / 16000) * length) / 2
  let last = 0,
    previous = 0,
    base = 0,
    filled = 0
  for (let first = 0; first < count; first += stride) {
    const start = Math.max(0, Math.min(count - block, first - context))
    const stop = Math.min(count, start + block)
    const lo = Math.max(0, last * 160 - 1024)
    const hi = Math.min(length, (stop - 1) * 160 - 432 + 1024)
    samples.copyWithin(0, lo - base, filled - base)
    position = sample16From(guide, SR, position, samples.subarray(filled - lo, hi - lo))
    base = lo
    filled = hi
    const pcm = samples.subarray(0, hi - lo)
    input.copyWithin(0, (start - previous) * 513, (last - previous) * 513)
    for (let t = last; t < stop; t++) {
      const p = t * 160 - 432,
        pad = p < 0 || p + 1024 > length
      if (pad)
        for (let i = 0; i < 1024; i++) {
          const j = p + i
          edge[i] = pcm[(j < 0 ? -j : j >= length ? 2 * length - 2 - j : j) - lo] ?? 0
        }
      const z = pad ? fft.forward(edge, 0) : fft.forward(pcm, p - lo)
      for (let k = 0; k < 513; k++)
        input[(t - start) * 513 + k] = Math.sqrt(z[2 * k] ** 2 + z[2 * k + 1] ** 2 + 1e-9)
    }
    last = stop
    previous = start
    yield { input, start, first, end: stop === count ? count : first + stride }
    if (stop === count) break
  }
}

export async function detectFcpe(guide: Float32Array, progress: (n: number) => void) {
  const count = Math.ceil(Math.round((guide.length * 16000) / SR) / 160)
  const result: GuidePitch = {
    method: 'fcpe',
    solo: false,
    frameRate: 100,
    hz: new Float32Array(count),
    confidence: new Float32Array(count),
  }
  const session = await loadModel('fcpe')
  try {
    for (const { input, start, first, end } of fcpeWindows(guide)) {
      const scores = await predict(session, input, [1, block, 513], [1, block, 360])
      for (let t = first; t < end; t++) {
        const { hz, confidence } = decodeFcpe(scores, (t - start) * 360)
        result.hz[t] = hz
        result.confidence[t] = confidence
      }
      progress(end / count)
    }
    return result
  } finally {
    await session.release()
  }
}
