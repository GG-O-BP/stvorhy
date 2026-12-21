import { warpPath } from './warp.ts'
import { SR, clamp, midi } from './core.ts'
import { transform } from './fft.ts'

// Source frame = (guide frame - offset) * rate. Both axes are original
// audio, before the common practice tempo and transposition are applied.
export type Signature = {
  samples: number
  leadingZeros: number
  onsets: Float32Array
  chroma: Float32Array
  attack: Float32Array
  tuning: number
  concentration: number
}
export type Match = {
  timing?: { offset: number; rate: number }
  key?: number
  cents?: number
  sections: number
  padding?: boolean
}

const fps = 50
const hop = SR / fps
const fftSize = 2048
const decimate = 4

// A compact reference also works after the user replaces the separated
// accompaniment. Keep only pitch classes and transient strength, never PCM.
export function signature(samples: Float32Array, progress?: (n: number) => void): Signature {
  const count = Math.ceil(samples.length / hop)
  const attack = new Float32Array(count)
  const chroma = new Float32Array(count * 12)
  const energy = new Float32Array(count)
  // Keep quarter-semitone bins only while measuring the tuning of each
  // file. A note close to 50 cents must not split the vote for its key.
  const fine = new Float32Array(count * 48)
  const fft = transform(fftSize)
  const mag = new Float32Array(520)
  const prev = new Float32Array(mag.length)
  const signal = new Float32Array(Math.floor(samples.length / decimate))
  for (let i = 0, j = 0; i < signal.length; i++, j += decimate)
    signal[i] = (samples[j] + samples[j + 1] + samples[j + 2] + samples[j + 3]) * 0.25
  let x = 0,
    y = 0,
    weight = 0,
    loudest = 0
  for (let i = 0; i < count; i++) {
    if (!(i % 128)) progress?.(i / count)
    const bins = fft.forward(signal, Math.round((i * hop) / decimate) - fftSize / 2)
    let max = 0,
      flux = 0
    for (let j = 9; j < mag.length; j++) {
      const value = Math.sqrt(bins[2 * j] ** 2 + bins[2 * j + 1] ** 2)
      mag[j] = value
      max = Math.max(max, value)
      flux += Math.max(0, value - prev[j])
      prev[j] = value
    }
    attack[i] = flux
    loudest = Math.max(loudest, max)
    energy[i] = max
    if (max < 0.01) continue
    for (let j = 12; j < 340; j++) {
      const peak = mag[j]
      if (peak < max * 0.07 || peak <= mag[j - 1] || peak < mag[j + 1]) continue
      // Fit a parabola to log magnitudes between bins. A circular mean
      // separates a common tuning error from the twelve possible keys.
      const l = Math.log(Math.max(1e-8, mag[j - 1] / peak))
      const r = Math.log(Math.max(1e-8, mag[j + 1] / peak))
      const note = midi(((j + (0.5 * (l - r)) / (l + r)) * SR) / (decimate * fftSize))
      const w = peak / Math.sqrt(j)
      const k = Math.floor(note * 4)
      fine[i * 48 + (k % 48)] += w * (1 - (note * 4 - k))
      fine[i * 48 + ((k + 1) % 48)] += w * (note * 4 - k)
      x += w * Math.cos(2 * Math.PI * note)
      y += w * Math.sin(2 * Math.PI * note)
      weight += w
    }
  }
  const concentration = Math.hypot(x, y) / (weight || 1)
  const tuning = concentration > 0.38 ? Math.atan2(y, x) / (2 * Math.PI) : 0
  const levels = energy.slice().sort()
  const gate = Math.max(0.01, Math.min(loudest * 0.04, levels[Math.floor(0.95 * count)] * 0.09))
  // Local scaling keeps the quieter verse useful beside a loud chorus.
  const flux = attack.slice()
  let sum = 0
  for (let i = -fps; i < count; i++) {
    sum += (flux[i + fps] ?? 0) - (flux[i - fps - 1] ?? 0)
    if (i < 0) continue
    attack[i] = energy[i] < gate ? 0 : clamp((flux[i] * (2 * fps + 1)) / (sum + 0.001) - 1, 0, 6)
    const from = i * 12
    for (let k = 0; k < 48; k++) {
      const w = fine[4 * from + k]
      if (!w) continue
      const pitch = k / 4 - tuning + 12
      const j = Math.floor(pitch)
      chroma[from + (j % 12)] += w * (1 - (pitch - j))
      chroma[from + ((j + 1) % 12)] += w * (pitch - j)
    }
    let norm = 0
    for (let k = from; k < from + 12; k++) norm += chroma[k] ** 2
    const scale = norm && energy[i] >= gate ? 1 / Math.sqrt(norm) : 0
    for (let k = from; k < from + 12; k++) chroma[k] *= scale
  }
  let leadingZeros = 0
  while (leadingZeros < samples.length && !samples[leadingZeros]) leadingZeros++
  return {
    samples: samples.length,
    leadingZeros,
    onsets: attacks(samples),
    chroma,
    attack,
    tuning,
    concentration,
  }
}

