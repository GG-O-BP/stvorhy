import { clamp, type Segment, type Song } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { currentCue } from '../../phrase.ts'
import { corrected, percentile } from '../analysis.ts'
import { taskCriteria } from '../criteria.ts'
import { evaluate, completeNotes } from '../performance.ts'
import type { Passage } from '../notes.ts'
import { sameTake } from '../book.ts'

export function evidenceFor(song: Song, take: Summary, r: Segment) {
  return phraseEvidence(song, take, r).notes
}
export function phraseEvidence(song: Song, take: Summary, r: Segment) {
  const x = take.conditions,
    edits = take.edits ?? [],
    a = x?.a4 ?? 440
  const res = evaluate(
    corrected(song.student?.frames ?? [], edits, false, a),
    corrected(song.guide?.frames ?? [], edits, true, a),
    r,
    x,
    edits,
  )
  const cues = song.lyrics?.cues ?? []
  const notes = res.notes.map(({ goal, row, number, reasons }, i) => {
    const cue = cues[currentCue(cues, goal.start + 0.06)]
    const held = edits.filter((e) => e.range[0] < goal.end && e.range[1] > goal.start)
    const manual =
      held.some((e) => e.action === '제외' || e.action.startsWith('목표')) ||
      held.filter((e) => e.action === '보류' || e.action === '확인').at(-1)?.action === '보류'
    const valid =
      x?.intent !== '무성' &&
      x?.intent !== '레이어' &&
      x?.intent !== '낭독 재현' &&
      res.stable &&
      row &&
      !row.over &&
      !reasons.some((k) => k !== 'latency') &&
      !manual
    const prior = res.notes[i - 1]?.goal
    return {
      goal,
      row,
      number,
      valid: !!valid,
      holdReason: manual
        ? ('manual' as const)
        : row?.over
          ? ('clipped' as const)
          : (reasons.find((r) => r !== 'latency') ?? (!valid ? ('uncertain' as const) : undefined)),
      syllable: cue?.text ?? '',
      direction: prior ? Math.sign(goal.pitch - prior.pitch) : 0,
      leap: prior ? Math.abs(goal.pitch - prior.pitch) >= 3 : false,
      range: [goal.start, goal.end] as Segment,
    }
  })
  return { notes, stats: res.stats }
}
export function recurrence(current: Summary, items: { song: Song; take: Summary }[], range: Segment) {
  const spec = taskCriteria(current.conditions)
  const groups = new Map<
    string,
    { range: Segment; label: string; pitch: number[]; onset: number[]; duration: number[] }
  >()
  for (const { song, take } of items) {
    if (!sameTake(current, take)) continue
    const k = take.conditions?.tempo ?? 1
    for (const { valid, goal, row, number, syllable, range: span } of evidenceFor(song, take, range)) {
      if (!valid || !row) continue
      const key = [Math.round(goal.start * k * 100), Math.round(goal.pitch), number, syllable].join('/')
      const g = groups.get(key) ?? {
        range: span,
        label: syllable || '#' + number,
        pitch: [],
        onset: [],
        duration: [],
      }
      if (spec.mode !== 'rhythm' && row.cents != null && row.center != null) g.pitch.push(row.center)
      if (spec.mode !== 'pitch' && row.onset != null) {
        g.onset.push(row.onset)
        g.duration.push(row.duration)
      }
      groups.set(key, g)
    }
  }
  return Array.from(groups.values(), (g) => {
    const count = (f: number[], limit: number) => [
      f.filter((x) => x < -limit).length,
      f.filter((x) => x > limit).length,
    ]
    const counts = [
      ...count(g.pitch, spec?.cents ?? 50),
      ...count(g.onset, spec.entry),
      ...count(g.duration, spec.length),
    ]
    return {
      ...g,
      counts,
      repeat: Math.max(...counts),
      ct: percentile(g.pitch),
      ms: percentile(g.onset),
      length: percentile(g.duration),
    }
  }).sort((a, b) => b.repeat - a.repeat)
}
export function nextSupport(take: Summary, tempo: number, guide: number, changeGuide: boolean) {
  const o = take.observation
  if (
    !o ||
    !completeNotes(o) ||
    o.covered < 80 ||
    !o.matched ||
    o.assessment?.reason ||
    o.assessment?.pass == null
  )
    return { tempo, guide }
  const shift = o.assessment.pass >= 85 ? 1 : o.assessment.pass < 60 ? -1 : 0
  return changeGuide
    ? { tempo, guide: clamp(guide - shift * 0.15, 0, 1) }
    : { tempo: clamp(tempo + shift * 0.05, 0.5, 1.5), guide }
}
export function relatedPhrase(reference: Passage[], other: Passage[]) {
  const n = reference.length
  if (n < 2 || n > other.length) return
  let best:
    | {
        distance: number
        range: Segment
        different: number[]
        count: number
        shift: number
        rate: number
        fit: boolean
      }
    | undefined
  const a = reference[0],
    span = reference[n - 1].start - a.start
  if (!(span > 0)) return
  for (let j = 0; j <= other.length - n; j++) {
    const start = other[j],
      last = other[j + n - 1]
    const rate = (last.start - start.start) / span
    if (!(rate > 0)) continue
    const different: number[] = []
    let distance = 0,
      opposite = 0,
      max = 0
    for (let i = 1; i < n; i++) {
      const x = reference[i],
        y = other[j + i],
        u = reference[i - 1],
        v = other[j + i - 1]
      const dx = x.pitch - u.pitch,
        dy = y.pitch - v.pitch
      const pitch = Math.abs(dx - dy)
      const rhythm = Math.abs(
        Math.log2((Math.max(0.01, x.start - u.start) * rate) / Math.max(0.01, y.start - v.start)),
      )
      if (Math.abs(dx) >= 1 && dx * dy < 0) opposite++
      if (pitch > 0.75 || rhythm > 0.28) different.push(i + 1)
      max = Math.max(max, pitch)
      distance += pitch + rhythm * 2
      if (best?.fit && distance > best.distance) break
    }
    const fit = distance / (n - 1) <= 1.3 && max <= 3 && !opposite
    if (!best || (fit && !best.fit) || (fit === best.fit && distance < best.distance))
      best = {
        distance,
        range: [start.start, last.end],
        count: n,
        different,
        rate,
        shift: start.pitch - a.pitch,
        fit,
      }
  }
  return best
}
