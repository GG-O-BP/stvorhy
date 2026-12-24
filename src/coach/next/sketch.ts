import {
  SR,
  clamp,
  freq,
  midi,
  at,
  step,
  type Frame,
  type Song,
  type Segment,
  type Track,
} from '../../audio/core.ts'
import { voiced, percentile } from '../analysis.ts'
import { notePositions } from '../notes.ts'

export type Dot = { i: number; note: number }
export type Sketch = { range: Segment; points: number[] }
export type Visit = { original: Song; range: Segment; index: number; points: number[]; copy: string }
export const count = 65
export function options(frames: Frame[], r: Segment, a4: number) {
  const start = Math.max(r[0], 0)
  return notePositions(frames, r).flatMap((n) => {
    const a = Math.max(start, n.start),
      b = Math.min(r[1], n.end, a + 12)
    if (b - a < 0.06) return []
    return [{ range: [a, b] as Segment, center: clamp(midi(freq(n.pitch), a4), 21, 108) }]
  })
}
export function trace(track: Track | undefined, [a, b]: Segment, a4: number) {
  return Array.from({ length: count }, (_, i) => {
    const f = at(track?.frames, a + (b - a) * Math.min(0.99999, i / (count - 1)))
    return voiced(f) ? midi(f.hz, a4) : undefined
  })
}
export function scaffold(line: (number | undefined)[], fallback: number) {
  const valid = line.filter((v): v is number => v != null && Number.isFinite(v))
  const center = valid.length ? percentile(valid) : fallback
  return line.map((x) => clamp(x != null && Number.isFinite(x) ? x : center, 21, 108))
}
export function redraw(base: number[], from: Dot, to: Dot) {
  const points = base.slice()
  if (![from.note, to.note, from.i, to.i].every(Number.isFinite)) return points
  const a = clamp(Math.round(from.i), 0, points.length - 1),
    b = clamp(Math.round(to.i), 0, points.length - 1)
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++)
    points[i] = clamp(a === b ? to.note : from.note + ((to.note - from.note) * (i - a)) / (b - a), 21, 108)
  return points
}
export function curve(points: number[], fraction: number) {
  const k = clamp(fraction, 0, 1) * (points.length - 1),
    before = Math.floor(k),
    after = Math.min(points.length - 1, before + 1)
  return points[before] + (k - before) * (points[after] - points[before])
}
export const lead = 0.22
// Integrate the drawn pitch sample by sample. The displayed target and the
// synthesized demonstration read from the exact same time-normalized curve.
export function renderSketch(
  x: Sketch,
  a4: number,
  title: string,
  uid = 'drawn-' + crypto.randomUUID(),
): Song {
  const length = x.range[1] - x.range[0]
  if (
    !(length >= 0.05 && length <= 12.000001 && a4 >= 360 && a4 <= 500) ||
    x.points.length !== count ||
    !x.points.every((n) => Number.isFinite(n) && n >= 21 && n <= 108)
  )
    throw RangeError('♪')
  const samples = new Float32Array(Math.ceil((length + 2 * lead) * SR))
  const duration = samples.length / SR
  const hz = (t: number) =>
    t < lead || t >= length + lead ? 0 : freq(curve(x.points, (t - lead) / length), a4)
  let phase = 0
  for (let i = Math.floor(lead * SR); i < (length + lead) * SR; i++) {
    const t = i / SR
    const env = Math.max(0, Math.min(1, (t - lead) / 0.012, (length + lead - t) / 0.025))
    phase += (2 * Math.PI * hz(t)) / SR
    samples[i] = env * (0.18 * Math.sin(phase) + 0.032 * Math.sin(phase * 2) + 0.008 * Math.sin(phase * 3))
  }
  const frames = Array.from({ length: Math.ceil(duration / step) }, (_, i) => {
    const t = i * step,
      h = hz(t)
    return {
      t,
      hz: h,
      confidence: h ? 1 : 0,
      clarity: h ? 1 : 0,
      peak: h ? -13 : -120,
      level: h ? -17 : -120,
      ring: 0,
      air: 0,
      center: h,
    }
  })
  return { kind: '트레이닝', name: title, duration, uid, guide: { samples, frames, start: 0 } }
}
