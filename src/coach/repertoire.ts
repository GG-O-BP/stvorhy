import { format, ui } from '../i18n/index.ts'
import { midi, type Frame, type Segment } from '../audio/core.ts'
import { recommend } from './analysis.ts'
import { notePositions } from './notes.ts'
import { sequence, type Tone } from './piano.ts'
import type { Pattern } from './book.ts'

export const aims = ['음역 우선', '긴 음', '도약', '빠른 음 전환']
type Snippet = { range: Segment; focus: Segment; why: string; strength: number }
export type Choice = NonNullable<ReturnType<typeof recommend>> & { snippet?: Snippet; options: Snippet[] }
type Note = { n: number; t: number; end: number }
function runs(frames: Frame[], duration: number, tuning: number) {
  const adjust = midi(440, tuning) - 69
  return notePositions(frames, [0, duration]).map((f) => ({
    t: f.start,
    end: Math.min(duration, f.end),
    n: f.pitch + adjust,
  }))
}

// Fit a constant transposition and common positive tempo scale to all
// matched notes. A wrong first pitch or a held final note must not set
// the reference for every interval in the phrase.
function patternCost(notes: Note[], i: number, target: Tone[], bpm: number) {
  const first = notes[i],
    origin = target[0]
  const n = target.length
  if (n === 1) {
    const ratio = (first.end - first.t) / (origin.end - origin.start)
    return ratio >= 0.5 && ratio <= 2 ? Math.abs(Math.log2(ratio)) : Infinity
  }
  let shift = 0,
    x2 = 0,
    xy = 0
  for (let j = 0; j < n; j++) {
    const tone = target[j],
      note = notes[i + j]
    const x = tone.start - origin.start,
      y = note.t - first.t
    shift += note.n - tone.note
    x2 += x * x
    xy += x * y
  }
  shift /= n
  const ratio = xy / x2
  if (!Number.isFinite(ratio) || ratio < 0.45 || ratio > 2.25) return Infinity
  let cost = 0
  for (let j = 0; j < n; j++) {
    const note = notes[i + j],
      tone = target[j]
    const delta = note.n - tone.note - shift
    const onset = (((note.t - first.t) / ratio - (tone.start - origin.start)) * bpm) / 60
    if (Math.abs(delta) > 1 || Math.abs(onset) > 0.55) return Infinity
    if (j > 0) {
      const rest = tone.start - target[j - 1].end
      const gap = (note.t - notes[i + j - 1].end) / ratio
      if ((Math.abs(rest - gap) * bpm) / 60 > 0.7) return Infinity
    }
    cost += delta * delta + 2 * onset * onset
  }
  return cost / n
}
export function chooseSong(
  frames: Frame[],
  duration: number,
  current: number,
  bounds: Segment,
  tuning: number,
  aim: number,
  pattern?: Pattern,
): Choice | undefined {
  const rec = recommend(frames, bounds, tuning, current)
  if (!rec) return
  const notes = runs(frames, duration, tuning)
  const candidates: Snippet[] = []
  function candidate(start: number, end: number, strength: number, why: string) {
    candidates.push({
      range: [Math.max(0, start - 0.6), Math.min(duration, end + 0.58)],
      focus: [start, end],
      why,
      strength,
    })
  }
  const target = pattern ? sequence({ ...pattern, rounds: 1 }) : undefined
  for (let i = 0; i < notes.length; i++) {
    const a = notes[i],
      d = a.end - a.t
    if (target) {
      const last = notes[i + target.length - 1]
      if (!last) break
      const error = patternCost(notes, i, target, pattern!.bpm)
      if (error < 0.35)
        candidate(a.t, last.end, 1 / (1 + error), pattern!.name + ' ' + ui('· 상대음과 리듬 유사'))
    } else if (aim === 1 && d >= 0.85) candidate(a.t, a.end, d, format('긴 음 {}초', d.toFixed(1)))
    else if (aim === 2 && i && a.t - notes[i - 1].end < 0.35) {
      const delta = Math.round(a.n - notes[i - 1].n)
      if (Math.abs(delta) >= 4 && Math.abs(delta) <= 16)
        candidate(
          notes[i - 1].t,
          a.end,
          Math.abs(delta),
          format(delta > 0 ? '{}반음 상행' : '{}반음 하행', Math.abs(delta)),
        )
    } else if (aim === 3 && i >= 3) {
      const start = notes[i - 3].t
      if (a.end - start < 1.15 && notes.slice(i - 3, i).every((n, j) => notes[i - 2 + j].t - n.end < 0.16))
        candidate(start, a.end, 1 / (a.end - start), format('네 음 전환 {}초', (a.end - start).toFixed(2)))
    }
  }
  if (!aim && !target) {
    if (rec.longest > 0)
      candidate(rec.t, rec.t + rec.longest, 1, format('음역 밖 {}초', rec.longest.toFixed(2)))
    else if (notes.length) candidate(notes[0].t, Math.min(notes[0].t + 6, notes.at(-1)!.end), 1, '첫 구절')
  }
  const options: Snippet[] = []
  for (const row of candidates.sort((a, b) => b.strength - a.strength || a.focus[0] - b.focus[0])) {
    // Adjacent leaps can share an anchor note. Hide only near duplicates.
    if (
      options.some(
        ({ focus: [a, b] }) =>
          Math.min(b, row.focus[1]) - Math.max(a, row.focus[0]) >
          0.67 * Math.min(b - a, row.focus[1] - row.focus[0]),
      )
    )
      continue
    options.push(row)
    if (options.length >= 12) break
  }
  return { ...rec, snippet: options[0], options }
}
