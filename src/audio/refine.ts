import { transform } from './fft.ts'
import { SR } from './core.ts'
import { match, signature } from './match.ts'
import { correctClock, originalTiming } from './originalTiming.ts'

// Both tracks are already on the same sample clock. Estimate the complex
// EQ/gain between masters instead of subtracting the raw instrumental.
const n = 4096,
  hop = n / 4,
  bins = n / 2 + 1
const vector = () => new Float64Array(bins)
function neighborhood(x: Float64Array, radius: number) {
  const out = vector()
  let sum = 0
  for (let i = -radius; i < bins; i++) {
    if (i + radius < bins) sum += x[i + radius]
    if (i > radius) sum -= x[i - radius - 1]
    if (i >= 0) out[i] = sum
  }
  return out
}

function response(mix: Float32Array, bed: Float32Array, delay: number) {
  const fft = transform(n)
  const source = new Float32Array(n + 2)
  const real = vector(),
    imag = vector()
  const first = Math.max(0, -delay),
    last = Math.min(mix.length, bed.length - delay) - n
  const stride = Math.max(hop, Math.ceil((last - first) / 1800))
  // Two robust refits suppress the bias from vocal-dominant bins. Pool
  // adjacent frequencies to avoid fitting individual notes or codec holes.
  for (let pass = 0; pass < 3; pass++) {
    const crossR = vector(),
      crossI = vector(),
      power = vector()
    for (let start = first; start <= last; start += stride) {
      source.set(fft.forward(mix, start).subarray(0, n + 2))
      const backing = fft.forward(bed, start + delay)
      for (let k = 0; k < bins; k++) {
        const j = 2 * k,
          br = backing[j],
          bi = backing[j + 1]
        const xr = source[j],
          xi = source[j + 1]
        const p = br * br + bi * bi
        const r = real[k] * br - imag[k] * bi,
          i = imag[k] * br + real[k] * bi
        const error = (xr - r) ** 2 + (xi - i) ** 2
        const w = pass ? 1 / (1 + error / (0.04 * (r * r + i * i) + 1e-6)) : 1
        power[k] += w * p
        crossR[k] += w * (xr * br + xi * bi)
        crossI[k] += w * (xi * br - xr * bi)
      }
    }
    const p = neighborhood(power, 5),
      r = neighborhood(crossR, 5),
      i = neighborhood(crossI, 5)
    for (let k = 0; k < bins; k++) {
      real[k] = r[k] / (p[k] + 1e-8)
      imag[k] = i[k] / (p[k] + 1e-8)
    }
  }
  return { real, imag }
}

// The input mix and the clock-corrected instrumental are the only sources.
// Suppress small residuals in bins dominated by the fitted accompaniment.
function subtractBacking(mix: Float32Array, bed: Float32Array, delay: number, progress: (n: number) => void) {
  const { real, imag } = response(mix, bed, delay)
  const fft = transform(n)
  const original = new Float32Array(n + 2)
  const residual = vector(),
    instrument = vector()
  const overlap = new Float32Array(n)
  const guide = new Float32Array(mix.length)
  for (let start = hop - n; start < mix.length; start += hop) {
    // Both transforms share one FFT workspace. Preserve the mix first.
    original.set(fft.forward(mix, start).subarray(0, n + 2))
    const spectrum = fft.forward(bed, start + delay)
    for (let k = 0; k < bins; k++) {
      const j = k * 2,
        r = spectrum[j],
        i = spectrum[j + 1]
      const br = real[k] * r - imag[k] * i,
        bi = imag[k] * r + real[k] * i
      spectrum[j] = original[j] - br
      spectrum[j + 1] = original[j + 1] - bi
      residual[k] = spectrum[j] ** 2 + spectrum[j + 1] ** 2
      instrument[k] = br * br + bi * bi
    }
    // Smooth the mask across five adjacent bins without allocating per hop.
    let d = 0,
      b = 0
    for (let k = -2; k < bins; k++) {
      if (k + 2 < bins) {
        d += residual[k + 2]
        b += instrument[k + 2]
      }
      if (k > 2) {
        d -= residual[k - 3]
        b -= instrument[k - 3]
      }
      if (k < 0) continue
      const leakage = 0.01 * Math.max(0, b)
      const gain = 1 - (0.9 * leakage) / (Math.max(0, d) + leakage + 1e-8)
      spectrum[2 * k] *= gain
      spectrum[2 * k + 1] *= gain
    }
    const wave = fft.synthesize()
    for (let i = 0; i < n; i++) overlap[i] += wave[i]
    if (start >= 0)
      for (let i = 0; i < hop && start + i < mix.length; i++) {
        const value = overlap[i]
        if (!Number.isFinite(value)) throw Error('반주 상쇄 결과가 올바르지 않습니다.')
        guide[start + i] = value
      }
    overlap.copyWithin(0, hop)
    overlap.fill(0, n - hop)
    if (start >= 0 && start % (hop * 128) === 0) progress(start / mix.length)
  }
  progress(1)
  return guide
}

export function isolateOriginal(
  mix: Float32Array,
  backing: Float32Array,
  report: (stage: string, progress: number) => void,
) {
  const status = (n: number) => report('반주 타이밍 자동 보정', n)
  const song = signature(mix, (n) => status(n * 0.2))
  const bed = signature(backing, (n) => status(0.2 + n * 0.2))
  const coarse = match(song, bed, 60, (n) => status(0.4 + n * 0.3))
  const timing = originalTiming(mix, backing, coarse)
  if (!timing) throw Error('반주를 정확히 맞출 수 없어 분석을 중단했습니다. 원곡과 반주 파일을 확인하세요.')
  const supplied = correctClock(backing, timing.rate)
  const delay = -Math.round(timing.offset * SR)
  status(1)
  const progress = (n: number) => report('동일 반주 상쇄로 보컬 분리', n)
  progress(0)
  const guide = subtractBacking(mix, supplied, delay, (n) => progress(n * 0.9))
  // Preserve a backing-only signature on the guide clock for later replacement.
  // The worker owns the mix buffer and no longer needs its original samples.
  for (let i = 0; i < mix.length; i++) mix[i] = supplied[i + delay] ?? 0
  const reference = signature(mix, (n) => progress(0.9 + 0.1 * n))
  progress(1)
  return { guide, supplied, reference, timing }
}