type Line = { rate: number; intercept: number; shift: number; score: number }
function grid(a: Signature, stride: number) {
  const n = Math.ceil(a.attack.length / stride)
  const curve = new Float32Array(n * 12),
    mean = new Float32Array(12)
  let used = 0
  for (let i = 0; i < n; i++) {
    let total = 0
    for (let j = i * stride; j < Math.min((i + 1) * stride, a.attack.length); j++)
      for (let k = 0; k < 12; k++) curve[i * 12 + k] += a.chroma[j * 12 + k]
    for (let k = 0; k < 12; k++) total += curve[i * 12 + k] ** 2
    if (!total) continue
    used++
    for (let k = 0; k < 12; k++) mean[k] += curve[i * 12 + k] /= Math.sqrt(total)
  }
  for (let k = 0; k < 12; k++) mean[k] /= used || 1
  // Correlate the changes, suppressing sustained bass, drones and key bias.
  const active: number[] = []
  for (let i = 0; i < n; i++) {
    let norm = 0
    for (let k = 0; k < 12; k++) norm += curve[i * 12 + k] ** 2
    if (!norm) continue
    norm = 0
    for (let k = 0; k < 12; k++) norm += (curve[i * 12 + k] -= mean[k]) ** 2
    if (norm > 0.03) active.push(i)
  }
  return { curve, active, n }
}

// Compare all cyclic transpositions. At the coarse scale, sample at most
// 112 distinct points and cache their similarity rows, independent of rate.
// The search is bounded even for long songs. No full N by M matrix.
function search(a: Signature, b: Signature, limit: number, progress?: (n: number) => void) {
  const stride = Math.max(8, Math.ceil(a.attack.length / 520))
  const g = grid(a, stride),
    m = grid(b, stride)
  if (g.active.length < 8 || m.active.length < 8) return
  const points = Array.from(
    { length: Math.min(g.active.length, 112) },
    (_, i) => g.active[Math.floor(((i + 0.5) * g.active.length) / Math.min(g.active.length, 112))],
  )
  const delta = 1 / Math.max(40, g.n)
  const span = Math.min(Math.ceil((limit * fps * 1.3) / stride), Math.max(g.n, m.n))
  const scores = new Float32Array(span * 2 + 1)
  const sim = new Float32Array(points.length * m.n)
  let candidate: Line | undefined
  for (let shift = 0; shift < 12; shift++) {
    progress?.(shift / 12)
    for (let i = 0; i < points.length; i++) {
      const p = points[i] * 12
      for (let j = 0; j < m.n; j++) {
        let dot = 0
        for (let k = 0; k < 12; k++) dot += g.curve[p + ((k + shift) % 12)] * m.curve[j * 12 + k]
        sim[i * m.n + j] = dot
      }
    }
    for (let r = -Math.floor(0.3 / delta); r <= Math.floor(0.3 / delta); r++) {
      const rate = 1 + r * delta
      const radius = Math.min(span, Math.ceil((limit * fps * rate) / stride))
      const lo = Math.max(-radius, Math.floor(-0.48 * g.n * rate))
      const hi = Math.min(radius, Math.ceil(m.n - 0.52 * g.n * rate))
      if (lo > hi) continue
      scores.fill(0, span + lo, span + hi + 1)
      for (let i = 0; i < points.length; i++) {
        const center = Math.round((points[i] + 0.5) * rate - 0.5)
        const base = i * m.n + center
        const end = Math.min(hi, m.n - 1 - center)
        for (let d = Math.max(lo, -center); d <= end; d++) scores[span + d] += sim[base + d]
      }
      let best = lo
      for (let d = lo + 1; d <= hi; d++) if (scores[span + d] > scores[span + best]) best = d
      const score = scores[span + best] / points.length
      if (!candidate || score > candidate.score) candidate = { rate, intercept: best * stride, shift, score }
    }
  }
  return candidate
}

