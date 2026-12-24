import { type Segment } from '../../audio/core.ts'
import { sequence, piano } from '../piano.ts'
import { makePhrase, phraseNotes } from './mora.ts'
import { examples } from './stpr.ts'
import { originals } from './originals.ts'

// This is deliberately a self-contained instructor format. It has no fields
// for a classroom ID, student take, answer, account, URL or device path.
export type LessonSpec = {
  title: string
  question: string
  instruction: string
  song: number
  score: string
  root: number
  bpm: number
  simpleRoot: number
  simpleScore: string
  simpleBpm: number
}
export const sampleLesson = (): LessonSpec => ({
  title: '',
  instruction: '',
  question: '',
  song: originals[0][2],
  root: 60,
  bpm: 96,
  score: '0 2 4 5 4 2 0',
  simpleRoot: 55,
  simpleScore: '0 2 0',
  simpleBpm: 76,
})
export function lessonGoal(x: LessonSpec, simple: boolean) {
  const original = examples[originals.findIndex((row) => row[2] === x.song)]
  if (!original) throw RangeError('Song')
  const bpm = simple ? x.simpleBpm : x.bpm,
    root = simple ? x.simpleRoot : x.root
  const melody = simple ? original.melody.map((v) => Math.round(v * 0.5)) : original.melody
  const notes = sequence({
    name: '♪',
    root,
    bpm,
    score: simple ? x.simpleScore : x.score,
    rounds: 1,
    shift: 0,
    vowel: 'あ',
  })
  if (notes.length > 48 || notes.at(-1)!.end > 60) throw RangeError()
  // The contour can be longer than the quoted text. A closure has no note.
  const example = { ...original, melody }
  const pitches = [...phraseNotes(example, root, bpm).tones, ...notes].map((n) => n.note)
  const range: Segment = [Math.min(...pitches), Math.max(...pitches)]
  return { bpm, root, example, notes, range }
}
const writable = (v: unknown) => typeof v === 'string' && v.length <= 300 && !!v.trim()
const bounded = (x: number, lo: number, hi: number) => Number.isInteger(x) && x >= lo && x <= hi
export function validLesson(x: LessonSpec) {
  try {
    if (
      !x ||
      typeof x !== 'object' ||
      Object.keys(x).sort().join('/') !== Object.keys(sampleLesson()).sort().join('/') ||
      ![x.title, x.question, x.instruction, x.score, x.simpleScore].every(writable) ||
      ![x.root, x.simpleRoot].every((n) => bounded(n, 28, 84)) ||
      ![x.bpm, x.simpleBpm].every((n) => bounded(n, 40, 220)) ||
      x.simpleBpm > x.bpm
    )
      return false
    const original = lessonGoal(x, false),
      simple = lessonGoal(x, true)
    return (
      simple.range[1] - simple.range[0] <= original.range[1] - original.range[0] &&
      simple.notes.length <= original.notes.length
    )
  } catch {
    return false
  }
}
export const fitsLesson = (range: Segment, comfort?: Segment) =>
  !comfort || (range[0] >= comfort[0] && range[1] <= comfort[1])
export function recommended(x: LessonSpec, comfort?: Segment) {
  return fitsLesson(lessonGoal(x, false).range, comfort)
    ? 'full'
    : fitsLesson(lessonGoal(x, true).range, comfort)
      ? 'simple'
      : 'listen'
}
export function renderStep(x: LessonSpec, simple: boolean, phrase: boolean, a4: number, id: string) {
  const g = lessonGoal(x, simple)
  const song = phrase ? makePhrase(g.example, g.root, a4, g.bpm) : piano(g.notes, '♪ ' + x.title, a4)
  song.uid = ['class', id, simple ? 'easy' : 'main', phrase ? 'apply' : 'pattern', a4].join('-')
  if (!phrase) song.lyrics = undefined
  return song
}
export const maxClip = 100 * 1024 * 1024
export const clipOK = (v: unknown): v is Blob =>
  v instanceof Blob && v.type === 'video/webm' && v.size >= 4 && v.size <= maxClip
export function readSpec(value?: string) {
  if (!value || value.length > 8192) return
  try {
    const parsed = JSON.parse(value)
    if (validLesson(parsed)) return parsed as LessonSpec
  } catch {
    /* damaged */
  }
}
const magic = 'STVL001\n'
const frame = 16
export function packageLesson(spec: LessonSpec, clip: Blob) {
  if (!validLesson(spec) || !clipOK(clip)) throw RangeError()
  const header = new TextEncoder().encode(JSON.stringify(spec))
  if (header.length > 8192) throw RangeError()
  const prefix = new Uint8Array(frame)
  prefix.set(new TextEncoder().encode(magic))
  const view = new DataView(prefix.buffer)
  view.setUint32(8, header.length)
  view.setUint32(12, clip.size)
  return new Blob([prefix, header, clip], { type: 'application/octet-stream' })
}
export async function openLesson(file: Blob) {
  if (file.size < frame + 6 || file.size > frame + 8192 + maxClip) throw RangeError()
  const prefix = await file.slice(0, frame).arrayBuffer()
  const view = new DataView(prefix)
  const n = view.getUint32(8),
    k = view.getUint32(12)
  if (
    new TextDecoder().decode(prefix.slice(0, 8)) !== magic ||
    n > 8192 ||
    k > maxClip ||
    frame + n + k !== file.size
  )
    throw RangeError()
  const spec = readSpec(await file.slice(frame, frame + n).text()),
    clip = file.slice(frame + n, file.size, 'video/webm')
  if (
    !spec ||
    !clipOK(clip) ||
    new DataView(await clip.slice(0, 4).arrayBuffer()).getUint32(0) !== 0x1a45dfa3
  )
    throw RangeError()
  return { spec, clip }
}
