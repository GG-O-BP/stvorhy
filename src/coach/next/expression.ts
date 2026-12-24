import { SR, step, midi, clamp, type Frame, type Segment } from '../../audio/core.ts'
import { pitchCenters, modulation } from '../../audio/oscillation.ts'
import { selectedFrames, percentile, voiced } from '../analysis.ts'
import { passages } from '../notes.ts'
import { matchNotes } from '../performance.ts'
import type { Tone } from '../piano.ts'

export type Shape = 'rise' | 'turn' | 'fall'
export type Pin = { type: Shape; range: Segment; cents: number }
const clean = (f: Frame) => voiced(f) && !f.leak && f.peak < -0.2
function uninterrupted(data: Frame[]) {
  const groups: Frame[][] = []
  let part: Frame[] = []
  for (const f of data) {
    if (!clean(f)) {
      part = []
      continue
    }
    if (!part.length || f.t - part.at(-1)!.t > 0.04 || f.boundary === 'start') groups.push((part = []))
    part.push(f)
  }
  return groups
}
// Test shapes within the note, not a simple signed distance to the score.
// Suppress the regular vibrato component and never bridge a missing F0.
export function pins(voice: Frame[], guide: Frame[], r: Segment) {
  const out: Pin[] = []
  const notes = passages(guide, r, true)
  const spans = notes.length
    ? notes.map((n) => ({ fs: selectedFrames(voice, [n.start, n.end]), pitch: n.pitch }))
    : [{ fs: selectedFrames(voice, r), pitch: undefined }]
  for (const { fs, pitch } of spans)
    for (const run of uninterrupted(fs)) {
      if (run.length < 12) continue
      const y = pitchCenters(run)
      const z = y.map((v, i) => (!i || i === y.length - 1 ? v : percentile(y.slice(i - 1, i + 2))))
      const n = z.length
      const add = (type: Shape, i: number, k: number, delta: number) => {
        const area = z.slice(i, k + 1)
        if (
          Math.abs(delta) < 0.68 ||
          Math.abs(delta) > 5 ||
          area.some((v, j) => j > 0 && Math.abs(v - area[j - 1]) > 1.25)
        )
          return
        out.push({ type, range: [run[i].t, Math.min(run[k].t + step, r[1])], cents: Math.round(100 * delta) })
      }
      const size = Math.min(20, Math.floor(n * 0.45))
      const base = (vs: number[]) => percentile(vs)
      const first = base(z.slice(size - 2, size + 2)),
        last = base(z.slice(n - size - 2, n - size + 2))
      const reached = (v: number) => pitch == null || Math.abs(v - pitch) < 0.65
      const early = base(z.slice(0, 3)),
        late = base(z.slice(-3))
      if (first - early > 0.67 && reached(first) && z.slice(0, size).every((v) => v < first + 0.3)) {
        const end = Math.max(
          3,
          z.findIndex((v) => v >= first - 0.16),
        )
        if (z.slice(0, end).filter((v, i) => v < z[i + 1] - 0.025).length >= 3)
          add('rise', 0, end, first - early)
      }
      if (last - late > 0.67 && reached(last) && z.slice(-size).every((v) => v < last + 0.3)) {
        let start = n - size
        while (start < n - 4 && z[start + 1] >= last - 0.16) start++
        if (z.slice(start).filter((v, i) => v > z[i + start + 1] + 0.025).length >= 3)
          add('fall', start, n - 1, late - last)
      }
      for (let i = 2; i < n - 9; i++) {
        const center = base(z.slice(i - 2, i + 1))
        if (!reached(center) || Math.abs(z[i] - center) > 0.26) continue
        let j = i + 1
        for (; j < Math.min(n - 4, i + 12) && Math.abs(center - z[j]) < 0.8; j++);
        if (j >= Math.min(n - 4, i + 12)) continue
        let k = j + 2,
          peak = z[j] - center
        for (; k < Math.min(n - 2, i + 24) && Math.abs(z[k] - center) > 0.3; k++)
          if (Math.abs(z[k] - center) > Math.abs(peak)) peak = z[k] - center
        if (k < Math.min(n - 2, i + 24) && Math.abs(z[k + 2] - center) < 0.36) {
          add('turn', i, k, peak)
          i = k
        }
      }
    }
  return out.sort((a, b) => a.range[0] - b.range[0])
}
export function vibratoEntry(data: Frame[], r: Segment, bpm: number, targetBeat = 2) {
  const frames = selectedFrames(data, r)
  const parts = uninterrupted(frames).filter((x) => x.length >= 3)
  if (parts.length !== 1 || !Number.isFinite(bpm) || bpm <= 0) return
  const run = parts[0]
  const m = modulation(run)
  if (!m || run.length < 2 || m.onset + 2 / m.rate > run.at(-1)!.t + step) return
  const first = run[0].t,
    duration = run.at(-1)!.t + step - first
  const width =
    modulation(
      run,
      run.findIndex((f) => f.t >= m.onset),
    )?.width ?? m.width
  const delay = m.onset - first
  return {
    delay,
    start: m.onset,
    first,
    cycle: 1 / m.rate,
    beat: 1 + (delay * bpm) / 60,
    ratio: delay / duration,
    width,
    offset: 1000 * (delay - ((targetBeat - 1) * 60) / bpm),
    duration,
  }
}
export function components(data: Frame[], r: Segment) {
  const a = selectedFrames(data, r)
  if (uninterrupted(a).filter((x) => x.length >= 3).length !== 1 || a.some((f) => f.leak || f.peak >= -0.2))
    return
  const centers = pitchCenters(
    a,
    a.map((f) => (voiced(f) ? midi(f.hz) : 0)),
  )
  const valid = a.flatMap((f, i) => (clean(f) ? [i] : []))
  if (valid.length < 10) return
  const size = Math.max(4, Math.floor(valid.length * 0.12))
  const start = percentile(valid.slice(0, size).map((i) => centers[i]))
  const end = percentile(valid.slice(-size).map((i) => centers[i]))
  const part = a.map((f, i) => {
    const center = centers[i]
    return {
      t: f.t,
      hz: clean(f) ? f.hz : 0,
      center,
      drift: clean(f) ? center - start : 0,
      osc: clean(f) ? midi(f.hz) - center : 0,
    }
  })
  return { drift: 100 * (end - start), width: modulation(a)?.width, part }
}

