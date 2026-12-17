import { midi, step, type Frame } from './core.ts'

// Joint fit in cents: mean + linear drift + A sin(ωt) + B cos(ωt).
// Project BOTH the data and both periodic regressors off the intercept and
// slope. Detrending the data alone biases the depth and the end slope.
const length = 45
const dot = (a: number[], b: number[]) => {
  let sum = 0
  for (let i = 0; i < length; i++) sum += a[i] * b[i]
  return sum
}
function centered(a: number[]) {
  const mean = a.reduce((s, v) => s + v, 0) / length
  return a.map((v) => v - mean)
}
function residual(x: number[], y: number[]) {
  const c = centered(y),
    slope = dot(x, c) / dot(x, x)
  return { slope, r: c.map((v, i) => v - slope * x[i]) }
}
function template(x: number[], rate: number) {
  const sin = x.map((t) => Math.sin(2 * Math.PI * rate * t)),
    cos = x.map((t) => Math.cos(2 * Math.PI * rate * t))
  const a = residual(x, sin),
    b = residual(x, cos)
  const aa = dot(a.r, a.r),
    bb = dot(b.r, b.r),
    ab = dot(a.r, b.r)
  return { a, b, aa, bb, ab, det: aa * bb - ab * ab, sin, cos, rate }
}
const grid = Array.from({ length }, (_, i) => (i - 22) * step)
const waves = Array.from({ length: 45 }, (_, i) => template(grid, 3.5 + i / 8))

function windowFit(data: Frame[], start: number, pitches?: number[]) {
  const z = start + length - 1
  const span = data[z].t - data[start].t
  if (span < 0.64 || span > 0.79) return
  const y: number[] = []
  let uniform = true,
    low = Infinity,
    high = -Infinity,
    changes = 0,
    jumps = 0,
    jumpPower = 0
  for (let i = start; i <= z; i++) {
    const f = data[i]
    if (!Number.isFinite(f.hz) || f.hz <= 0 || f.harmonic || (f.confidence ?? 1) < 0.5 || f.peak >= -0.2)
      return
    if (i > start && (f.boundary === 'start' || f.t <= data[i - 1].t || f.t - data[i - 1].t > step * 1.9))
      return
    if (Math.abs(f.t - data[start + 22].t - grid[i - start]) > 1e-6) uniform = false
    const pitch = (pitches ? pitches[i] : midi(f.hz)) * 100
    low = Math.min(low, pitch)
    high = Math.max(high, pitch)
    if (high - low > 290) return
    if (i > start) {
      const delta = (pitch - y[i - start - 1]) ** 2
      changes += delta
      if (delta >= 50 ** 2) {
        jumps++
        jumpPower += delta
      }
    }
    y.push(pitch)
  }
  // A trill or a regular exercise can be as periodic as vibrato. Reject
  // plateaus separated by abrupt jumps, even if the sine fit is strong.
  if (jumps >= 2 && jumps <= length / 4 && jumpPower > 0.85 * changes) return
  const x = uniform ? grid : centered(data.slice(start, z + 1).map((f) => f.t))
  const { slope, r } = residual(x, y)
  const power = dot(r, r)
  if (power < length * 36) return
  let fit = 0,
    s = 0,
    c = 0,
    chosen = waves[0]
  for (const w of waves) {
    const wave = uniform ? w : template(x, w.rate)
    const { a, b, aa, bb, ab, det } = wave
    if (det <= 1e-9) continue
    const ac = dot(r, a.r),
      bc = dot(r, b.r),
      sin = (bb * ac - ab * bc) / det,
      cos = (aa * bc - ab * ac) / det
    const quality = (sin * ac + cos * bc) / power
    if (quality > fit) {
      fit = quality
      chosen = wave
      s = sin
      c = cos
    }
  }
  const width = 2 * Math.hypot(s, c)
  if (fit < 0.75 || width < 22) return
  const begin = r.findIndex((v, i) => {
    if (Math.abs(v) < width * 0.23) return false
    for (let j = i + 1; j < Math.min(i + 10, length); j++) if (r[j] * v < 0) return true
    return false
  })
  return {
    rate: chosen.rate,
    width,
    slope: slope - s * chosen.a.slope - c * chosen.b.slope,
    fit: Math.min(1, fit),
    onset: data[start + Math.max(0, begin)].t,
    chosen,
    s,
    c,
  }
}
export function modulation(frames: Frame[], start = 0, end = frames.length) {
  const limit = Math.min(end, frames.length) - length
  for (let k = Math.max(0, start); k <= limit; k += 4) {
    const m = windowFit(frames, k)
    if (m) return { rate: m.rate, width: m.width, onset: m.onset, slope: m.slope, fit: m.fit }
  }
}

// For segmentation only. Never move a measured pitch, fill a rest or
// override a manual attack. Prefer the best-supported overlapping window.
export function pitchCenters(frames: Frame[], raw = frames.map((f) => midi(f.hz))) {
  if (frames.length < length) return raw
  let weight: Float64Array | undefined
  let centers = raw
  const end = frames.length - length
  for (let start = 0; start <= end; start = Math.min(end, start + 7)) {
    const m = windowFit(frames, start, raw)
    if (m && m.fit >= 0.83) {
      if (!weight) {
        weight = new Float64Array(raw.length)
        centers = raw.slice()
      }
      for (let j = 0; j < length; j++) {
        const i = start + j
        if (m.fit <= weight[i] || frames[i].t < m.onset - 0.08) continue
        weight[i] = m.fit
        centers[i] = raw[i] - (m.s * m.chosen.sin[j] + m.c * m.chosen.cos[j]) / 100
      }
    }
    if (start === end) break
  }
  return centers
}