type Point = { t: number; source: number; strength: number; unique: boolean }

// Free start/end inside each individual section, independent of the global
// boundaries. Compare with a competing beat as well as the proposed line.
function locate(a: Signature, b: Signature, line: Line, from: number, to: number, radius: number) {
  const values = new Float32Array(2 * radius + 1)
  let best = -Infinity,
    lag = 0
  const skip = Math.max(1, Math.ceil((to - from) / 450))
  let count = 0
  const indices: number[] = []
  let mid = 0
  for (let i = from; i < to; i += skip) {
    let total = 0
    for (let k = 0; k < 12; k++) total += a.chroma[i * 12 + k]
    if (!total) continue
    count++
    indices.push(i)
    mid += i
  }
  if (count < 15) return
  for (let d = -radius; d <= radius; d++) {
    let sum = 0,
      hits = 0,
      x = 0,
      y = 0,
      coverage = 0
    for (const i of indices) {
      const j = Math.round(i * line.rate + line.intercept) + d
      if (j < 0 || j >= b.attack.length) continue
      coverage++
      let dot = 0
      for (let k = 0; k < 12; k++) dot += a.chroma[i * 12 + ((k + line.shift) % 12)] * b.chroma[j * 12 + k]
      sum += dot
      const u = a.attack[i],
        v = b.attack[j]
      hits += u * v
      x += u * u
      y += v * v
    }
    const score = sum / count + (0.36 * (hits / Math.sqrt(1 + x * y)) * coverage) / count
    values[radius + d] = score
    if (score > best) {
      best = score
      lag = d
    }
  }
  let other = 0
  for (let d = -radius; d <= radius; d++)
    if (Math.abs(d - lag) > 0.22 * fps) other = Math.max(other, values[radius + d])
  const left = values[radius + lag - 1],
    right = values[radius + lag + 1]
  const fine = best > left && best > right ? (0.5 * (right - left)) / (2 * best - left - right) : 0
  const t = mid / count,
    source = t * line.rate + line.intercept + lag + fine
  return { t, source, strength: best, unique: best - other > 0.04 }
}

function fit(points: Point[], line: Line, tolerance: number) {
  const chosen = points.filter(
    (p) => Math.abs(p.source - p.t * line.rate - line.intercept) < tolerance && p.strength > 0.23,
  )
  if (chosen.length < 2) return
  const t = chosen.reduce((sum, p) => sum + p.t, 0) / chosen.length
  const m = chosen.reduce((sum, p) => sum + p.source, 0) / chosen.length
  let xy = 0,
    xx = 0
  for (const p of chosen) {
    xy += (p.source - m) * (p.t - t)
    xx += (p.t - t) ** 2
  }
  const rate = xy / xx
  if (!(rate >= 0.695 && rate <= 1.305)) return
  return { ...line, rate, intercept: m - rate * t }
}

function evaluateKey(a: Signature, b: Signature, line: Line) {
  const scores = new Float64Array(12)
  let count = 0
  for (let i = 0; i < a.attack.length; i += 3) {
    const j = Math.round(i * line.rate + line.intercept)
    if (j < 0 || j >= b.attack.length) continue
    let active = false
    for (let k = 0; k < 12; k++) {
      const pitch = b.chroma[j * 12 + k]
      if (!pitch) continue
      for (let shift = 0; shift < 12; shift++) {
        const dot = pitch * a.chroma[i * 12 + ((k + shift) % 12)]
        scores[shift] += dot
        if (dot) active = true
      }
    }
    if (active) count++
  }
  const best = Math.max(...scores),
    shift = scores.indexOf(best)
  scores[shift] = 0
  if (!count || best / count < 0.28 || (best - Math.max(...scores)) / count < 0.055) return
  // Compare the two circular tuning estimates on the nearest semitone.
  let delta = a.tuning - b.tuning
  const whole = Math.round(delta)
  delta -= whole
  const cents =
    Math.min(a.concentration, b.concentration) > 0.38
      ? Math.abs(delta) < 0.025
        ? 0
        : Math.round(delta * 100)
      : undefined
  const adjusted = (12 + shift + whole) % 12
  const key = adjusted > 6 ? adjusted - 12 : adjusted
  return { key, cents }
}

