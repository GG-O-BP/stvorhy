import { at, clamp, freq, midi, step, type Frame, type Segment } from '../audio/core.ts'

export type Edit = {
  range: Segment
  action: '제외' | '목표음' | '내 옥타브' | '목표 옥타브' | '목표 음표' | '내 음표' | '확인' | '보류'
  value: number
}
export function voiced(f?: Frame): f is Frame {
  return !!f && Number.isFinite(f.hz) && f.hz > 0 && !f.harmonic && (f.confidence ?? 1) >= 0.5
}
export const within = (f: Frame, [a, b]: Segment) => f.t >= a && f.t < b
export function corrected(data: Frame[], edits: Edit[], target: boolean, tuning: number) {
  const changed = edits.reduce((frames, e) => {
    if (e.action === '확인' || e.action === '보류') return frames
    if (e.action === '목표 음표' || e.action === '내 음표') {
      if ((e.action === '목표 음표') !== target) return frames
      let inside = false
      return frames.map((f) => {
        if (!voiced(f)) return f
        if (within(f, e.range)) {
          const boundary = inside ? ('join' as const) : ('start' as const)
          inside = true
          return { ...f, boundary }
        }
        if (inside) {
          inside = false
          return { ...f, boundary: 'start' }
        }
        return f
      })
    }
    if (e.action !== '제외' && (e.action === '내 옥타브') === target) return frames
    return frames.map((f) => {
      if (!within(f, e.range)) return f
      if (e.action === '제외') return f
      if (e.action === '목표음') return { ...f, hz: freq(e.value, tuning), confidence: 1, harmonic: false }
      return { ...f, hz: f.hz * 2 ** e.value }
    })
  }, data)
  const ignored = edits.filter((e) => e.action === '제외')
  return ignored.length
    ? changed.map((f) => (ignored.some((e) => within(f, e.range)) ? { ...f, hz: 0 } : f))
    : changed
}
// Count each eligible *target* instant once. Never fill a dropout by extending the previous vowel.
export function score(frames: Frame[], guide?: Frame[], a = 440, range?: Segment) {
  let low = Infinity,
    high = -Infinity,
    targets = 0,
    total = 0,
    good = 0,
    delta = 0
  for (const f of frames)
    if (voiced(f) && (!range || within(f, range))) {
      const n = midi(f.hz, a)
      low = Math.min(low, n)
      high = Math.max(high, n)
    }
  for (const g of guide ?? []) {
    if (!voiced(g) || (range && !within(g, range))) continue
    targets++
    const v = at(frames, g.t)
    if (!voiced(v) || Math.abs(v.t - g.t) > step * 0.65 || (range && !within(v, range))) continue
    const err = Math.abs(1200 * Math.log2(v.hz / g.hz))
    total++
    if (err <= 50) good++
    delta += err
  }
  return {
    low,
    high,
    targets,
    total,
    coverage: targets ? Math.round((total / targets) * 100) : null,
    match: total ? Math.round((good / total) * 100) : null,
    error: total ? Math.round(delta / total) : null,
  }
}
export function percentile(values: number[], q = 0.5) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  return sorted[Math.round((sorted.length - 1) * q)] ?? NaN
}
// Compare neighbouring windows inside a contiguous, voiced note. A change in
// a measured band is a cue to listen, never a register or technique label.
export function transitions(frames: Frame[], range: Segment) {
  const rows = frames.filter((f) => within(f, range) && voiced(f) && f.center > 0 && f.peak < -0.2)
  const local = (x: Frame[]) => ({
    pitch: percentile(x.map((f) => midi(f.hz))),
    center: percentile(x.map((f) => f.center / f.hz)),
    ring: percentile(x.map((f) => f.ring)),
    air: percentile(x.map((f) => f.air)),
  })
  const changes = []
  for (let i = 7; i + 7 <= rows.length; i += 2) {
    if (rows[i + 6].t - rows[i - 7].t > step * 14) continue
    const a = local(rows.slice(i - 7, i)),
      b = local(rows.slice(i, i + 7))
    if (Math.abs(a.pitch - b.pitch) > 0.9) continue
    const ratio = Math.log2(b.center / a.center),
      ring = b.ring - a.ring,
      air = b.air - a.air
    const strength = Math.abs(ratio) + Math.abs(ring) * 2 + Math.abs(air) * 3
    if (strength < 0.55 || Math.abs(ratio) < 0.25 || Math.abs(ring) + Math.abs(air) < 0.04) continue
    changes.push({ t: rows[i].t, strength, ring: Math.round(ring * 100), air: Math.round(air * 100) })
  }
  const chosen: typeof changes = []
  for (const row of changes.sort((a, b) => b.strength - a.strength)) {
    if (chosen.every((x) => Math.abs(x.t - row.t) > 0.38)) chosen.push(row)
    if (chosen.length >= 6) break
  }
  return chosen.sort((a, b) => a.t - b.t)
}
export function tessitura(frames: Frame[], tuning: number) {
  const notes = frames.filter(voiced).map((f) => midi(f.hz, tuning))
  if (notes.length < 12) return
  return [Math.round(percentile(notes, 0.05)), Math.round(percentile(notes, 0.95))] as Segment
}
export function recommend(frames: Frame[], bounds: Segment, tuning: number, current: number) {
  const notes = frames.filter(voiced).map((f) => ({ t: f.t, n: midi(f.hz, tuning) - current }))
  if (notes.length < 12 || bounds[1] <= bounds[0]) return
  return Array.from({ length: 25 }, (_, i) => {
    const key = i - 12
    let loss = 0,
      count = 0,
      longest = 0,
      t = 0,
      last = -1,
      run = 0
    for (const f of notes) {
      const d = Math.max(0, Math.abs(f.n + key - clamp(f.n + key, ...bounds)) - 0.5)
      if (!d) {
        count++
        run = 0
        continue
      }
      run = f.t - last > 0.04 ? step : run + step
      last = f.t
      if (run > longest) {
        longest = run
        t = f.t - run + step
      }
      loss += d * d * (1 + Math.min(2, run))
    }
    return { key, loss: loss / notes.length, percent: Math.round((count / notes.length) * 100), longest, t }
  }).sort((a, b) => a.loss - b.loss || Math.abs(a.key) - Math.abs(b.key))[0]
}
// Detrended least squares periodogram. Fit sin and cos jointly on actual time stamps.
// Reject broad sweeps, irregular windows, and peaks explaining too little residual variance.
function basis(x: number[], f: number) {
  return {
    sin: x.map((t) => Math.sin(2 * Math.PI * t * f)),
    cos: x.map((t) => Math.cos(2 * Math.PI * t * f)),
  }
}
const grid = Array.from({ length: 45 }, (_, i) => (i - 22) * step)
const regular = Array.from({ length: 45 }, (_, i) => basis(grid, 3.5 + i / 8))
export function modulation(frames: Frame[]) {
  for (let k = 0; k + 45 <= frames.length; k += 4) {
    const slice = frames.slice(k, k + 45)
    if (!slice.every(voiced) || slice[44].t - slice[0].t > 0.79 || slice[44].t - slice[0].t < 0.64) continue
    const x = slice.map((f) => f.t - slice[22].t),
      y = slice.map((f) => 1200 * Math.log2(f.hz / slice[22].hz))
    if (Math.max(...y) - Math.min(...y) > 290) continue
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0)
    const center = (a: number[]) => {
      const m = a.reduce((s, v) => s + v) / a.length
      return a.map((v) => v - m)
    }
    const xc = center(x),
      yc = center(y),
      slope = dot(xc, yc) / dot(xc, xc)
    const r = yc.map((v, i) => v - slope * xc[i]),
      power = dot(r, r)
    let rate = 0,
      width = 0,
      fit = 0
    if (power < 45 * 6 ** 2) continue
    const uniform = x.every((t, i) => Math.abs(t - grid[i]) < 1e-6)
    for (let f = 3.5; f <= 9; f += 0.125) {
      const { sin, cos } = uniform ? regular[(f - 3.5) * 8] : basis(x, f)
      const aa = dot(sin, sin),
        bb = dot(cos, cos),
        ab = dot(sin, cos),
        ac = dot(r, sin),
        bc = dot(r, cos),
        det = aa * bb - ab * ab
      const a = (bb * ac - ab * bc) / det,
        b = (aa * bc - ab * ac) / det
      const strength = (a * ac + b * bc) / power
      if (strength > fit) {
        fit = strength
        rate = f
        width = 2 * Math.hypot(a, b)
      }
    }
    if (fit >= 0.75 && width >= 22) {
      // Locate the first sustained oscillation, not the start of the analysis window.
      const start = r.findIndex(
        (v, i) => Math.abs(v) >= width * 0.23 && r.slice(i, i + 10).some((w) => w * v < 0),
      )
      return { rate, width, onset: slice[Math.max(0, start)].t, slope, fit }
    }
  }
}
export function describe(voice: Frame[], guide: Frame[], range: Segment, gate: number) {
  const v = voice.filter((f) => within(f, range)),
    g = guide.filter((f) => within(f, range)).filter(voiced)
  const sung = v.filter(voiced)
  const first = (a: Frame[], pred: (f: Frame) => boolean) =>
    a.find((f, i) => pred(f) && a[i + 1] && a[i + 1].t - f.t < 0.04 && pred(a[i + 1]))?.t ?? NaN
  const vowel = first(v, voiced),
    attack = first(v, (f) => f.level >= gate)
  const band = <T>(frames: T[], a: number, b: number) =>
    frames.slice(Math.floor(frames.length * a), Math.ceil(frames.length * b))
  const cents = (f: Frame) => 1200 * Math.log2(f.hz)
  const offset = sung.flatMap((f) => {
    const target = at(g, f.t)
    return target && Math.abs(target.t - f.t) <= step * 0.65 ? [cents(f) - cents(target)] : []
  })
  const pitch = sung.map(cents),
    middle = percentile(band(pitch, 0.25, 0.75))
  const levels = [0, 0.4, 0.8].map((start) => percentile(band(sung, start, start + 0.2).map((f) => f.level)))
  const contour = [0, 0.33, 0.66].map((start) => percentile(band(offset, start, start + 0.34)))
  const duration = sung.length * step
  return {
    vowel,
    attack,
    entry: (vowel - (g[0]?.t ?? NaN)) * 1000,
    duration,
    deltaDuration: g.length && sung.length ? duration - g.length * step : NaN,
    levels,
    contour,
    spread: percentile(pitch, 0.9) - percentile(pitch, 0.1),
    end: percentile(band(pitch, 0.8, 1)) - middle,
    center: percentile(sung.map((f) => f.center)),
    vibrato: modulation(v),
    estimated: sung.filter((f) => f.confidence == null).length,
  }
}
