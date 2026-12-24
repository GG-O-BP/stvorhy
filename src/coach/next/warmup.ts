import {
  clamp,
  midi,
  step,
  type Cue,
  type Frame,
  type Segment,
  type Song,
  type Track,
} from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { selectedFrames, voiced, percentile } from '../analysis.ts'
import { differences } from '../criteria.ts'
import { noteWords } from './repertoire.ts'
import type { Tone } from '../piano.ts'
import type { LogItem } from '../tools/log.ts'
import { pauses } from '../tools/routine.ts'
import { regionCues, cueMatches } from '../tools/words.ts'
import { moraSlots } from './mora.ts'
export type ToolSetup = {
  kind: string
  name: string
  diameter: string
  length: string
  position: string
  water: boolean
}
export function readSetup(kind: string, data?: string): ToolSetup {
  const empty = { kind, name: '', diameter: '', length: '', position: '', water: false }
  if (!data || kind === 'hum') return empty
  try {
    const x = JSON.parse(data)
    if (x?.kind !== kind) return empty
    for (const k of ['name', 'position', 'length', 'diameter'] as const)
      if (typeof x[k] === 'string' && (kind === 'tube' || k === 'name' || k === 'position'))
        empty[k] = x[k].slice(0, 300)
    empty.water = kind === 'tube' && x.water === true
  } catch {
    /* Legacy entries have just the summary. */
  }
  return empty
}
export const setupDescription = (a: ToolSetup) =>
  [
    a.name.trim(),
    a.diameter.trim() && 'Ø ' + a.diameter.trim() + ' mm',
    a.length.trim() && a.length.trim() + ' cm',
    a.position.trim(),
    a.water && 'H₂O',
  ]
    .filter(Boolean)
    .join(' · ')
export const exerciseMode = (kind: string, choice: string) =>
  choice === 'timer'
    ? 'timer'
    : choice === 'compare'
      ? 'voice'
      : kind === 'tube' || kind === 'mask'
        ? 'observe'
        : 'voice'
