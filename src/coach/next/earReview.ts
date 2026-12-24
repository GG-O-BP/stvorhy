import { type Song, type Segment, type Track, clamp } from '../../audio/core.ts'
import { passages } from '../notes.ts'
import { phraseEvidence } from '../tools/progress.ts'
import { requiredPitchPairs } from '../analysis.ts'
import { taskCriteria, type Reason } from '../criteria.ts'
import { speechRegions } from '../tools/audio.ts'
import type { Summary } from '../../history.ts'

export type Feedback = {
  index: number
  range: Segment
  target?: Segment
  syllable: string
  delta?: number
  entry?: number
  duration?: number
  late?: boolean
  fault: boolean
  unchecked: boolean
  missing: boolean
  holdReason?: Reason | 'manual' | 'coverage'
}
export type PhraseHold =
  { kind: 'coverage'; paired: number; targets: number; required: number } | { kind: 'clipped' }
export type Review = { notes: Feedback[]; hold?: PhraseHold }
export function heardNotes(song: Song, take: Summary, range: Segment): Feedback[] {
  return heardPhrase(song, take, range).notes
}
export function heardPhrase(song: Song, take: Summary, range: Segment): Review {
  if (!song.student || take.conditions?.mixed) return { notes: [] }
  const x = take.conditions,
    spec = taskCriteria(x)
  if (!song.guide)
    return {
      notes: passages(song.student.frames, range, true).map((n, i) => ({
        index: i + 1,
        range: [n.start, n.end],
        fault: false,
        unchecked: true,
        syllable: '',
        missing: false,
      })),
    }
  const { stats, notes } = phraseEvidence(song, take, range)
  // Use the same corrected frames, interval and raw counts as the assessment.
  // A phrase-wide decision cannot say which individual mora was missed.
  const hold: PhraseHold | undefined =
    !notes.length || x?.intent === '무성' || x?.intent === '레이어'
      ? undefined
      : stats.reason === '입력 과다'
        ? { kind: 'clipped' }
        : stats.reason === '비교 부족'
          ? {
              kind: 'coverage',
              paired: stats.total,
              targets: stats.targets,
              required: requiredPitchPairs(stats.targets),
            }
          : undefined
  return {
    hold,
    notes: notes.map(({ row, goal, syllable, valid, number, holdReason }) => {
      const pitch = valid && spec.mode !== 'rhythm' && row?.cents != null ? row.center : undefined
      const rhythm = valid && spec.mode !== 'pitch' && x?.checked && !x.freeTime && row?.onset != null
      const fault =
        (pitch != null && Math.abs(pitch) > spec.cents) ||
        !!(rhythm && row && (Math.abs(row.onset!) > spec.entry || Math.abs(row.duration) > spec.length))
      return {
        index: number,
        target: [goal.start, goal.end],
        syllable,
        delta: pitch,
        entry: rhythm ? row?.onset : undefined,
        duration: rhythm ? row?.duration : undefined,
        fault,
        unchecked: !valid || (spec.mode !== 'pitch' && !rhythm) || (spec.mode !== 'rhythm' && pitch == null),
        missing: !valid,
        holdReason: hold && holdReason === 'uncertain' ? hold.kind : holdReason,
        range: [Math.min(goal.start, row?.heard ?? goal.start), Math.max(goal.end, row?.until ?? goal.end)],
      }
    }),
  }
}
export function advanceNote(rows: Feedback[], current: number, direction: number, onlyFaults = false) {
  for (let j = 1; j <= rows.length; j++) {
    const next = (current + direction * j + rows.length) % rows.length
    if (!onlyFaults || rows[next].fault) return next
  }
  return current
}
export type Marker = { id: string; at: number; role: string; note: string }
export type Chapter = { range: Segment; markers: Marker[] }
export function outline(
  track: Track,
  range: Segment,
  gate: number,
  pause: number,
  marks: Marker[],
  bridges: Segment[],
) {
  const spans = speechRegions(track, range, gate, pause)
  const all = spans.map((r): Chapter => ({ range: [...r], markers: [] }))
  const valid = marks.filter((m) => Number.isFinite(m.at) && m.at >= range[0] && m.at < range[1])
  // Never rebase timestamps. An isolated mark in a gap gets a short local
  // window. Joining adjacent speech only changes the listening interval.
  for (const m of valid) {
    const active = all.find((v) => v.range[0] <= m.at && v.range[1] >= m.at)
    if (active) active.markers.push(m)
    else all.push({ range: [Math.max(range[0], m.at - 0.25), Math.min(range[1], m.at + 0.45)], markers: [m] })
  }
  const windows = all.sort((a, b) => a.range[0] - b.range[0])
  const out: Chapter[] = []
  for (const item of windows) {
    const prior = out.at(-1)
    if (
      prior &&
      (item.range[0] <= prior.range[1] || bridges.some(([a, b]) => a <= prior.range[1] && b >= item.range[0]))
    ) {
      prior.range[1] = Math.max(prior.range[1], item.range[1])
      prior.markers.push(...item.markers)
    } else out.push(item)
  }
  for (const item of out) item.markers.sort((a, b) => a.at - b.at)
  return out
}
export function hearRange(r: Segment, clip: Segment, pad = 0.16): Segment {
  return [clamp(r[0] - pad, clip[0], clip[1]), clamp(r[1] + pad, clip[0], clip[1])]
}
