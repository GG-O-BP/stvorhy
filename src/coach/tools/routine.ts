import { midi, step, type Frame, type Segment, type Track } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { selectedFrames, voiced, percentile } from '../analysis.ts'
import { day } from './log.ts'
export type Limits = { day: number; top: number; repeats: number }
export function blocked(
  limits: Limits | undefined,
  records: Summary[],
  frames: Frame[],
  r: Segment,
  a4: number,
) {
  if (!limits || limits.day !== day()) return
  if (
    records.filter(
      (v) => v.created >= limits.day && v.role === '수강생' && v.conditions?.device !== '외부 입력',
    ).length >= limits.repeats
  )
    return 'repeats'
  if (selectedFrames(frames, r).some((f) => voiced(f) && midi(f.hz, a4) > limits.top + 0.5)) return 'high'
}
export function usage(track: Track, a4: number, high: number) {
  let longest = 0,
    seconds = 0,
    top = 0,
    run = 0,
    last = -1,
    lo = Infinity,
    hi = -Infinity
  for (const f of track.frames) {
    if (!voiced(f)) continue
    const n = Math.round(midi(f.hz, a4))
    run = f.t - last < step * 1.8 ? run + step : step
    seconds += step
    last = f.t
    longest = Math.max(longest, run)
    if (n >= high) top += step
    lo = Math.min(lo, n)
    hi = Math.max(hi, n)
  }
  return { longest, seconds, top, lo, hi }
}
export function pauses(frames: Frame[], r: Segment) {
  const rows: Segment[] = []
  let prev = -1
  for (const f of selectedFrames(frames, r)) {
    if (!voiced(f)) continue
    if (prev >= 0 && f.t - prev > 0.12) rows.push([prev + step, f.t])
    prev = f.t
  }
  return rows
}
export function relativeLevel(frames: Frame[], r: Segment, gate: number) {
  const f = selectedFrames(frames, r).filter((p) => p.level > gate)
  const third = Math.floor(f.length / 3)
  if (third < 3 || f.some((v) => v.peak >= -0.2)) return
  return {
    duration: f.length * step,
    levels: [0, 1, 2].map((i) => percentile(f.slice(i * third, (i + 1) * third).map((x) => x.level))),
  }
}
export function week(t: number) {
  const d = new Date(day(t))
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return +d
}