export function compareWarmup(a: Summary, b: Summary, x: Track, y: Track) {
  const diff = differences(a, b)
  const first = (t: Track) => {
    const frames = t.frames.filter((f) => voiced(f) && !f.leak && f.peak < -0.2)
    // Reject isolated onset glitches and use a short sound, not one pitch frame.
    for (let i = 0; i + 3 < frames.length; i++) {
      const start = frames[i].t
      if (frames[i + 3].t - start > 0.08) continue
      return percentile(
        frames
          .slice(i, i + 6)
          .filter((f) => f.t <= start + 0.09)
          .map((f) => f.hz),
      )
    }
  }
  const u = first(x),
    v = first(y)
  if (u == null || v == null || Math.abs(midi(u) - midi(v)) > 0.7) diff.push('first')
  if (a.conditions?.input?.distance == null || b.conditions?.input?.distance == null) diff.push('distance?')
  return diff
}
export function reflectPhrase(song: Song, r: Segment, band: Segment, root: number, a4 = 440) {
  const notes = noteWords(
    selectedFrames(song.guide?.frames ?? [], r),
    song.duration,
    song.lyrics?.cues ?? [],
    a4,
  ).slice(0, 10)
  if (!notes.length) return
  const span = notes.map((n) => Math.round(n.pitch - notes[0].pitch))
  const lo = band[0] - Math.min(...span),
    hi = band[1] - Math.max(...span)
  if (hi < lo) return
  const start = clamp(root, lo, hi)
  const tones: Tone[] = notes.map((n, i) => ({
    note: start + span[i],
    text: n.vowel || 'ん',
    start: 0.28 + n.start - notes[0].start,
    end: 0.28 + n.end - notes[0].start,
  }))
  if (tones.at(-1)!.end > 80) return
  return { tones, start, shifted: start !== root, unknown: notes.filter((n) => !n.vowel).length }
}
export function cellQuality(fs: Frame[], r: Segment, note: number, a4: number) {
  const all = selectedFrames(fs, r)
  const frames = all.filter((f) => voiced(f) && f.peak < -0.2 && !f.leak)
  const confident =
    frames.length >= 12 &&
    frames.length * step >= (r[1] - r[0]) * 0.55 &&
    frames.length >= all.length * 0.6 &&
    !all.some((f) => f.leak || f.peak >= -0.2)
  const cents = confident
    ? Math.round((percentile(frames.map((f) => midi(f.hz, a4))) - note) * 100)
    : undefined
  return { confident, cents, hit: cents == null ? undefined : Math.abs(cents) <= 50 }
}
export function revisitCells([lo, hi]: Segment, vowel: string, logs: LogItem[]) {
  return Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i)
    .map((n) => {
      const group = logs.filter(
        (e) =>
          ((e.tool === 'N057' || e.tool === 'D06') && e.value === n && e.tag === vowel) ||
          (e.tool === 'N057' && e.tag === 'try' && e.values?.[0] === n && e.text === vowel),
      )
      const last = group.find((e) => e.tool === 'N057' && e.text === 'skip') ?? group[0]
      const count = group.filter((e) => e.tool === 'D06' || (e.tag === vowel && e.values?.[0] === 1)).length
      const state = !last
        ? 'empty'
        : last.text === 'skip'
          ? 'skip'
          : last.text === 'failed'
            ? 'failed'
            : last.tag === 'try'
              ? 'pending'
              : count < 2
                ? 'thin'
                : 'ready'
      return { n, count, state, last }
    })
    .sort((a, b) => a.count - b.count || a.n - b.n)
}
export const doubleScale = ([lo, hi]: Segment, bpm: number, vowel: string): Tone[] => {
  const pitches = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  const step = 60 / bpm
  return [...pitches, ...[...pitches].reverse()].map((note, i) => {
    const start = 0.25 + step * (i + Number(i >= pitches.length))
    return { start, end: start + 0.9 * step, note, text: vowel }
  })
}
export function directionWindow([lo, hi]: Segment, bpm: number, range: Segment, down: boolean): Segment {
  const interval = 60 / bpm
  const split = 0.25 + (hi - lo + 1.5) * interval
  return down ? [clamp(split, range[0], range[1]), range[1]] : [range[0], clamp(split, range[0], range[1])]
}
export function directionRows(logs: LogItem[], vowel: string, bpm: number) {
  return (['up', 'down'] as const).map((tag) => ({
    tag,
    rows: logs.filter((e) => e.tag === tag && e.value === bpm && e.text === vowel && e.values?.length === 2),
  }))
}
// UTC timestamps in milliseconds. Union is measured separately for real and
// manually logged durations so overlaps can be reviewed instead of counted twice.
export function union(intervals: Segment[]) {
  const out: Segment[] = []
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    if (!(end > start)) continue
    const prev = out.at(-1)
    if (prev && start <= prev[1]) prev[1] = Math.max(prev[1], end)
    else out.push([start, end])
  }
  return out.reduce((a, [b, c]) => a + c - b, 0)
}
export function activities(logs: LogItem[], takes: Summary[], range: Segment) {
  const crop = ([a, b]: Segment): Segment => [Math.max(a, range[0]), Math.min(b, range[1])]
  const hand = logs.flatMap((e) =>
    e.tool === 'N059' && e.values?.length === 2 ? [crop([e.values[0], e.values[1]])] : [],
  )
  const actual = takes
    .filter(
      (t) =>
        t.conditions &&
        !['외부 입력', 'file'].includes(t.conditions.device) &&
        !['무성', '레이어'].includes(t.conditions.intent),
    )
    .map((t) => crop([t.created - t.seconds * 1000, t.created]))
  const input = union(hand),
    recorded = union(actual),
    total = union([...hand, ...actual])
  return { input, recorded, total, overlap: input + recorded - total }
}
export function breathEdges(song: Song, voice: Track, r: Segment, original?: Cue[]) {
  const cues = song.lyrics?.cues ?? []
  const matches = original && cueMatches(original, cues)
  const gaps = pauses(
    voice.frames.filter((f) => !f.leak),
    r,
  )
  return regionCues(cues, r, song.duration).flatMap(({ cue, i }) => {
    if (!i || !(cue.breath || cue.alternate)) return []
    const prev = cues[i - 1],
      unit = moraSlots(prev, i - 1, cue.t).at(-1)
    const before = voice.diction?.[matches?.[i - 1] ?? i - 1],
      after = voice.diction?.[matches?.[i] ?? i]
    const tail = before?.parts?.length
      ? before.parts[unit?.part ?? before.parts.length - 1]
      : unit == null || unit.part === 0
        ? before
        : undefined
    const head = after?.parts?.[0] ?? after
    const onset = tail && tail.evidence >= 0.15 ? tail.vowel : undefined
    const next = head && head.evidence >= 0.15 ? head.vowel : undefined
    const near = next ?? cue.t
    const gap = gaps
      .filter(
        (x) =>
          x[0] >= Math.max(prev.t, onset ?? 0) && Math.abs(x[1] - near) < 0.8 && Math.abs(x[1] - cue.t) < 0.8,
      )
      .sort((a, b) => Math.abs(a[1] - near) - Math.abs(b[1] - near))[0]
    const previous = gap && onset != null && gap[0] >= onset ? gap[0] - onset : undefined
    const plan = unit && unit.origin !== 'draft' ? unit.range[1] - unit.range[0] : undefined
    const inside = gap ? selectedFrames(voice.frames, gap) : []
    // A missing audio buffer cannot establish silence or a breath.
    const silence =
      gap && inside.length && inside.length * step >= (gap[1] - gap[0]) * 0.8 && !inside.some((f) => f.leak)
        ? Math.min(gap[1] - gap[0], inside.filter((f) => f.level < -60).length * step)
        : undefined
    return [
      {
        cue,
        prev,
        at: cue.t,
        gap,
        previous,
        plan,
        silence,
        next,
        short: previous != null && plan != null && previous + 0.09 < plan,
      },
    ]
  })
}
