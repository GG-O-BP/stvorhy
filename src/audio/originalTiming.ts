import { SR } from './core.ts'
import { Correlation } from './correlation.ts'
import type { Match } from './match.ts'

type Point = { time: number; source: number; strength: number }
type Line = { delay: number; rate: number }

// Source index = delay + rate * original index. The playback offset uses the
// opposite sign and is expressed in seconds *after* rate correction.
function sample(x: Float32Array, t: number) {
  const i = Math.floor(t),
    f = t - i
  if (i < 1 || i + 2 >= x.length) return x[i] ?? 0
  const a = x[i - 1],
    b = x[i],
    c = x[i + 1],
    d = x[i + 2]
  return b + f * 0.5 * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}

export function correctClock(source: Float32Array, rate: number) {
  if (rate === 1) return source
  const result = new Float32Array(Math.round(source.length / rate))
  for (let i = 0; i < result.length; i++) result[i] = sample(source, i * rate)
  return result
}

// Independent, normalized waveform peaks refine the coarse musical match.
// This also works on short extracts where there are too few beats to match.
function anchors(x: Float32Array, bed: Float32Array, line: Line, radius: number) {
  const size = 8192
  const b = new Float32Array(size + 2 * radius)
  const correlation = new Correlation(size, b.length)
  const points: Point[] = []
  const count = Math.min(21, Math.floor(x.length / size))
  for (let k = 0; k < count; k++) {
    const time = Math.floor((x.length * (k + 0.5)) / count)
    const middle = line.delay + time * line.rate
    if (middle < 0 || middle >= bed.length) continue
    const start = middle - (radius + size / 2) * line.rate
    for (let i = 0; i < b.length; i++) b[i] = sample(bed, start + i * line.rate)
    correlation.compute(x.subarray(time - size / 2, time + size / 2), b)
    let best = 0,
      lag = 0
    for (let j = 0; j <= radius * 2; j++) {
      const value = Math.abs(correlation.fit(j, 1e-8))
      if (value > best) {
        best = value
        lag = j
      }
    }
    if (best < 0.5) continue
    // A sustained tone can have dozens of indistinguishable peaks.
    let other = 0
    for (let j = 0; j <= radius * 2; j++)
      if (Math.abs(j - lag) > 80) other = Math.max(other, Math.abs(correlation.fit(j, 1e-8)))
    if (other > best * 0.985) continue
    const left = Math.abs(correlation.fit(lag - 1)),
      right = Math.abs(correlation.fit(lag + 1))
    const fine = Math.max(-0.5, Math.min(0.5, (right - left) / (2 * (2 * best - left - right) + 1e-12)))
    points.push({ time, source: middle + (lag + fine - radius) * line.rate, strength: best })
  }
  return points
}

function consensus(points: Point[], length: number, tolerance: number) {
  let inliers: Point[] = []
  for (const a of points)
    for (const b of points) {
      if (b.time - a.time < length * 0.35) continue
      const rate = (b.source - a.source) / (b.time - a.time)
      if (Math.abs(rate - 1) > 0.02) continue
      const fit = points.filter((p) => Math.abs(p.source - a.source - (p.time - a.time) * rate) < tolerance)
      if (fit.length > inliers.length) inliers = fit
    }
  if (inliers.length < Math.max(4, points.length * 0.65)) return
  const mean = (fn: (p: Point) => number) => inliers.reduce((s, p) => s + fn(p), 0) / inliers.length
  if (mean((p) => p.strength) < 0.6) return
  const t = mean((p) => p.time),
    s = mean((p) => p.source)
  const slope = mean((p) => (p.source - s) * (p.time - t)) / mean((p) => (p.time - t) ** 2)
  const rate = Math.abs(slope - 1) * length < 0.45 ? 1 : slope
  const delay = s - t * rate
  return { rate, delay: Math.abs(Math.round(delay) - delay) < 0.15 ? Math.round(delay) : delay }
}

export function originalTiming(x: Float32Array, bed: Float32Array, coarse: Match) {
  const timing = coarse.timing
  const base = timing
    ? { rate: timing.rate, delay: -timing.offset * SR * timing.rate }
    : { rate: 1, delay: 0 }
  const seeds = [base]
  if (timing && (base.rate !== 1 || Math.abs(base.delay) > 8192)) seeds.push({ rate: 1, delay: 0 })
  for (const seed of seeds) {
    const rough = consensus(anchors(x, bed, seed, timing && seed === base ? 8192 : 49152), x.length, 5)
    if (!rough) continue
    const fit = consensus(anchors(x, bed, rough, 256), x.length, 1.1)
    if (!fit) continue
    const offset = -Math.round(fit.delay / fit.rate) / SR
    return { offset, rate: fit.rate, precise: true }
  }
  // A time-stretched export may align musically but lack the phase
  // agreement required for cancellation. Correct playback only.
  if (timing && (coarse.padding || coarse.sections >= 3)) return { ...timing, precise: false }
}
