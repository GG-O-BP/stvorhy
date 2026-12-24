import { clamp, step, midi, type Segment, type Frame } from '../../audio/core.ts'
import { passages } from '../notes.ts'
import { voiced } from '../analysis.ts'
import type { Tone } from '../piano.ts'

export function recentPitch(frames: Frame[]) {
  const tail = frames.slice(-500)
  const from = tail[0]?.t ?? 0
  // Minimal pitch path, deliberately detached from the live track and audio.
  return tail.map(({ t, hz, clarity, confidence, level, peak }) => ({
    t: t - from,
    hz,
    clarity,
    confidence,
    level,
    peak,
    center: 0,
    air: 0,
    ring: 0,
  }))
}
export function repeatTones(frames: Frame[], range: Segment, a4: number): Tone[] {
  const end = Math.min(range[1], range[0] + 8)
  return passages(frames, [range[0], end], true).flatMap((row) => {
    const note = Math.round(row.pitch + 12 * Math.log2(440 / a4))
    const a = clamp(row.start, range[0], end),
      b = clamp(row.end, range[0], end)
    if (note < 21 || note > 108 || b - a < 0.065 || row.clipped > row.frames * 0.15) return []
    return [{ note, start: a - range[0] + 0.2, end: b - range[0] + 0.2 }]
  })
}
export type Zone = { pitch: Segment; level: Segment }
export type Position = 'quiet' | 'both' | 'pitch' | 'level' | 'outside'
export function zoneAt(f: Frame, goal: Zone, a4: number, gate: number, agc: boolean): Position {
  if (!voiced(f) || f.level <= gate || f.peak >= -0.2) return 'quiet'
  const n = midi(f.hz, a4)
  const pitch = goal.pitch[0] <= n && n <= goal.pitch[1]
  if (agc) return pitch ? 'pitch' : 'outside'
  const volume = goal.level[0] <= f.level && f.level <= goal.level[1]
  return pitch ? (volume ? 'both' : 'pitch') : volume ? 'level' : 'outside'
}
export function heldTime(frames: Frame[], goal: Zone, a4: number, gate: number, agc: boolean) {
  const elapsed = { pitch: 0, level: 0, both: 0, outside: 0, quiet: 0 }
  let position: Position = 'quiet',
    streak = 0,
    longest = 0
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i],
      dt = i ? f.t - frames[i - 1].t : step
    if (dt > step * 3 || dt <= 0) streak = 0
    const length = dt > 0 && dt <= step * 3 ? dt : step
    position = zoneAt(f, goal, a4, gate, agc)
    elapsed[position] += length
    if (position === (agc ? 'pitch' : 'both')) {
      streak += length
      longest = Math.max(streak, longest)
    } else streak = 0
  }
  return { ...elapsed, longest, position, held: agc ? elapsed.pitch : elapsed.both, agc }
}
export type Held = ReturnType<typeof heldTime>