// Independent of harmony. Pick isolated increases in short-window energy
// on a 5 ms grid. Limit density before looking for matching onset patterns.
function attacks(x: Float32Array) {
  const frames = new Float32Array(Math.ceil((x.length * 200) / SR))
  let peak = 0
  for (let i = 0; i < frames.length; i++) {
    let power = 0
    const end = Math.min(x.length, Math.round(((i + 1) * SR) / 200))
    for (let j = Math.round((i * SR) / 200); j < end; j += 3) power += x[j] * x[j]
    frames[i] = Math.sqrt(power)
    peak = Math.max(peak, frames[i])
  }
  const rises = new Float32Array(frames.length)
  for (let i = 1; i < frames.length - 2; i++) {
    const after = (frames[i] + frames[i + 1] + frames[i + 2]) / 3
    const before = ((frames[i - 3] ?? 0) + (frames[i - 2] ?? 0) + frames[i - 1]) / 3
    rises[i] = (after - before) / (peak * 0.07 + before + 0.0001)
  }
  const times: number[] = []
  for (let i = 1; i < rises.length; i++) {
    if (rises[i] < 0.65) continue
    let best = true
    for (let j = Math.max(0, i - 24); j <= Math.min(rises.length - 1, i + 24); j++) {
      if (rises[j] > rises[i] || (rises[j] === rises[i] && j < i)) {
        best = false
        break
      }
    }
    if (best) times.push((i * fps) / 200)
  }
  return Float32Array.from(times)
}

// Each onset pair votes for an intercept at each trial tempo. A second
// equally plausible beat or a fit supported by just one phrase is rejected.
function rhythm(a: Signature, b: Signature, limit: number): Match | undefined {
  const g = a.onsets,
    m = b.onsets
  if (Math.min(g.length, m.length) < 8) return
  const n = a.attack.length
  const bin = Math.max(2, n / 1800)
  const steps = Math.ceil((0.6 * n) / bin)
  const span = Math.ceil(Math.min(limit * fps * 1.3, Math.max(n, b.attack.length)) / bin) + 1
  const votes = new Uint16Array(span * 2 + 1)
  const stride = Math.max(1, Math.ceil(g.length / 96))
  const peaks: Line[] = []
  for (let r = -steps; r <= steps; r++) {
    const rate = 1 + (0.3 * r) / steps
    const bound = limit * fps * rate
    votes.fill(0)
    let start = 0
    for (let i = 0; i < g.length; i += stride) {
      const source = g[i] * rate
      while (m[start] < source - bound) start++
      for (let j = start; j < m.length && m[j] <= source + bound; j++) {
        const slot = Math.round((m[j] - source) / bin) + span
        if (slot > 0 && slot < votes.length) votes[slot]++
      }
    }
    let first = 0,
      second = 0
    for (let i = 1; i < votes.length; i++) if (votes[i] > votes[first]) first = i
    for (let i = 1; i < votes.length; i++) if (Math.abs(i - first) > 3 && votes[i] > votes[second]) second = i
    for (const i of [first, second])
      peaks.push({ score: votes[i], rate, intercept: (i - span) * bin, shift: 0 })
  }
  peaks.sort((l, r) => r.score - l.score)
  const top = peaks[0]
  if (top.score < (0.48 * g.length) / stride) return
  const rival = peaks.find(
    (p) => Math.abs(p.intercept - top.intercept) > 3 * bin || Math.abs(p.rate - top.rate) * n > 5 * bin,
  )
  if (rival && rival.score >= 0.86 * top.score) return
  let line = top
  let points: Point[] = []
  for (const tolerance of [bin * 1.5, 1.6]) {
    points = []
    let j = 0
    for (const t of g) {
      const expected = t * line.rate + line.intercept
      while (j + 1 < m.length && Math.abs(m[j + 1] - expected) < Math.abs(m[j] - expected)) j++
      if (Math.abs(m[j] - expected) < tolerance) points.push({ t, source: m[j++], strength: 1, unique: true })
    }
    if (points.length < Math.max(8, 0.65 * g.length, 0.45 * m.length)) return
    const fitted = fit(points, line, tolerance)
    if (!fitted) return
    line = fitted
  }
  if (points.at(-1)!.t - points[0].t < n * 0.4) return
  const sections = new Set(points.map((p) => Math.floor((p.t / n) * clamp(Math.floor(n / (fps * 3)), 3, 13))))
    .size
  const timing = timingOf(line, points, n, limit)
  if (timing && sections >= 2) return { timing, sections, ...evaluateKey(a, b, line) }
}

