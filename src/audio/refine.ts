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
function neighborhood(x: Float64Array, radius: number, out = vector()) {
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

// Global EQ is a prior. A one-sample timing error rotates the phase by
// 90 degrees at 11 kHz, so even a good clock fit needs a local correction.
// Share a complex gain over nearby bins instead of fitting each note.
function localResponse(base: ReturnType<typeof response>) {
  const real = vector(),
    imag = vector()
  const power = vector(),
    crossR = vector(),
    crossI = vector()
  const p = vector(),
    r = vector(),
    i = vector()
  const result = { real, imag }
  return (source: Float32Array, bed: Float32Array) => {
    for (let pass = 0; pass < 2; pass++) {
      const estimate = pass ? result : base
      for (let k = 0; k < bins; k++) {
        const j = 2 * k
        const xr = source[j],
          xi = source[j + 1],
          br = bed[j],
          bi = bed[j + 1]
        const b = br * br + bi * bi
        const x = xr * xr + xi * xi
        const t = estimate.real[k],
          u = estimate.imag[k]
        const error = (xr - t * br + u * bi) ** 2 + (xi - t * bi - u * br) ** 2
        // First normalize level, then discount outliers (especially vocals).
        const w = 1 / ((pass ? 0.005 : 1) * (x + b) + error + 1e-6)
        power[k] = w * b
        crossR[k] = w * (xr * br + xi * bi)
        crossI[k] = w * (xi * br - xr * bi)
      }
      // ±48 bins is about half a kHz. When the reference is quiet or
      // unrelated in this band, fall back to the song-wide EQ.
      neighborhood(power, 48, p)
      neighborhood(crossR, 48, r)
      neighborhood(crossI, 48, i)
      const prior = pass ? 8 : 4
      for (let k = 0; k < bins; k++) {
        real[k] = (r[k] + prior * base.real[k]) / (p[k] + prior)
        imag[k] = (i[k] + prior * base.imag[k]) / (p[k] + prior)
      }
    }
    return result
  }
}

// This score is 2 Re(X conj(B)) / (|X|² + |B|²), with the cross term
// recovered from the residual energy. Opposite phase or an absent reference
// means zero agreement, even when the two notes occupy the same frequency.
function agreement(mix: number, backing: number, residual: number) {
  const joint = mix + backing
  return joint > 1e-8 ? Math.max(0, 1 - Math.max(0, residual) / joint) : 0
}

// Keep only one frame and a fixed set of running sums on mobile.
function canceller(base: ReturnType<typeof response>) {
  const adapt = localResponse(base)
  let mostlyBacking = 0
  const mixture = vector(),
    residual = vector(),
    instrument = vector()
  const mixBand = vector(),
    residualBand = vector(),
    backingBand = vector()
  return (original: Float32Array, spectrum: Float32Array) => {
    const { real, imag } = adapt(original, spectrum)
    let mismatch = 0,
      weight = 0,
      total = 0,
      difference = 0,
      reference = 0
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
      mixture[k] = original[j] ** 2 + original[j + 1] ** 2
      if (k === 0) continue
      const w = instrument[k] / (instrument[k] + 1e-4)
      mismatch += (w * residual[k]) / (residual[k] + 0.002 * instrument[k] + 1e-8)
      weight += w
      total += mixture[k]
      difference += residual[k]
      reference += instrument[k]
    }

    // A silent mix must stay silent, even if the backing extends into it.
    // Individual bins can be quiet because the two sources cancel there.
    if (total === 0) {
      mostlyBacking = 0
      spectrum.fill(0)
      return
    }
    // Preserve weak voices when direct subtraction already works. Apply
    // stronger suppression only for widespread mismatch (e.g. lossy audio).
    const strength = (mismatch / (weight + 1e-8)) ** 5
    // Protect syllable endings. Increase suppression only after about
    // 280 ms of sustained agreement, and release immediately on a new voice.
    const overall = agreement(total, reference, difference)
    mostlyBacking = Math.min(1, mostlyBacking + hop / (SR * 0.28), Math.max(0, (overall - 0.94) / 0.04))
    neighborhood(residual, 3, residualBand)
    neighborhood(instrument, 3, backingBand)
    neighborhood(mixture, 3, mixBand)
    for (let k = 0; k < bins; k++) {
      // Require agreement both at the bin and over its neighbours. Spare
      // distinct partials, breaths and consonants inside an otherwise loud band.
      const band = agreement(mixBand[k], backingBand[k], residualBand[k])
      const center = agreement(mixture[k], instrument[k], residual[k])
      const local = band * center
      const common = local ** 3
      const shared = Math.min(1, 1.6 * local)
      const gain = 1 - 0.99 * strength * (common + (1 - common) * mostlyBacking * shared)
      spectrum[2 * k] *= gain
      spectrum[2 * k + 1] *= gain
    }
  }
}

function subtractBacking(mix: Float32Array, bed: Float32Array, delay: number, progress: (n: number) => void) {
  const cancel = canceller(response(mix, bed, delay))
  const fft = transform(n)
  const original = new Float32Array(n + 2)
  const overlap = new Float32Array(n)
  const guide = new Float32Array(mix.length)
  for (let start = hop - n; start < mix.length; start += hop) {
    // Both transforms share one FFT workspace. Preserve the mix first.
    original.set(fft.forward(mix, start).subarray(0, n + 2))
    cancel(original, fft.forward(bed, start + delay))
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
