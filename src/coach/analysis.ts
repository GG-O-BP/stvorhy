import { modulation } from '../audio/oscillation.ts'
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
// score() exposes raw counts to analysis and export tools. Only publish a
// percentage when enough of the requested target was actually observed.
export function comparison(frames: Frame[], guide?: Frame[], a = 440, range?: Segment) {
  const raw = score(frames, guide, a, range)
  let clip = 0,
    count = 0
  for (const f of frames)
    if (!range || within(f, range)) {
      count++
      if (f.peak >= -0.2) clip++
    }
  const reason = !raw.targets
    ? '목표 없음'
    : clip >= Math.max(2, count * 0.02)
      ? '입력 과다'
      : raw.total < 5 || 100 * raw.total < 55 * raw.targets
        ? '비교 부족'
        : undefined
  return { ...raw, clip, reason, match: reason ? null : raw.match, error: reason ? null : raw.error }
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
export { modulation } from '../audio/oscillation.ts'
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