// Pitch-synchronous overlap-add for auditions. Each output mark takes a
// window from the nearest original period. Leave silence and timing intact.
export type ShiftMark = { t: number; hz: number; shift: number }
export function bend(x: Float32Array, first: number, marks: ShiftMark[]) {
  const y = x.slice()
  const valid = (f: ShiftMark) => f.hz >= 52 && f.hz < 1800 && Number.isFinite(f.shift)
  for (let left = 0; left < marks.length;) {
    if (!valid(marks[left])) {
      left++
      continue
    }
    let right = left + 1
    while (right < marks.length && valid(marks[right]) && marks[right].t - marks[right - 1].t <= 0.036)
      right++
    const a = Math.max(0, Math.round((marks[left].t - first) * SR)),
      b = Math.min(x.length, Math.round((marks[right - 1].t + step - first) * SR))
    if (b - a > 0.04 * SR && marks.slice(left, right).some((f) => Math.abs(f.shift) > 0.005)) {
      let i = left
      const periods = (p: number) => {
        const t = first + p / SR
        while (i + 1 < right && marks[i + 1].t <= t) i++
        const l = marks[i],
          r = marks[Math.min(i + 1, right - 1)],
          w = clamp((t - l.t) / (r.t - l.t || 1), 0, 1)
        const source = SR / (l.hz * (1 - w) + r.hz * w)
        return { source, output: source * 2 ** (-clamp(l.shift * (1 - w) + r.shift * w, -6, 6) / 12) }
      }
      const centers: number[] = []
      for (let p = a; p < b; p += periods(p).source) centers.push(p)
      i = left
      const sum = new Float32Array(b - a),
        weight = new Float32Array(b - a)
      for (let p = a, j = 0; p < b;) {
        const { source, output } = periods(p)
        while (j + 1 < centers.length && centers[j + 1] - p < p - centers[j]) j++
        const mid = Math.round(centers[j]),
          here = Math.round(p),
          half = Math.ceil(source * 1.15)
        for (let k = -half; k <= half; k++) {
          if (mid + k < a || mid + k >= b || here + k < a || here + k >= b) continue
          const w = 0.5 + 0.5 * Math.cos((Math.PI * k) / half)
          sum[here + k - a] += w * x[mid + k]
          weight[here + k - a] += w
        }
        p += output
      }
      for (let k = 0; k < b - a; k++)
        if (weight[k] > 0.05) {
          const mix = clamp(Math.min(k, b - a - k - 1) / (0.018 * SR), 0, 1)
          y[a + k] = x[a + k] * (1 - mix) + (mix * sum[k]) / weight[k]
        }
    }
    left = right
  }
  return y
}
export function shapeLevels(data: Frame[], r: Segment, agc = false) {
  const part = selectedFrames(data, r),
    frames = part.filter(clean)
  if (agc || part.some((f) => f.peak >= -0.2 || f.leak) || frames.length < 6) return
  const mid = percentile(frames.map((f) => f.level))
  const curve = frames.map((f, i) => ({
    t: f.t,
    y: percentile(frames.slice(Math.max(0, i - 2), i + 3).map((g) => g.level)) - mid,
  }))
  return { curve, max: curve.reduce((a, b) => (a.y >= b.y ? a : b)) }
}
export function release(data: Frame[], r: Segment, gate = -60, target = r[1]) {
  const part = selectedFrames(data, r)
  // A new note after a rest is not the tail of the selected phrase.
  const sung = uninterrupted(part)
    .filter((g) => g.length >= 6 && g[0].t < target)
    .at(-1)
  if (!sung) return
  const last = sung.at(-1)!,
    end = Math.min(r[1], last.t + step)
  const tail = sung.filter((f) => f.t >= end - 0.3)
  const drop =
    percentile(tail.slice(-3).map((f) => f.level)) - percentile(tail.slice(0, 3).map((f) => f.level))
  const fall =
    100 *
    (percentile(tail.slice(-3).map((f) => midi(f.hz))) - percentile(tail.slice(0, 3).map((f) => midi(f.hz))))
  let audible = end
  for (const f of part) {
    if (f.t < end - 1e-7) continue
    if (clean(f) || f.leak || f.t - audible > 0.05) break
    if (f.level > gate) audible = Math.min(f.t + step, r[1])
  }
  return {
    drop,
    fall,
    voiced: end,
    audible,
    shape: (fall < -68 ? 'fall' : drop < -6 ? 'fade' : 'cut') as 'fall' | 'fade' | 'cut',
  }
}
// Inspect only the selected backing window. Silence before or beyond the
// file is not a musical rest. Require a continuous low-level interval.
export function backingRest(samples: Float32Array, offset: number, range: Segment, target: number) {
  const lo = Math.max(0, Math.round((range[0] - offset) * SR)),
    hi = Math.min(samples.length, Math.round((range[1] - offset) * SR))
  const hop = Math.round(0.02 * SR)
  const levels: number[] = []
  for (let i = lo; i + hop <= hi; i += hop) {
    let power = 0
    for (let j = i; j < i + hop; j++) power += samples[j] * samples[j]
    levels.push(10 * Math.log10(power / hop + 1e-12))
  }
  if (!levels.length || Math.max(...levels) < -52) return
  const floor = Math.min(-42, percentile(levels, 0.9) - 22)
  const candidates: Segment[] = []
  for (let i = 0; i < levels.length;) {
    if (levels[i] >= floor) {
      i++
      continue
    }
    let j = i + 1
    while (j < levels.length && levels[j] < floor) j++
    if (j - i >= 5) candidates.push([offset + (lo + i * hop) / SR, offset + (lo + j * hop) / SR])
    i = j
  }
  const distance = (r: Segment) => Math.max(0, r[0] - target, target - r[1])
  return candidates.sort((a, b) => distance(a) - distance(b))[0]
}
export function groupRun(
  guide: Frame[],
  r: Segment,
  groups: number[],
  shift: number,
  syllable = 'ら',
): Tone[] {
  const notes = passages(guide, r, true)
  if (!notes.length || !groups.length || groups.some((v) => v < 1 || !Number.isInteger(v))) return []
  let count = 0,
    i = 0
  return notes.map((n) => {
    const size = groups[i % groups.length],
      accent = count === shift % size
    if (++count >= size) {
      i++
      count = 0
    }
    return {
      start: n.start - notes[0].start,
      end: n.end - notes[0].start,
      note: n.pitch,
      accent,
      text: syllable,
    }
  })
}
export function runCheck(g: Frame[], v: Frame[], r: Segment) {
  const notes = passages(g, r, true)
  const pairs = new Map(matchNotes(notes, passages(v, r), false).map((x) => [x.goal, x.sung]))
  return notes.map((n, i) => ({
    index: i + 1,
    offset: pairs.has(n) ? Math.round(1000 * (pairs.get(n)!.start - n.start)) : undefined,
  }))
}
export function quizScore(key: string[], picks: string[], unsure = false) {
  if (unsure || !key.length) return
  const set = new Set(picks)
  return key.every((k) => set.has(k)) && set.size === new Set(key).size
}
