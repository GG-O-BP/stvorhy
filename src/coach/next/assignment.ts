import { SR, type Song, type Segment, type Cue, type Track, clamp } from '../../audio/core.ts'
import { audioClock, barPositions, type Sheet } from '../score.ts'
import { scoreCut } from './audition.ts'
import { barOf } from './revisions.ts'
import { shiftedExcerpt } from './alignment.ts'
import { selectedFrames } from '../analysis.ts'
import type { Setting, Assignment } from '../book.ts'
export type Snippet = { start: number; end: number; tempo: number; bar?: number }
export function validSnippet(x: Snippet) {
  return (
    !!x &&
    [x.start, x.end, x.tempo].every(Number.isFinite) &&
    x.start >= 0 &&
    x.end > x.start &&
    x.end <= 86400 &&
    x.tempo >= 0.1 &&
    x.tempo <= 4 &&
    (x.bar == null || (Number.isSafeInteger(x.bar) && x.bar > 0))
  )
}
export function sourceRange(task: Assignment, range: Segment = task.range, tempo = task.tempo): Segment {
  const x = task.excerpt
  const shift = (v: number) => (x?.start ?? 0) + (v * tempo) / (x?.tempo ?? task.tempo)
  return [shift(range[0]), shift(range[1])]
}
function localTrack(t: Track, r: Segment): Track {
  const samples = shiftedExcerpt(t.samples, t.start, r)
  const frames = selectedFrames(t.frames, r).map(
    ({ t, hz, harmonic, confidence, level, peak, clarity, ring, air, center }) => ({
      t: t - r[0],
      hz,
      harmonic,
      confidence,
      level,
      peak,
      clarity,
      ring,
      air,
      center,
    }),
  )
  return { samples, start: 0, frames }
}
function safeCue(c: Cue, r: Segment): Cue[] {
  const [a, b] = r
  if (c.t < a || c.t >= b) return []
  const { text, original, kana, spoken, readingKo, meaning, ipa, lang } = c
  const inner = (v?: number) => (v != null && v >= a && v < b ? v - a : undefined)
  const times = (v?: number[]) => v?.filter((t) => inner(t) != null).map((t) => t - a)
  return [
    {
      t: c.t - a,
      text,
      original,
      kana,
      spoken,
      readingKo,
      meaning,
      ipa,
      lang,
      marks: times(c.marks),
      planned: c.planned,
      plannedEnd: c.plannedEnd != null && c.plannedEnd > c.t ? Math.min(b, c.plannedEnd) - a : undefined,
      turns: times(c.turns),
      melisma: times(c.melisma),
      mora: c.mora?.filter((m) => c.t + m.offset < b).map(({ roman, offset }) => ({ roman, offset })),
      vowel: inner(c.vowel),
      consonant: inner(c.consonant),
      coda: inner(c.coda),
    },
  ]
}
function clippedSheet(sheet: Sheet, rate: number, r: Segment, include: boolean) {
  const edges = barPositions(sheet),
    at = audioClock(sheet)
  const inverse = (time: number) => {
    let a = 0,
      b = edges.at(-1)!
    for (let i = 0; i < 56; i++) {
      const m = (a + b) * 0.5
      if (at(m) < time * rate) a = m
      else b = m
    }
    return Math.round(b * 1e7) / 1e7
  }
  const from = inverse(r[0]),
    to = inverse(r[1])
  const omitted = new Set(sheet.omitted)
  let first = barOf(edges, from)
  while (first < edges.length - 2 && omitted.has(first)) first++
  const bar = first + 1
  if (!include || !(to > from)) return { bar }
  // A printed syllable often starts before a cut note. Keep pitches and timing
  // only. Explicitly selected timed lyrics travel once, in the lyric lane.
  const src: Sheet = {
    title: '♪',
    fifths: sheet.fifths,
    minor: sheet.minor,
    clef: sheet.clef,
    meter: sheet.meter,
    selected: sheet.selected,
    barlines: edges,
    omitted: sheet.omitted,
    sync: sheet.sync,
    tempo: sheet.tempo.map(({ at, bpm }) => ({ at, bpm })),
    changes: sheet.changes?.map(({ at, meter }) => ({ at, meter })),
    parts: sheet.parts.flatMap((p, i) => {
      const notes = p.notes.flatMap(({ start, end, note }) =>
        start < to &&
        end > from &&
        at(start) < r[1] * rate - 1e-7 &&
        at(end) > r[0] * rate + 1e-7 &&
        at(end) > at(start)
          ? [{ start, end, note }]
          : [],
      )
      return [{ notes, name: '#' + (i + 1), gain: p.gain }]
    }),
  }
  if (!src.parts.some((p) => p.notes.length)) return { bar }
  const score = scoreCut(src, [from, to])
  // scoreCut already projected omitted bars and the tempo of each retained
  // span. Preserve any silence from the start of the clip to its first beat.
  const lead = at(from) - r[0] * rate
  if (lead > 1 / SR) score.sync = [{ beat: 0, time: lead }]
  return { score, bar }
}
export type ScopeOptions = { lyrics: boolean; score: boolean; bed: boolean; count: number }
export function lessonCut(song: Song, setting: Setting, opt: ScopeOptions, source: string) {
  const [a, b] = setting.range
  if (!song.guide || !(a >= 0 && b <= song.duration + 0.00001 && b - a >= 0.08 && b - a < 3600))
    throw Error('가이드와 구간을 확인하세요.')
  const r: Segment = [Math.ceil(a * SR - 1e-6) / SR, Math.floor(b * SR + 1e-6) / SR]
  const duration = r[1] - r[0]
  const guide = localTrack(song.guide, r)
  const backing = opt.bed && song.backing ? shiftedExcerpt(song.backing, setting.offset, r) : undefined
  const cues = opt.lyrics ? song.lyrics?.cues.flatMap((c) => safeCue(c, r)) : undefined
  const score = song.sheet ? clippedSheet(song.sheet, setting.tempo, r, opt.score) : undefined
  const excerpt: Snippet = { start: r[0], end: r[1], bar: score?.bar, tempo: setting.tempo }
  const songOut: Song = {
    uid: source,
    name: '♪ ' + (score?.bar ? '#' + score.bar : '1'),
    kind: '트레이닝',
    duration,
    guide,
    backing,
    sheet: opt.score ? score?.score : undefined,
    lyrics: cues?.length ? { language: song.lyrics!.language, cues } : undefined,
  }
  const local: Setting = {
    tempo: setting.tempo,
    key: setting.key,
    backingKey: setting.backingKey,
    bpm: setting.bpm,
    source,
    title: songOut.name,
    range: [0, duration],
    offset: 0,
    count: clamp(opt.count, 0, 8),
    mix: { guide: setting.mix.guide, backing: backing ? setting.mix.backing : 0, student: 0 },
  }
  return { song: songOut, setting: local, excerpt }
}
