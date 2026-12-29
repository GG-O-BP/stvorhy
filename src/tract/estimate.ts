import { SR, clamp, type Frame } from '../audio/core.ts'
import { transform } from '../audio/fft.ts'
import { invert, resting } from './inversion.ts'
import atlas from './atlas.json' with { type: 'json' }

// JD3 coordinates in cm. Upper wall, lower wall, tongue, epiglottis,
// then the left halves of the upper and lower lip openings in front view.
export const reference = Float32Array.from(atlas.rest)
const poses = Object.values(atlas.bank)
const size = 2048
const bands = 32
const centers = Array.from({ length: bands }, (_, i) => (i + 1) * 125)
const filters = [1, 1.12, 0.94, 1.24].map((scale) =>
  centers.map((hz) => {
    const start = Math.max(1, Math.floor(((hz - 250) * scale * size) / SR))
    const end = Math.ceil(((hz + 250) * scale * size) / SR)
    const weights = Float32Array.from(
      { length: end - start },
      (_, j) => Math.max(0, 1 - Math.abs(((start + j) * SR) / (scale * size) - hz) / 250) ** 2,
    )
    return { start, weights }
  }),
)

function envelope(bins: Float32Array, filter: (typeof filters)[number]) {
  const values = new Float32Array(bands)
  let peak = 0
  for (let i = 0; i < bands; i++) {
    const { start, weights } = filter[i]
    let sum = 0
    for (let j = 0; j < weights.length; j++) {
      const k = (start + j) * 2
      sum += (bins[k] ** 2 + bins[k + 1] ** 2) * weights[j]
    }
    values[i] = sum
    peak = Math.max(peak, sum)
  }
  if (!(peak > 0)) return
  let mean = 0
  for (let i = 0; i < bands; i++) {
    values[i] = Math.log(values[i] / peak + 1e-6) + 2 * Math.log(centers[i])
    mean += values[i] / bands
  }
  let variance = 0
  for (let i = 0; i < bands; i++) variance += (values[i] - mean) ** 2 / bands
  if (!(variance > 0)) return
  const std = Math.sqrt(variance)
  for (let i = 0; i < bands; i++) values[i] = (values[i] - mean) / std
  return values
}

// A pitch detector can lock onto a tuning fork or a whistle. Require separate
// spectral peaks, independent of overall gain, and check them against live F0.
function partials(bins: Float32Array, pitch?: number) {
  const power = (i: number) => bins[2 * i] ** 2 + bins[2 * i + 1] ** 2
  const limit = Math.ceil((6000 * size) / SR)
  let peak = 0
  for (let i = 2; i < limit; i++) peak = Math.max(peak, power(i))
  if (!(peak > 0)) return 0
  let total = 0,
    aligned = 0,
    distinct = 0,
    last = 0
  for (let i = 2; i < limit; i++) {
    const energy = power(i)
    if (energy < peak * 0.0005 || energy < power(i - 1) || energy <= power(i + 1)) continue
    total += energy
    const hz = (i * SR) / size
    const harmonic = pitch ? Math.round(hz / pitch) : i
    if (!harmonic || (pitch && Math.abs(hz - harmonic * pitch) > Math.max(25, 0.025 * hz))) continue
    aligned += energy
    if (last !== harmonic) distinct++
    last = harmonic
  }
  if (distinct < 2 || !total || aligned / total < 0.58) return 0
  return Math.min(1, distinct / 4) * (aligned / total)
}

// A soft match preserves intermediate articulations between references.
export function analyze(samples: Float32Array, end: number, pitch?: number) {
  if (end < size || end > samples.length) return
  const bins = transform(size).forward(samples, end - size)
  const harmonics = partials(bins, pitch)
  if (!harmonics) return
  const scores = new Float32Array(poses.length).fill(-Infinity)
  const spectrum = envelope(bins, filters[0])
  if (!spectrum) return
  for (const filter of filters) {
    const input = filter === filters[0] ? spectrum : envelope(bins, filter)
    if (!input) return
    for (let i = 0; i < poses.length; i++) {
      for (const spectrum of poses[i].spectra) {
        let dot = 0
        for (let j = 0; j < bands; j++) dot += input[j] * spectrum[j]
        scores[i] = Math.max(scores[i], dot / bands)
      }
    }
  }
  const peak = Math.max(...scores)
  if (!(peak >= 0.52)) return
  const weights = scores.map((score) => Math.exp((score - peak) * 22))
  const total = weights.reduce((a, b) => a + b)
  const points = new Float32Array(reference.length)
  let mismatch = 0
  for (let i = 0; i < weights.length; i++) {
    const weight = weights[i] / total
    const { shape, disagreement } = poses[i]
    mismatch += disagreement * weight
    for (let j = 0; j < points.length; j++) points[j] += shape[j] * weight
  }
  // Strength controls display emphasis only, never a score of the singer.
  const strength = (clamp((peak - 0.52) / 0.38, 0, 1) * harmonics) / (1 + 0.28 * mismatch)
  if (!pitch) return { shape: points, spectrum, strength, motion: resting }
  const fit = invert(samples, end, pitch)
  if (!fit || fit.trust < 0.18) return
  // Retain the broad vowel prior for the oral front. Do not transfer the
  // atlas's closed velic port or vowel-dependent larynx height back in.
  const shape = fit.shape.map((v, i) => {
    const k = i >> 1
    const lip = k >= 106 || (k >= 28 && k <= 33) || (k >= 54 && k <= 61)
    const tip = k >= 78 && k <= 98
    const w = lip ? 0.38 : tip ? 0.24 : 0
    return v * (1 - w) + points[i] * w
  })
  return { shape, spectrum, strength: strength * Math.sqrt(fit.trust), motion: fit.motion }
}

export function estimate(samples: Float32Array, end: number) {
  return analyze(samples, end)?.shape
}

const opening = (p: Float32Array) => p[229] - p[247]
const dorsum = (p: Float32Array) => p[165]

export function changed(from: Float32Array, to: Float32Array) {
  return (
    Math.abs(opening(from) - opening(to)) > 0.35 ||
    Math.abs(dorsum(from) - dorsum(to)) > 0.4 ||
    Math.abs(from[188] - to[188]) > 0.55 ||
    Math.abs(from[1] - to[1]) > 0.5 ||
    Math.abs(from[19] - to[19]) > 0.25
  )
}

// JD3 centimetres. Bound a late or conflicting model correction by the
// displacement of the velum, pharynx, tongue, jaw and lips.
export function combine(anchor: Float32Array, direct: Float32Array) {
  let deviation = Math.abs(opening(anchor) - opening(direct)) / 0.23
  for (let i = 0; i < anchor.length; i += 2) {
    const distance = Math.hypot(anchor[i] - direct[i], anchor[i + 1] - direct[i + 1])
    deviation = Math.max(deviation, distance / 0.45)
  }
  const agreement = 1 / (1 + deviation * deviation)
  return { shape: blend(anchor, direct, 0.65 * agreement), agreement }
}

export function voiced(frame: Frame | undefined, time: number, gate: number) {
  return (
    !!frame && frame.hz > 0 && frame.level >= gate && !frame.leak && time >= frame.t && time - frame.t < 0.14
  )
}

export function blend(from: Float32Array, to: Float32Array, amount: number) {
  const mix = clamp(amount, 0, 1)
  return from.map((v, i) => v + (to[i] - v) * mix)
}
