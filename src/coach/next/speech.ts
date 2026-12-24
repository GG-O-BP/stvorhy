import { SR, type Cue, type Song, type Segment } from '../../audio/core.ts'
import { day, type LogItem } from '../tools/log.ts'
import { parseKana, reading, hiragana } from '../../audio/kana.ts'
import { piano } from '../piano.ts'
import { passages } from '../notes.ts'
import { regionCues } from '../tools/words.ts'

export function oneTone(song: Song, r: Segment, root: number, a4: number, cues: Cue[]) {
  const notes = passages(song.guide?.frames ?? [], r)
  let tones = notes.map((x) => ({ note: root, start: x.start - r[0], end: x.end - r[0] }))
  if (!tones.length)
    tones = regionCues(cues, r, song.duration).map((q) => ({
      note: root,
      start: Math.max(0, q.cue.t - r[0]),
      end: Math.min(q.end, r[1]) - r[0],
    }))
  if (!tones.length) return
  const example = piano(tones, '♪ · ' + song.name, a4)
  if (example.guide && example.duration < r[1] - r[0]) {
    example.duration = r[1] - r[0]
    const padded = new Float32Array(Math.ceil(example.duration * SR))
    padded.set(example.guide.samples)
    example.guide.samples = padded
  }
  example.lyrics = {
    language: 'ja',
    cues: regionCues(cues, r, song.duration).map(({ cue: x }) => ({
      text: x.text,
      lang: x.lang,
      readingKo: x.readingKo,
      locked: x.locked,
      original: x.original,
      kana: x.kana,
      spoken: x.spoken,
      allowed: x.allowed,
      meaning: x.meaning,
      t: Math.max(0, x.t - r[0]),
      marks: x.marks?.filter((t) => t >= r[0] && t < r[1]).map((t) => t - r[0]),
      planned: x.planned,
      plannedEnd:
        x.plannedEnd != null && x.plannedEnd > r[0] ? Math.min(r[1], x.plannedEnd) - r[0] : undefined,
    })),
  }
  return example
}
export function replaceMora(cue: Cue, part: number, kana: string) {
  const original = reading(cue)
  if (!kana.trim()) return original.kana
  if (part < 0) return kana.trim()
  const changed = original.m.map((m, i) => (i === part ? kana.trim() : m.kana))
  return changed.join('')
}
export function substitution(cue: Cue, spoken: string) {
  const m = parseKana(spoken)
  if (!m.length || m.some((x) => x.kind === 'unknown')) return
  const keep = cue.marks?.length === m.length
  return {
    ...cue,
    spoken,
    text: spoken,
    readingKo: undefined,
    planned: keep ? cue.planned : undefined,
    plannedEnd: keep ? cue.plannedEnd : undefined,
    alignment: undefined,
    mora: undefined,
    marks: keep ? cue.marks : undefined,
  }
}
export function clipLevel(clip: Float32Array) {
  const center = Math.min(1, Math.sqrt(clip.reduce((s, x) => s + x * x, 0) / Math.max(1, clip.length)))
  if (center < 0.0001) return
  const peak = clip.reduce((s, x) => Math.max(Math.abs(x), s), 0)
  const gain = Math.min(0.085 / center, 0.9 / peak)
  return clip.map((x) => x * gain)
}
export function balancedPitch(n: number, streak: number) {
  return [-2, 0, 2][(Math.floor(n * 3) + streak) % 3]
}
export const clipSeconds = (a: Float32Array) => a.length / SR
export const heardWord = (s: string) =>
  hiragana(s.normalize('NFKC'))
    .toLowerCase()
    .replace(/[\s、。！？!?]+/g, '')
export function contrastPool(models: LogItem[], tests: LogItem[], review: boolean, now = Date.now()) {
  const byId = new Map(models.map((x) => [x.id, x]))
  const attempts = tests.filter((x) => x.link && byId.has(x.link))
  const missed = new Map<string, Set<string>>()
  for (const x of attempts) {
    if (x.done || !x.due || x.due > day(now)) continue
    const m = byId.get(x.link!)!
    if (
      attempts.some((y) => {
        const n = byId.get(y.link!)!
        return y.done && y.at >= x.due! && m.tag === n.tag && heardWord(m.text) !== heardWord(n.text)
      })
    )
      continue
    const words = missed.get(m.tag) ?? new Set<string>()
    words.add(heardWord(m.text))
    missed.set(m.tag, words)
  }
  const pool = review
    ? missed.size
      ? models.filter((x) => !missed.get(x.tag)?.has(heardWord(x.text)))
      : []
    : models
  const both = ['A', 'B'].every((tag) => pool.some((x) => x.tag === tag))
  return { pool: both ? pool : [], attempts }
}
export function randomContrast(models: LogItem[], last?: LogItem, random = Math.random) {
  const tag = random() < 0.5 ? 'A' : 'B'
  const options = models.filter((x) => x.tag === tag)
  if (!options.length) return
  const recent = models.find((x) => x.id === last?.link)
  const group = options.filter((x) => x.id !== recent?.id && x.author !== recent?.author)
  const next = group.length
    ? group
    : options.length > 1
      ? options.filter((x) => x.id !== recent?.id)
      : options
  return next[Math.floor(random() * next.length)]
}
