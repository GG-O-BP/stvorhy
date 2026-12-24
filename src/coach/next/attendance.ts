import type { Song, Segment } from '../../audio/core.ts'
import { passages } from '../notes.ts'
import { piano, type Tone } from '../piano.ts'
import { partNotes } from './choir.ts'
import type { LogItem } from '../tools/log.ts'
import type { Setting } from '../book.ts'
import { csv } from './instruments.ts'

// Use bar times already clipped by lessonBars to the teacher's selection.
// Absent end points can be omitted bars, never extend into adjacent material.
export function practiceBars(
  bars: { bar: number; range: Segment; timed: boolean }[],
  first: number,
  last: number,
): Segment | undefined {
  const from = bars.find((b) => b.timed && b.bar === first),
    to = bars.find((b) => b.timed && b.bar === last)
  if (!from || !to || first > last || !(to.range[1] > from.range[0])) return
  return [from.range[0], to.range[1]]
}
export type PartMusic = { bpm: number; a4: number; tones: Tone[] }
export function validMusic(x: PartMusic) {
  return (
    !!x &&
    Number.isFinite(x.bpm) &&
    x.bpm >= 20 &&
    x.bpm <= 300 &&
    Number.isFinite(x.a4) &&
    x.a4 >= 360 &&
    x.a4 <= 500 &&
    Array.isArray(x.tones) &&
    x.tones.length <= 5000 &&
    x.tones.length > 0 &&
    x.tones.every(
      (t, i) =>
        !!t &&
        Number.isInteger(t.note) &&
        t.note >= 21 &&
        t.note <= 108 &&
        Number.isFinite(t.start) &&
        Number.isFinite(t.end) &&
        t.start >= 0 &&
        t.end > t.start &&
        t.end < 899 &&
        (!i || x.tones[i - 1].start <= t.start),
    )
  )
}
// Store notes, never the source sound or other voices. Rebuild each handout
// from those three numbers per note, even after a full backup was restored.
export function partMusic(
  song: Song,
  r: Segment,
  index: number,
  tempo: number,
  key: number,
  a4: number,
  bpm: number,
) {
  const notes = song.sheet
    ? partNotes(song.sheet, index, tempo, key)
    : passages(song.guide?.frames ?? [], r, true).map((n) => ({
        start: n.start,
        end: n.end,
        note: Math.round(n.pitch + 12 * Math.log2(440 / a4)),
      }))
  const tones = notes.flatMap((n) => {
    const start = Math.max(0, n.start - r[0]),
      end = Math.min(n.end, r[1]) - r[0]
    return end - start >= 0.05 ? [{ note: n.note, start, end }] : []
  })
  const x = { tones, bpm, a4 }
  return validMusic(x) ? x : undefined
}
export function practiceCopy(e: LogItem, clip: PartMusic) {
  if (e.tool !== 'N139' || e.tag !== 'music' || !validMusic(clip)) return
  const song = piano(
    clip.tones.map(({ note, start, end }) => ({ note, start, end })),
    e.text,
    clip.a4,
  )
  const setting: Setting = {
    source: song.uid!,
    title: e.text,
    tempo: 1,
    range: [0, song.duration],
    offset: 0,
    bpm: clip.bpm,
    count: 2,
    key: 0,
    mix: { guide: 0.65, backing: 0, student: 0 },
  }
  return { song, setting }
}
export const materials = (rows: LogItem[], session: string, part: string) =>
  rows.filter(
    (e) =>
      e.tool === 'N139' &&
      e.tag === 'music' &&
      e.link === session &&
      part.trim() &&
      e.author?.trim() === part.trim(),
  )
export function practiceIndex(rows: LogItem[], session: string, part: string) {
  return csv([
    ['Song', 'Part', 'First bar', 'Last bar', 'Direction'],
    ...materials(rows, session, part).map((x) => [x.text, x.author, x.values?.[0], x.values?.[1], x.data]),
  ])
}
export function ownAttendance(day: string, m: LogItem, label: string) {
  if (m.tool !== 'N139' || m.tag !== 'member') return
  return csv([
    ['Date', 'Member', 'Part', 'Attendance'],
    [day, m.text, m.author, label],
  ])
}
