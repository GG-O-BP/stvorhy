import { choralPractice, partNotes } from './choir.ts'
import { barPositions, type Sheet } from '../score.ts'
export type Change = 'lyric' | 'breath' | 'mark' | 'reading'
export type Revision = {
  format: 'part/1'
  id: string
  score: string
  part: number
  bar: number
  index: number
  field: Change
  value: string
  rev: number
}
export async function shapeKey(s: Sheet) {
  // Only the structural identity leaves the device. Personal rehearsal marks,
  // guide mixes, song titles and the unchanged lyrics are intentionally excluded.
  const outline = [
    s.meter,
    s.changes,
    barPositions(s),
    s.parts.map((p) => [p.name, p.notes.map((n) => [n.note, n.start, n.end])]),
  ]
  const bytes = new TextEncoder().encode(JSON.stringify(outline))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
}
export function barOf(edges: number[], beat: number) {
  let a = 0,
    b = edges.length - 1
  while (a + 1 < b) {
    const i = (a + b) >> 1
    if (edges[i] <= beat) a = i
    else b = i
  }
  return a
}
export function unpackPart(raw: string | undefined, s: Sheet, score: string) {
  if (!raw || raw.length > 4096 || !score) return
  try {
    const { format, id, score: base, part, bar, index, field, value, rev }: Revision = JSON.parse(raw)
    if (
      format !== 'part/1' ||
      base !== score ||
      typeof id !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(id) ||
      ![part, bar, index, rev].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      rev === 0 ||
      rev > 1e7
    )
      return
    const n = s.parts[part]?.notes[index]
    if (
      !n ||
      bar !== barOf(barPositions(s), n.start) ||
      !['lyric', 'breath', 'mark', 'reading'].includes(field) ||
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > 300
    )
      return
    return { format, id, score, part, bar, index, field, value, rev } satisfies Revision
  } catch {
    return
  }
}
export function localVersion(v: Revision, edits: Revision[]) {
  return edits
    .filter((x) => x.part === v.part && x.index === v.index && x.field === v.field && x.score === v.score)
    .sort((a, b) => b.rev - a.rev)
}
// One value per changed field. Pronunciation and the conductor's direction
// must both survive, even when their revisions arrive in the other order.
export function latestEdits<T extends Revision>(edits: T[]) {
  const newest = new Map<string, T>()
  for (const v of edits) {
    const key = [v.score, v.part, v.index, v.field].join('/')
    if ((newest.get(key)?.rev ?? 0) < v.rev) newest.set(key, v)
  }
  return [...newest.values()]
}
export function annotatedPart(sheet: Sheet, part: number, edits: Revision[], a4: number, rate = 1, key = 0) {
  const s: Sheet = {
    ...sheet,
    selected: part,
    parts: sheet.parts.map((p, i) => (i !== part ? p : { ...p, notes: p.notes.map((x) => ({ ...x })) })),
  }
  const notes = s.parts[part].notes
  const changes = latestEdits(edits.filter((x) => x.part === part && notes[x.index]))
  for (const x of changes) if (x.field === 'lyric') notes[x.index].text = x.value
  const song = choralPractice(s, rate, key, a4)
  const cues = partNotes(s, part, rate, key)
  const byNote = new Map(cues.map((n, i) => [n.i, song.lyrics?.cues[i]]))
  for (const x of changes) {
    const cue = byNote.get(x.index)
    if (!cue) continue
    if (x.field === 'breath') cue.breath = x.value
    if (x.field === 'mark') cue.direction = x.value
    if (x.field === 'reading') cue.diction = x.value
  }
  for (const cue of byNote.values()) {
    if (cue?.diction) cue.direction = [cue.direction, cue.diction].filter(Boolean).join(' · ')
  }
  return song
}
