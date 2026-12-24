import { clamp, SR, midi, step, type Track, type Segment, type Song, type Frame } from '../../audio/core.ts'
import type { LogItem } from '../tools/log.ts'
import { taskCriteria } from '../criteria.ts'
import { evidenceFor } from '../tools/progress.ts'
import { sameTake } from '../book.ts'
import { degrees, degreeName, mod } from '../tools/music.ts'
import { chord } from '../groove.ts'
import type { Summary } from '../../history.ts'
import { piano, type Tone } from '../piano.ts'
import { beatMap, type Pulse } from '../meter.ts'
import { voiced, percentile, selectedFrames } from '../analysis.ts'
import { audioClock, barPositions, type Sheet } from '../score.ts'
import { phraseSlots } from './mora.ts'

export type Pair = { notes: Segment; r: Segment; words: string[]; delta: number; count: number }
export function resumePair(answer: LogItem | undefined, r: Segment): Pair | undefined {
  if (
    !answer ||
    answer.author !== 'answer' ||
    answer.values?.length !== 5 ||
    answer.range[0] < r[0] - 0.005 ||
    answer.range[1] > r[1] + 0.005
  )
    return
  const [, n, m, delta, count] = answer.values
  if (
    ![n, m].every((x) => Number.isInteger(x) && x >= 0 && x <= 127) ||
    !(Math.abs(n - m) > 0 && Math.abs(n - m) <= 12) ||
    !Number.isFinite(delta) ||
    count < 2
  )
    return
  return { notes: [n, m], r: answer.range, delta, count, words: answer.text.split(' ') }
}
export function missedPairs(current: Summary, items: { take: Summary; song: Song }[], r: Segment) {
  const groups = new Map<string, Pair>()
  const spec = taskCriteria(current.conditions)
  if (spec.mode === 'rhythm') return []
  for (const { take, song } of items) {
    if (!sameTake(current, take)) continue
    const xs = evidenceFor(song, take, r)
    const slots = phraseSlots(song, r)
    let cursor = 0
    const word = (x: (typeof xs)[number]) => {
      const t = x.goal.start + Math.min(0.06, (x.goal.end - x.goal.start) / 2)
      while (cursor < slots.length && slots[cursor].range[1] <= t) cursor++
      const slot = slots[cursor]
      return slot && slot.range[0] <= t && slot.origin !== 'draft' ? slot.m.kana : x.syllable
    }
    for (let i = 1; i < xs.length; i++) {
      const a = xs[i - 1],
        b = xs[i],
        u = a.row?.center,
        v = b.row?.center
      if (
        u == null ||
        v == null ||
        !a.valid ||
        !b.valid ||
        Math.abs(v - u) <= spec.cents ||
        Math.abs(v) <= spec.cents ||
        a.goal.end + 1.2 < b.goal.start
      )
        continue
      const notes: Segment = [a.goal.pitch, b.goal.pitch].map(Math.round) as Segment
      if (notes[0] === notes[1] || Math.abs(notes[1] - notes[0]) > 12) continue
      const key = notes.join(',') + '/' + Math.sign(v - u)
      const entry = groups.get(key) ?? {
        notes,
        r: [a.goal.start, b.goal.end],
        words: [word(a), word(b)],
        delta: v - u,
        count: 0,
      }
      entry.count++
      groups.set(key, entry)
    }
  }
  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .sort((a, b) => b.count - a.count || Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 2)
}
export const pairTones = (notes: Segment, shift = 0, words?: string[]): Tone[] =>
  notes.map((n, i) => ({
    note: n + shift,
    start: 0.2 + 0.8 * i,
    end: 0.9 + 0.8 * i,
    text: words?.[i] || 'ん',
  }))
