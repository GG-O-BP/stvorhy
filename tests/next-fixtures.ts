import { SR, step, freq, type Segment, type Track, type Frame, type Song } from '../src/audio/core.ts'
import type { Summary } from '../src/history.ts'
import { standard } from '../src/coach/criteria.ts'
export const tones = (ns: number[], gap = 2, len = 100): Frame[] =>
  ns.flatMap((n, j) =>
    Array.from({ length: len }, (_, i) => ({
      hz: freq(n),
      t: step * i + gap * j,
      level: -25,
      peak: -12,
      clarity: 1,
      ring: 0,
      center: 440,
      air: 0,
    })),
  )
export const track = (frames: Frame[]): Track => ({
  frames,
  start: 0,
  samples: new Float32Array(Math.floor(SR * ((frames.at(-1)?.t ?? 0) + step))),
})
export const song = (ns: number[], xs = ns): Song => ({
  uid: 'song',
  name: 'fixture',
  kind: '연습',
  duration: (ns.length - 1) * 2 + 1.6,
  guide: track(tones(ns)),
  student: track(tones(xs)),
})
export const conditions = (range: Segment = [0, 1.6]): NonNullable<Summary['conditions']> => ({
  key: 0,
  backingKey: 0,
  tempo: 1,
  bpm: 80,
  gate: -65,
  latency: 0,
  device: 'mic',
  a4: 440,
  checked: true,
  range,
  guide: 1,
  backing: 1,
  freeTime: false,
  intent: '따라 부르기',
  criteria: { ...standard },
})
export const take = (id = 'v', settings = conditions()): Summary =>
  ({
    id,
    source: 'song',
    role: '수강생',
    profile: 'p',
    created: 40,
    conditions: settings,
    match: 95,
    coverage: 100,
  }) as Summary