function timingOf(result: Line, points: Point[], n: number, limit: number) {
  let rate = Math.round(result.rate * 100000) / 100000
  if (Math.abs(rate - 1) * n < 1) rate = 1
  const offset =
    Math.round((-1000 * points.reduce((s, p) => s + p.source / rate - p.t, 0)) / (points.length * fps)) / 1000
  if (Math.abs(offset) > limit || rate < 0.698 || rate > 1.302) return
  return { rate: clamp(rate, 0.7, 1.3), offset: Math.abs(offset) < 0.005 ? 0 : offset }
}

export function match(a: Signature, b: Signature, limit = 60, progress?: (n: number) => void): Match {
  const result = musicMatch(a, b, limit, progress)
  if (result.timing) return result
  // Some DAWs export stems with identical end points but insert digital
  // silence before one file. Require sample-level agreement after removing
  // that prefix, never treat a quiet pickup or a breath as zero padding.
  const offset = (a.leadingZeros - b.leadingZeros) / SR
  const difference = a.samples - a.leadingZeros - (b.samples - b.leadingZeros)
  if (
    Math.abs(offset) >= 0.08 &&
    Math.abs(offset) <= limit &&
    Math.abs(difference) < SR * 0.001 &&
    Math.min(a.samples - a.leadingZeros, b.samples - b.leadingZeros) >= 2 * SR &&
    grid(a, 8).active.length >= 8 &&
    grid(b, 8).active.length >= 8
  )
    return { timing: { offset, rate: 1 }, sections: 0, padding: true }
  return result
}

function musicMatch(a: Signature, b: Signature, limit: number, progress?: (n: number) => void): Match {
  const none = { sections: 0 }
  const n = a.attack.length
  if (Math.min(n, b.attack.length) < fps * 2) return none
  const beat = rhythm(a, b, limit)
  if (beat) return beat
  const coarse = search(a, b, limit, progress)
  if (!coarse || coarse.score < 0.035) return none
  const parts = clamp(Math.floor(n / (fps * 3)), 3, 13)
  function sections(line: Line, radius: number) {
    const points: Point[] = []
    for (let i = 0; i < parts; i++) {
      const p = locate(a, b, line, Math.floor((i * n) / parts), Math.floor(((i + 1) * n) / parts), radius)
      if (p) points.push(p)
    }
    return points
  }
  const radius = Math.max(15, Math.ceil(n / 340))
  const path = warpPath(a, b, coarse)
  // Use aligned transients to seed the drift fit. Repeated sections and
  // percussion-only recordings still need independent timing evidence.
  const anchors = path
    .filter(([i, j]) => a.attack[i] > 1 && b.attack[j] > 1)
    .map(([t, source]) => ({ t, source, strength: 1, unique: false }))
  const seed = anchors.length >= parts ? (fit(anchors, coarse, radius + 1) ?? coarse) : coarse
  const rough = fit(sections(seed, radius), seed, radius + 1)
  if (!rough) return none
  const refined = fit(sections(rough, 8), rough, 8) ?? rough
  // Re-open the search across several beats. A chorus repeated on either
  // side should not pass just because a narrow refinement converged.
  const check = sections(refined, Math.max(2 * fps, radius * 2))
  const inliers = check.filter(
    (p) => p.strength > 0.26 && Math.abs(p.source - p.t * refined.rate - refined.intercept) < 0.115 * fps,
  )
  const verified = inliers.filter((p) => p.unique)
  if (inliers.length < Math.max(2, check.length * 0.6) || verified.length < 2) return none
  if (inliers.at(-1)!.t - inliers[0].t < n * 0.32) return none
  const result = fit(inliers, refined, 0.115 * fps) ?? refined
  const quality = inliers.reduce((sum, p) => sum + p.strength, 0) / inliers.length
  if (quality < (check.length <= 4 ? 0.74 : 0.54)) return none
  const timing = timingOf(result, inliers, n, limit)
  if (!timing) return none
  return { timing, sections: inliers.length, ...evaluateKey(a, b, result) }
}