export function sungInterval(track: Track, tones: Tone[], a4: number) {
  if (tones.length !== 2) return
  const [a, b] = tones.map((n) => {
    const frames = selectedFrames(track.frames, [n.start, n.end]).filter(
      (f) => voiced(f) && !f.leak && f.peak < -0.2,
    )
    if (frames.length < 4) return NaN
    return percentile(frames.map((f) => midi(f.hz, a4)))
  })
  return Number.isFinite(a + b) ? Math.round(100 * (b - a - (tones[1].note - tones[0].note))) : undefined
}
function rng(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0
    return x / 4294967296
  }
}
const shuffle = <T>(xs: T[], rand: () => number) => {
  const out = [...xs]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
export type Dictation = {
  bars: number
  scale: number
  rest: boolean
  tie: boolean
  pickup: boolean
  root: number
}
export const scales = [
  [0, 2, 4, 5, 7, 9, 11, 12],
  [0, 2, 3, 5, 7, 8, 10, 12],
  [0, 2, 4, 7, 9, 12],
]
export type Slot = { bar: number; beat: number; note: number; kind: 'note' | 'rest' | 'tie' }
export function dictate(d: Dictation, seed: number) {
  const rand = rng(seed),
    pitches = scales[d.scale].map((n) => n + d.root)
  const slots: Slot[] = []
  for (let bar = d.pickup ? -1 : 0; bar < d.bars; bar++) {
    for (let beat = bar < 0 ? 3 : 0; beat < 4; beat++) {
      const prev = slots.at(-1)
      const tied =
        d.tie &&
        !(d.rest && bar === 0 && beat === 2) &&
        prev &&
        prev.kind !== 'rest' &&
        ((bar === 1 && beat === 0) || rand() < 0.17)
      const rest = !tied && d.rest && bar >= 0 && beat === 2 && (bar === 0 || rand() < 0.6)
      const n = tied ? prev.note : !slots.length ? d.root : pitches[Math.floor(rand() * pitches.length)]
      slots.push({ bar, beat, note: rest ? 0 : n, kind: tied ? 'tie' : rest ? 'rest' : 'note' })
    }
  }
  return slots
}
export function dictateTones(slots: Slot[], bpm: number) {
  const beat = 60 / bpm,
    out: Tone[] = []
  slots.forEach((s, i) => {
    if (s.kind === 'rest') return
    const start = 0.2 + i * beat,
      end = start + beat * 0.91
    if (s.kind === 'tie' && out.length) out.at(-1)!.end = end
    else out.push({ note: s.note, start, end, accent: s.beat === 0 })
  })
  return out
}
export function checkDictation(slots: Slot[], answers: string[]) {
  return slots.flatMap((s, i) => {
    const actual = s.kind === 'note' ? String(s.note) : s.kind
    return actual === answers[i] ? [] : [{ i, bar: s.bar, kind: s.kind, note: s.note, actual }]
  })
}
export function tapsOnGrid(xs: number[], seconds: number, n: number) {
  if (!xs.length) return []
  return Array.from(new Set(xs.map((v) => Math.round((v - xs[0]) / seconds)).filter((i) => i >= 0 && i < n)))
}
export const dictationRhythm = (slots: Slot[], mapped: number[]) => {
  if (!mapped.length) return
  const taps = new Set(mapped)
  return slots.map((slot, i) => ({
    i,
    bar: slot.bar,
    beat: slot.beat,
    matched: (slot.kind === 'note') === taps.has(i),
  }))
}
export type Difficulty = {
  low: number
  high: number
  leap: number
  accidentals: number
  rests: number
  meter: number
}
export const defaults: Difficulty = { low: 60, high: 69, leap: 5, accidentals: 2, rests: 2, meter: 4 }
export function sightMetrics(sheet: Sheet) {
  const notes = sheet.parts[sheet.selected].notes
  const ns = notes.map((n) => n.note)
  return {
    low: Math.min(...ns),
    high: Math.max(...ns),
    leap: Math.max(...ns.slice(1).map((n, i) => Math.abs(n - ns[i]))),
    accidentals: ns.filter((n) => !degrees.includes(mod(n))).length,
    rests: notes.filter((v, i) => v.start > (notes[i - 1]?.end ?? 0)).length,
    meter: sheet.meter[0],
  }
}
export function sight(d: Difficulty, seed: number, bpm: number): Sheet | undefined {
  if (
    d.high <= d.low ||
    d.high - d.low > 36 ||
    d.high - d.low < d.leap ||
    d.leap <= 0 ||
    d.rests < 0 ||
    d.rests > 4 ||
    ![3, 4, 6].includes(d.meter)
  )
    return
  const random = rng(seed)
  const compound = d.meter === 6
  const lengths = compound ? [1, 0.5, 0.5, 1] : d.meter === 3 ? [0.5, 0.5, 1, 1] : [1, 0.5, 0.5, 1, 1]
  const pattern = Array.from({ length: 4 }, (_, i) => {
    const values = [...lengths]
    if (i < d.rests) values.splice(values.indexOf(0.5), 1)
    const steps = shuffle(values, random)
    if (i < d.rests) steps.splice(1, 0, 0.5)
    return { i, steps }
  })
  let t = 0
  const times = pattern.flatMap(({ i, steps }) =>
    steps.flatMap((dt, j) => {
      const start = t
      t += dt
      return i < d.rests && j === 1 ? [] : [{ start, end: t }]
    }),
  )
  const misses = new Set<string>()
  function build(i: number, last: number, acc: number, hit: boolean, leap: boolean): number[] | undefined {
    if (acc < 0 || acc > times.length - i || (!hit && last + (times.length - i) * d.leap < d.high)) return
    if (i === times.length) return hit && leap && acc === 0 ? [] : undefined
    const key = [i, last, acc, +hit, +leap].join(',')
    if (misses.has(key)) return
    const choices = i
      ? Array.from({ length: d.high - d.low + 1 }, (_, j) => j + d.low).filter(
          (n) => n !== last && Math.abs(last - n) <= d.leap,
        )
      : [d.low]
    for (const n of shuffle(choices, random)) {
      const next = build(
        i + 1,
        n,
        acc - Number(!degrees.includes(mod(n))),
        hit || n === d.high,
        leap || Math.abs(last - n) === d.leap,
      )
      if (next) return [n, ...next]
    }
    misses.add(key)
  }
  const melody = build(0, d.low, d.accidentals, false, false)
  if (!melody) return
  return {
    title: '♩ ' + seed,
    meter: [d.meter, compound ? 8 : 4],
    selected: 0,
    tempo: [{ at: 0, bpm }],
    parts: [{ name: '♪', gain: 1, notes: times.map((v, i) => ({ ...v, note: melody[i] })) }],
  }
}
// The same notes with reshuffled durations still give away the tune.
export function melodyKey(fingerprint: string) {
  return fingerprint
    .split('/')
    .map((slot) => slot.split(',')[0])
    .join('/')
}
export function freshSight(d: Difficulty, initial: number, bpm: number, seen: Set<string>) {
  for (let i = 0; i < 32; i++) {
    const id = (initial + 104729 * i) % 100000000
    const sheet = sight(d, id, bpm)
    if (!sheet) return
    const pitches = sheet.parts[0].notes.map((n) => n.note).join('/')
    if (!seen.has(pitches)) return id
  }
}
export function notationLayers(n: number, root: number, beats: number) {
  const octave = Math.floor((n - root) / 12)
  return {
    numeric: degreeName(n, root, 2) + ('̇'.repeat(Math.max(0, octave)) || '̣'.repeat(Math.max(0, -octave))),
    octave,
    length:
      beats === 0.75
        ? '_·'
        : beats === 1.5
          ? '·'
          : beats > 1 && (!Number.isInteger(beats) || beats > 5)
            ? ' (' + beats + '♩)'
            : beats >= 1
              ? '—'.repeat(Math.floor(beats) - 1)
              : beats >= 0.5
                ? '_'
                : '=',
    movable: degreeName(n, root, 1),
    fixed: degreeName(n, 60, 1),
    beats,
  }
}
export function offsetModel(points: (number | undefined)[], checked: boolean) {
  const obs = points.flatMap((v, i) => (v != null && Number.isFinite(v) ? [{ v, i }] : []))
  if (obs.length < 3) return
  const x = percentile(obs.map((e) => e.i))
  const meanX = obs.reduce((s, v) => s + v.i, 0) / obs.length
  const meanY = obs.reduce((s, v) => s + v.v, 0) / obs.length
  const slope =
    obs.reduce((s, v) => s + (v.i - meanX) * (v.v - meanY), 0) /
    obs.reduce((s, v) => s + (v.i - meanX) ** 2, 0)
  const offset = meanY - slope * meanX
  const error = Math.sqrt(obs.reduce((s, v) => s + (v.v - offset - slope * v.i) ** 2, 0) / obs.length)
  return {
    offset: checked ? offset : undefined,
    slope,
    error,
    mid: x,
    values: obs.map(({ v, i }) => ({ t: i, y: checked ? v : v - offset })),
  }
}
export type SubBeat = { t: number; bar: number; kind: 'strong' | 'weak' | 'inner'; muted: boolean }
// Read the selected bars on a common subdivision. A pickup keeps its
// shorter duration. Unsupported fractions are never silently rounded.
export function meterFromSheet(sheet: Sheet, range: Segment, tempo: number) {
  const edges = barPositions(sheet),
    clock = audioClock(sheet)
  const spans = edges
    .slice(0, -1)
    .flatMap((a, i) => {
      const b = edges[i + 1]
      if (clock(a) >= range[1] * tempo || clock(b) <= range[0] * tempo) return []
      const meter = sheet.changes?.filter((x) => x.at <= a + 1e-6).at(-1)?.meter ?? sheet.meter
      return [{ a, b, meter }]
    })
    .slice(0, 16)
  if (!spans.length) return
  const unit = [2, 4, 8, 16].find((den) =>
    spans.every(
      ({ a, b, meter }) =>
        den >= meter[1] && Math.abs(((b - a) * den) / 4 - Math.round(((b - a) * den) / 4)) < 1e-6,
    ),
  )
  if (!unit) return
  const bars: string[] = []
  for (const {
    a,
    b,
    meter: [n, d],
  } of spans) {
    const count = Math.round(((b - a) * unit) / 4)
    if (count < 1 || count > 32) return
    const full = Math.abs(b - a - (4 * n) / d) < 1e-6
    const groups =
      full && d === 8 && n >= 6 && n % 3 === 0
        ? Array(n / 3).fill((3 * unit) / d)
        : full && d === 8 && n === 7
          ? [2, 2, 3].map((v) => (v * unit) / d)
          : full && unit > d
            ? Array(n).fill(unit / d)
            : count > 16
              ? [16, count - 16]
              : [count]
    bars.push(groups.join('+'))
  }
  const bpm = clamp(
    Math.round((sheet.tempo.filter((x) => x.at <= spans[0].a).at(-1)?.bpm ?? 90) * tempo),
    40,
    220,
  )
  return { group: new Set(bars).size === 1 ? bars[0] : bars.join(' '), bars: bars.length, unit, bpm }
}
export function accents(p: Pulse, swing: number, mode: string) {
  const map = beatMap({ ...p, divide: 2 })
  const rows = map.events.map((x): SubBeat => {
    const unit = 240 / (x.speed * p.unit)
    const kind = x.strong ? 'strong' : x.sub ? 'inner' : 'weak'
    const muted = mode === 'cycle' ? ['strong', 'weak', 'inner'][x.bar % 3] === kind : mode === kind
    return { t: x.time + (x.sub ? (swing - 0.5) * unit : 0), bar: x.bar, kind, muted }
  })
  return { time: map.time, rows }
}
export function ticks(rows: SubBeat[], length: number) {
  const x = new Float32Array(Math.ceil(length * SR))
  for (const b of rows) {
    if (b.muted) continue
    const first = Math.round(b.t * SR),
      hz = b.kind === 'strong' ? 1660 : b.kind === 'weak' ? 900 : 560
    for (let i = Math.max(0, -first); i < Math.min(0.048 * SR, x.length - first); i++)
      x[first + i] += 0.32 * Math.sin((2 * Math.PI * i * hz) / SR) * Math.exp(-i / 430)
  }
  return x
}
export function timeErrors(heard: number[], target: number[]) {
  // Each click owns only its side of the midpoint, including unequal swing gaps.
  let at = 0
  return target.map((t, i) => {
    const left = t - (t - (target[i - 1] ?? 2 * t - target[i + 1])) / 2
    const right = t + ((target[i + 1] ?? 2 * t - target[i - 1]) - t) / 2
    while (heard[at] < left) at++
    let best: number | undefined
    while (heard[at] < right) {
      const v = heard[at++] - t
      if (best == null || Math.abs(v) < Math.abs(best)) best = v
    }
    return best == null ? undefined : Math.round(best * 1000)
  })
}
export function tapPattern(expected: number[], taps: number[]) {
  return expected
    .slice(1)
    .map((v, i) =>
      taps[i + 1] == null ? undefined : Math.round((taps[i + 1] - taps[i] - v + expected[i]) * 1000),
    )
}
export function vowelTimes(song: Song, r: Segment, track?: Track) {
  const cues = song.lyrics?.cues ?? []
  const all = phraseSlots(song, r).filter((x) => x.m.vowel)
  return all.map((x) => {
    const cue = cues[x.index],
      bound = track?.diction?.[x.index]
    const v = bound?.parts?.[x.part] ?? (x.part === 0 ? bound : undefined)
    return {
      text: x.m.kana,
      t: cue.vowel != null && !x.part ? cue.vowel : x.range[0],
      actual: v && v.evidence >= 0.15 ? v.vowel : undefined,
      origin: x.origin,
    }
  })
}
export const intervals = [
  [3, 6, 5],
  [4, 5, 4],
  [5, 4, 3],
  [7, 3, 2],
  [9, 5, 3],
  [12, 2, 1],
] as const
export function tuningCents(index: number, pure: boolean) {
  const [semitones, a, b] = intervals[index]
  return pure ? 1200 * Math.log2(a / b) : semitones * 100
}
export function chordRole(note: number, symbol: string) {
  const harmony = chord(symbol)
  const position = harmony.findIndex((n) => mod(n) === mod(note))
  const targets = harmony
    .map((k) => k + 12 * Math.round((note - k) / 12))
    .sort((a, b) => Math.abs(note - a) - Math.abs(note - b))
  return { position, core: position >= 0 && position < 4, targets }
}
export function harmonyExercise(root: number, target: number, a4: number, bed: Float32Array) {
  const song = piano(
    [
      { start: 0.3, end: 1.65, note: root },
      { start: 1.8, end: 3.2, note: target },
    ],
    '♬',
    a4,
  )
  song.backing = bed
  return song
}
export class HummingRound {
  band: Segment
  targets: number[]
  index = 0
  held = 0
  total = 0
  count = 0
  rests = 0
  paused = false
  silent = 0
  read = 0
  cents?: number
  constructor(band: Segment, count: number, seed: number) {
    const roll = rng(seed),
      [lo, hi] = band
    this.band = [lo, hi]
    this.targets = []
    for (let i = 0; i < count; i++) {
      const prev = this.targets.at(-1)
      if (prev == null || lo === hi) this.targets.push(lo + Math.floor(roll() * (hi - lo + 1)))
      else {
        const n = lo + Math.floor(roll() * (hi - lo))
        this.targets.push(n >= prev ? n + 1 : n)
      }
    }
  }
  update(fs: Frame[], a4: number) {
    while (this.read < fs.length && this.index < this.targets.length) {
      const f = fs[this.read++]
      if (!voiced(f) || f.leak || f.peak >= -0.2) {
        this.silent += step
        if (this.silent >= 0.08) {
          this.held = 0
          this.cents = undefined
        }
        if (this.silent > 0.35 && !this.paused) {
          this.paused = true
          this.rests++
          this.held = 0
          this.cents = undefined
        }
        continue
      }
      this.silent = 0
      this.paused = false
      this.cents = clamp(Math.round((midi(f.hz, a4) - this.targets[this.index]) * 100), -1200, 1200)
      if (Math.abs(this.cents) <= 50) {
        this.held += step
        this.total += step
      } else this.held = 0
      if (this.held >= 0.45) {
        this.index++
        this.held = 0
        this.cents = undefined
        this.count++
      }
    }
    return this.index >= this.targets.length
  }
}
