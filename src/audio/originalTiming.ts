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
function anchors(x: Float32Array, bed: Float32Array, line: Line, radius: number, size: number) {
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
  // Matching only an intro or a short excerpt cannot establish the clock
  // for cancellation over the entire song.
  if (inliers[inliers.length - 1].time - inliers[0].time < length * 0.6) return
  const mean = (fn: (p: Point) => number) => inliers.reduce((s, p) => s + fn(p), 0) / inliers.length
  if (mean((p) => p.strength) < 0.6) return
  const t = mean((p) => p.time),
    s = mean((p) => p.source)
  const slope = mean((p) => (p.source - s) * (p.time - t)) / mean((p) => (p.time - t) ** 2)
  const rate = Math.abs(slope - 1) * length < 0.45 ? 1 : slope
  const delay = s - t * rate
  // A majority may fit despite an edit partway through the song. Do not
  // extrapolate across multiple strong peaks that contradict this clock.
  const conflicts = points.filter(
    (p) => p.strength >= 0.6 && Math.abs(p.source - (delay + p.time * rate)) > 2 * tolerance,
  )
  if (conflicts.length >= 2) return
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
    // A short initial window limits smearing from clock drift. Verify the
    // resulting estimate over longer windows on the corrected sample clock.
    const radius = timing && seed === base ? 8192 : 49152
    const rough = consensus(anchors(x, bed, seed, radius, 2048), x.length, 5)
    if (!rough) continue
    const fit = consensus(anchors(x, bed, rough, 256, 8192), x.length, 1.1)
    if (!fit) continue
    // Leading or trailing silence is harmless, but a shortened track would
    // otherwise pass the unmodified mix through to pitch detection.
    const start = Math.max(0, Math.round(-fit.delay / fit.rate))
    const end = Math.min(x.length, Math.round((bed.length - fit.delay) / fit.rate))
    if (x.length - (end - start) > x.length * 0.05) {
      const audible = (v: number) => Math.abs(v) > 1e-4
      if (x.subarray(0, start).some(audible) || x.subarray(end).some(audible)) continue
    }
    const offset = -Math.round(fit.delay / fit.rate) / SR
    return { offset, rate: fit.rate }
  }
  // A musical match alone is insufficient for waveform cancellation.
}
