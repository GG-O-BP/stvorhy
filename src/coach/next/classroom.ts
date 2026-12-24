import type { Song, Segment } from '../../audio/core.ts'
import { regionCues } from '../tools/words.ts'
import { parseKana } from '../../audio/kana.ts'

export type Turn = { role: string; start: number; end: number; line: string }
export type TurnPlan = { source?: string; tempo: number; range: Segment; turns: Turn[]; at: number }
export type PublicSlide = { line: string; target: string }
export function phraseRows(song: Song, r: Segment): Turn[] {
  const rows = regionCues(song.lyrics?.cues ?? [], r, song.duration).flatMap(({ cue, end }) => {
    const start = Math.max(cue.t, r[0]),
      stop = Math.min(end, r[1]),
      line = (cue.original || cue.text).trim()
    return line && stop > start ? [{ role: '', line, start, end: stop }] : []
  })
  return rows.length ? rows : [{ role: '', line: '', start: r[0], end: r[1] }]
}
// Project from an allowlist. No book, cue object, titles, comments, goals or ids
// enter a view on a second screen.
export const slide = (line: string, target: string, permit: boolean): PublicSlide => ({
  line: line.trim().slice(0, 300),
  target: permit ? target.trim().slice(0, 100) : '',
})
// Public prompts are derived only from the public line. Keep an initial
// Japanese word together when there is no space at the word boundary.
const words =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : undefined
export function firstWord(line: string) {
  const head =
    line
      .trim()
      .replace(/^[「『（(“‘"'…、。！？!?,.\s]+/u, '')
      .split(/[\s、。！？!?,.]+/u)[0] ?? ''
  const first = words?.segment(head).containing(0)?.segment ?? head
  if (first.length <= 5) return first
  const parts = parseKana(first)
  if (parts.length && parts.every((m) => m.kind !== 'unknown'))
    return parts
      .slice(0, 3)
      .map((m) => m.kana)
      .join('')
  return Array.from(first).slice(0, 4).join('')
}
export function turnSlide(turn: Turn): PublicSlide {
  return { target: turn.role.trim().slice(0, 32), line: firstWord(turn.line) }
}
export function defaultPlan(song: Song, r: Segment, tempo: number): TurnPlan {
  const parts = phraseRows(song, r).slice(0, 24)
  if (parts.length === 1 && r[1] - r[0] >= 1) {
    const first = parts[0]
    const middle = (r[0] + r[1]) / 2
    const line = first.line.trim()
    // When there is only one line, seed two editable prompts using a
    // visible word boundary. The mid-point is a proposed turn, not alignment.
    const breaks = words
      ? Array.from(words.segment(line))
          .filter((s) => s.isWordLike && s.index > 0)
          .map((s) => s.index)
      : Array.from(line.matchAll(/\s+/gu), (match) => match.index!)
    const split =
      breaks.sort((a, b) => Math.abs(a - line.length / 2) - Math.abs(b - line.length / 2))[0] ?? line.length
    parts[0] = { ...first, line: line.slice(0, split).trim(), start: r[0], end: middle }
    parts.push({ role: 'B', line: line.slice(split).trim(), start: middle, end: r[1] })
  }
  return {
    source: song.uid,
    range: [...r],
    tempo,
    turns: parts.map((x, i) => ({ ...x, role: i % 2 ? 'B' : 'A' })),
    at: 0,
  }
}
// Subtract every other slot before enabling personal recording, even
// for rearranged, contained or overlapping non-neighboring slots.
export function partitionTurns(turns: Turn[], index: number) {
  const selected = turns[index]
  const own: Segment[] = [],
    shared: Segment[] = []
  if (!selected) return { own, shared }
  const edges = new Set([selected.start, selected.end])
  for (const row of turns)
    for (const t of [row.start, row.end]) if (t > selected.start && t < selected.end) edges.add(t)
  const points = Array.from(edges).sort((a, b) => a - b)
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    const target = turns.some((t, k) => k !== index && t.start < b && t.end > a) ? shared : own
    if (target.at(-1)?.[1] === a) target.at(-1)![1] = b
    else target.push([a, b])
  }
  return { own, shared }
}
export function validPlan(x: TurnPlan, duration: number) {
  return (
    !!x &&
    Array.isArray(x.turns) &&
    x.turns.length >= 1 &&
    x.turns.length <= 24 &&
    x.turns.every(
      (t) =>
        t &&
        typeof t.role === 'string' &&
        !!t.role.trim() &&
        typeof t.line === 'string' &&
        Number.isFinite(t.start) &&
        Number.isFinite(t.end) &&
        t.start >= 0 &&
        t.end <= duration + 0.0001 &&
        t.end - t.start >= 0.05,
    )
  )
}
