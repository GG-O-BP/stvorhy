import { modulation } from '../audio/oscillation.ts'
import { clamp, frameIndex, frameReader, freq, midi, step, type Frame, type Segment } from '../audio/core.ts'

export type Edit = {
  range: Segment
  action: '제외' | '목표음' | '내 옥타브' | '목표 옥타브' | '목표 음표' | '내 음표' | '확인' | '보류'
  value: number
}
export function voiced(f?: Frame): f is Frame {
  return !!f && Number.isFinite(f.hz) && f.hz > 0 && !f.harmonic && (f.confidence ?? 1) >= 0.5
}
export const within = (f: Frame, [a, b]: Segment) => f.t >= a && f.t < b
// Unlike the drawing window, a measurement includes neither a neighbouring
// frame before the selection nor the frame at its right edge.
export function selectedFrames(frames: Frame[], [a, b]: Segment) {
  return frames.slice(frameIndex(frames, a), frameIndex(frames, b))
}
export function corrected(data: Frame[], edits: Edit[], target: boolean, tuning: number) {
  // Times never change. Locate the affected interval in the original
  // timeline and copy the array only once, preserving edit order.
  let frames = data
  const replace = (i: number, frame: Frame) => {
    if (frames === data) frames = data.slice()
    frames[i] = frame
  }
  for (const e of edits) {
    if (e.action === '확인' || e.action === '보류' || e.action === '제외') continue
    const start = frameIndex(data, e.range[0])
    const end = frameIndex(data, e.range[1])
    if (e.action === '목표 음표' || e.action === '내 음표') {
      if ((e.action === '목표 음표') !== target) continue
      let inside = false
      // The first voiced frame after the selection starts a new note,
      // even if a rest separates it from the selection.
      for (let i = start; i < frames.length && (i < end || inside); i++) {
        const f = frames[i]
        if (!voiced(f)) continue
        replace(i, { ...f, boundary: inside && i < end ? 'join' : 'start' })
        inside = i < end
      }
      continue
    }
    if ((e.action === '내 옥타브') === target) continue
    const fixed = e.action === '목표음'
    const value = fixed ? freq(e.value, tuning) : 2 ** e.value
    for (let i = start; i < end; i++) {
      const f = frames[i]
      replace(i, fixed ? { ...f, hz: value, confidence: 1, harmonic: false } : { ...f, hz: f.hz * value })
    }
  }
  // Exclusions always win, including over a later target correction.
  for (const e of edits) {
    if (e.action !== '제외') continue
    const end = frameIndex(data, e.range[1])
    for (let i = frameIndex(data, e.range[0]); i < end; i++) replace(i, { ...frames[i], hz: 0 })
  }
  return frames
}
// Count each eligible *target* instant once. Never fill a dropout by extending the previous vowel.
function measure(frames: Frame[], guide: Frame[], a: number, range?: Segment) {
  let low = Infinity,
    high = -Infinity,
    clip = 0,
    count = 0,
    targets = 0,
    total = 0,
    good = 0,
    delta = 0
  const end = range?.[1] ?? Infinity
  for (let i = range ? frameIndex(frames, range[0]) : 0; i < frames.length; i++) {
    const f = frames[i]
    if (f.t >= end) break
    count++
    if (f.peak >= -0.2) clip++
    if (voiced(f)) {
      const n = midi(f.hz, a)
      low = Math.min(low, n)
      high = Math.max(high, n)
    }
  }
  const voiceAt = frameReader(frames)
  for (let i = range ? frameIndex(guide, range[0]) : 0; i < guide.length; i++) {
    const g = guide[i]
    if (g.t >= end) break
    if (!voiced(g)) continue
    targets++
    const v = voiceAt(g.t)
    if (!voiced(v) || Math.abs(v.t - g.t) > step * 0.65 || (range && !within(v, range))) continue
    const err = Math.abs(1200 * Math.log2(v.hz / g.hz))
    total++
    if (err <= 50) good++
    delta += err
  }
  const raw = {
    low,
    high,
    targets,
    total,
    coverage: targets ? Math.round((total / targets) * 100) : null,
    match: total ? Math.round((good / total) * 100) : null,
    error: total ? Math.round(delta / total) : null,
  }
  return { raw, clip, count }
}
export function score(frames: Frame[], guide: Frame[] = [], a = 440, range?: Segment) {
  return measure(frames, guide, a, range).raw
}
// Count simultaneous, reliable pitch estimates. Matching the target pitch
// is not required. Keep the exact threshold independent of rounded coverage.
export function requiredPitchPairs(targets: number) {
  return Math.max(5, Math.ceil((55 * targets) / 100))
}
// score() exposes raw counts to analysis and export tools. Only publish a
// percentage when enough of the requested target was actually observed.
export function comparison(frames: Frame[], guide: Frame[] = [], a = 440, range?: Segment) {
  const { raw, clip, count } = measure(frames, guide, a, range)
  const reason = !raw.targets
    ? '목표 없음'
    : clip >= Math.max(2, count * 0.02)
      ? '입력 과다'
      : raw.total < requiredPitchPairs(raw.targets)
        ? '비교 부족'
        : undefined
  return { ...raw, clip, reason, match: reason ? null : raw.match, error: reason ? null : raw.error }
}
function insert(sorted: number[], value: number, count = sorted.length) {
  if (!Number.isFinite(value)) return count
  let i = count
  while (i && sorted[i - 1] > value) {
    sorted[i] = sorted[i - 1]
    i--
  }
  sorted[i] = value
  return count + 1
}
function ordered(values: number[]) {
  // Most note edges are very short. For a whole song use native numeric
  // sorting, retaining the old stable order when signed zeros can tie.
  if (values.length <= 20) {
    const sorted: number[] = []
    for (const v of values) insert(sorted, v)
    return sorted
  }
  const data = new Float64Array(values.length)
  let count = 0
  for (const v of values) {
    if (Object.is(v, -0)) return values.filter(Number.isFinite).sort((a, b) => a - b)
    if (Number.isFinite(v)) data[count++] = v
  }
  return data.subarray(0, count).sort()
}
function quantile(sorted: ArrayLike<number>, q: number) {
  return sorted[Math.round((sorted.length - 1) * q)] ?? NaN
}
export function percentile(values: number[], q = 0.5) {
  return quantile(ordered(values), q)
}
export function centralSpread(values: number[]) {
  const sorted = ordered(values)
  return quantile(sorted, 0.9) - quantile(sorted, 0.1)
}
// Compare neighbouring windows inside a contiguous, voiced note. A change in
// a measured band is a cue to listen, never a register or technique label.
export function transitions(frames: Frame[], range: Segment) {
  const rows = selectedFrames(frames, range).filter((f) => voiced(f) && f.center > 0 && f.peak < -0.2)
  const scratch = new Array<number>(7)
  const median = (start: number, read: (index: number) => number) => {
    let count = 0
    for (let j = start; j < start + 7; j++) count = insert(scratch, read(j), count)
    return count ? scratch[count >> 1] : NaN
  }
  const pitches = rows.map((f) => midi(f.hz))
  const pitch = (i: number) => pitches[i]
  const center = (i: number) => rows[i].center / rows[i].hz
  const ringing = (i: number) => rows[i].ring
  const breath = (i: number) => rows[i].air
  const changes = []
  for (let i = 7; i + 7 <= rows.length; i += 2) {
    if (rows[i + 6].t - rows[i - 7].t > step * 14) continue
    if (Math.abs(median(i - 7, pitch) - median(i, pitch)) > 0.9) continue
    const ratio = Math.log2(median(i, center) / median(i - 7, center))
    if (Math.abs(ratio) < 0.25) continue
    const ring = median(i, ringing) - median(i - 7, ringing),
      air = median(i, breath) - median(i - 7, breath)
    const strength = Math.abs(ratio) + Math.abs(ring) * 2 + Math.abs(air) * 3
    if (strength < 0.55 || Math.abs(ring) + Math.abs(air) < 0.04) continue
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
  const sorted = ordered(notes)
  return [Math.round(quantile(sorted, 0.05)), Math.round(quantile(sorted, 0.95))] as Segment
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
  const v = selectedFrames(voice, range),
    g = selectedFrames(guide, range).filter(voiced)
  const sung = v.filter(voiced)
  const first = (a: Frame[], pred: (f: Frame) => boolean) =>
    a.find((f, i) => pred(f) && a[i + 1] && a[i + 1].t - f.t < 0.04 && pred(a[i + 1]))?.t ?? NaN
  const vowel = first(v, voiced),
    attack = first(v, (f) => f.level >= gate)
  const band = <T>(frames: T[], a: number, b: number) =>
    frames.slice(Math.floor(frames.length * a), Math.ceil(frames.length * b))
  const cents = (f: Frame) => 1200 * Math.log2(f.hz)
  const pitch: number[] = []
  const offset: number[] = []
  const targetAt = frameReader(g)
  let estimated = 0
  for (const f of sung) {
    const target = targetAt(f.t)
    const value = cents(f)
    pitch.push(value)
    if (f.confidence == null) estimated++
    if (target && Math.abs(target.t - f.t) <= step * 0.65) offset.push(value - cents(target))
  }
  const middle = percentile(band(pitch, 0.25, 0.75))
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
    spread: centralSpread(pitch),
    end: percentile(band(pitch, 0.8, 1)) - middle,
    center: percentile(sung.map((f) => f.center)),
    vibrato: modulation(v),
    estimated,
  }
}
