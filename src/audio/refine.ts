import { transform } from './fft.ts'
import { clamp } from './core.ts'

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

// Hybrid reconstruction. Keep the separator's estimate when the bed is
// absent or the two estimates disagree strongly. When subtraction leaves
// little energy, attenuate instrumental leakage in the neural estimate.
// Reuse the mix scratch track for output, writing only finalized hops.
export function refineVocals(
  mix: Float32Array,
  guide: Float32Array,
  bed: Float32Array,
  delay: number,
  progress: (n: number) => void,
) {
  const { real, imag } = response(mix, bed, delay)
  const fft = transform(n)
  const delta = new Float32Array(n + 2),
    residual = vector(),
    voice = vector(),
    instrument = vector()
  const overlap = new Float32Array(n)
  for (let start = hop - n; start < mix.length; start += hop) {
    delta.set(fft.forward(mix, start).subarray(0, n + 2))
    const backing = fft.forward(bed, start + delay)
    for (let k = 0; k < bins; k++) {
      const j = k * 2,
        r = backing[j],
        i = backing[j + 1]
      const br = real[k] * r - imag[k] * i,
        bi = imag[k] * r + real[k] * i
      delta[j] -= br
      delta[j + 1] -= bi
      residual[k] = delta[j] ** 2 + delta[j + 1] ** 2
      instrument[k] = br * br + bi * bi
    }
    const sc = fft.forward(guide, start)
    for (let k = 0; k < bins; k++) voice[k] = sc[k * 2] ** 2 + sc[k * 2 + 1] ** 2
    let d = 0,
      v = 0,
      b = 0
    for (let k = -2; k < bins; k++) {
      if (k + 2 < bins) {
        d += residual[k + 2]
        v += voice[k + 2]
        b += instrument[k + 2]
      }
      if (k > 2) {
        d -= residual[k - 3]
        v -= voice[k - 3]
        b -= instrument[k - 3]
      }
      if (k < 0) continue
      const j = k * 2
      const covered = clamp(b / (b + 0.01 * v + 1e-7), 0, 1)
      const weight = 0.8 * covered * clamp((3 * v) / (v + d + 1e-8), 0, 1)
      const gain = 1 - covered * clamp((0.015 * b) / (d + 0.015 * b + 1e-8), 0, 0.9)
      sc[j] = gain * ((1 - weight) * sc[j] + weight * delta[j])
      sc[j + 1] = gain * ((1 - weight) * sc[j + 1] + weight * delta[j + 1])
    }
    const wave = fft.synthesize()
    for (let i = 0; i < n; i++) overlap[i] += wave[i]
    if (start >= 0)
      for (let i = 0; i < hop && start + i < mix.length; i++) {
        const value = overlap[i]
        if (!Number.isFinite(value)) return guide
        mix[start + i] = value
      }
    overlap.copyWithin(0, hop)
    overlap.fill(0, n - hop)
    if (start >= 0 && start % (hop * 128) === 0) progress(start / mix.length)
  }
  progress(1)
  return mix
}
