import type { Cue, Segment } from '../../audio/core.ts'
import { parseKana } from '../../audio/kana.ts'
import type { Summary } from '../../history.ts'
import { piano, type Tone } from '../piano.ts'
import { title } from '../tools/catalog.ts'
import type { LogItem } from '../tools/log.ts'
import { lessons, type CharacterLesson } from './characterLessons.ts'
import { phraseSlots } from './mora.ts'

// Original dialogue and piano lines. Durations are in quarter-note beats.
// A closure takes time on the same clock, without a pitched piano attack.
type Word = [text: string, kana: string, meaning: string, steps: number[], beats: number[]]
const wait: Word[] = [
  ['ここで', 'ここで', '여기서', [0, 2, 4], [0.5, 0.5, 1]],
  ['待ってる', 'まってる', '기다릴게', [4, 0, 2, 2], [0.5, 0.5, 0.5, 0.5]],
  ['よ', 'よ', '', [0], [1.5]],
]
const go: Word[] = [
  ['先に', 'さきに', '먼저', [0, 2, 4], [0.5, 0.5, 1]],
  ['行ってて', 'いってて', '가 있어', [2, 0, 2, 4], [0.5, 0.5, 0.5, 1]],
]
const tomorrow: Word[] = [
  ['また', 'また', '또', [0, 2], [0.5, 0.5]],
  ['明日、', 'あした', '내일', [4, 2, 0], [0.5, 0.5, 1]],
  ['ここで', 'ここで', '여기서', [0, 2, 4], [0.5, 0.5, 1]],
  ['ね', 'ね', '보자', [2], [1.5]],
]
const vowel: Word[] = [['あ', 'あ', '아', [0], [3]]]
const scripts = {
  line: [wait],
  pulse: [wait],
  vowel: [vowel],
  dialogue: [go, wait],
  transfer: [tomorrow],
}

export function characterScore(lesson: CharacterLesson, root: number, bpm: number, a4: number) {
  const tones: Tone[] = [],
    cues: Cue[] = []
  const beat = 60 / bpm
  let time = 0.48
  const lines = scripts[lesson.score].map((line, lineIndex) => {
    if (lineIndex) time += beat
    return line.map(([original, kana, meaning, steps, beats]) => {
      const units = parseKana(kana)
      const t = time
      const marks = units.map((m, i) => {
        const start = time
        time += beats[i] * beat
        if (m.kind !== 'stop')
          tones.push({
            note: root + (lesson.score === 'pulse' ? 0 : steps[i]),
            text: m.kana,
            start,
            end: time,
            accent: i === 0,
          })
        return start
      })
      const cue: Cue = {
        original,
        text: kana,
        kana,
        meaning,
        t,
        marks,
        planned: true,
        plannedEnd: time,
        lang: 'ja',
      }
      cues.push(cue)
      return cue
    })
  })
  const uid = ['cv1', lesson.id, root, bpm, a4].join('-')
  const name =
    title('CV') +
    ' ' +
    (lessons.indexOf(lesson) + 1) +
    ' · ' +
    lines.map((line) => line.map((x) => x.original).join('')).join(' / ')
  const song = piano(tones, name, a4, uid)
  song.lyrics = { language: 'ja', cues }
  const range: Segment = [0, song.duration]
  return { song, lines, root, bpm, range, uid, slots: phraseSlots(song, range), tones }
}

export function attemptOptions(mode: CharacterLesson['attempts'][number]['mode']) {
  const spoken = mode === 'speak' || mode === 'rhythm'
  return {
    role: spoken ? '낭독' : '수강생',
    intent: spoken ? '낭독 재현' : '가창 표현',
    silentGuide: mode === 'speak' || mode === 'solo',
  } as const
}

// The lesson id, register, tuning and tempo must all match. A preview or a
// general studio recording on the same exercise never fills an A/B slot.
export function characterTakes(
  entries: LogItem[],
  records: Summary[],
  uid: string,
  side: 'A' | 'B',
  settings: { tempo: number; key: number; a4?: number } = { tempo: 1, key: 0 },
) {
  const ids = new Set(
    entries.filter((e) => e.tool === 'CV' && e.source === uid && e.tag === side).map((e) => e.take),
  )
  return records
    .filter(
      (t) =>
        ids.has(t.id) &&
        t.source === uid &&
        t.conditions?.tempo === settings.tempo &&
        t.conditions.key === settings.key &&
        (settings.a4 == null || settings.a4 === t.conditions.a4),
    )
    .sort((a, b) => b.created - a.created)
}

export function resumeLesson(entries: LogItem[]) {
  const saved = entries.filter((e) => e.tool === 'CV' && !e.link && e.tag !== 'target')
  const latest = saved[0]
  const current = lessons.find((l) => l.id === latest?.data)
  const reviews = lessons.map((l) => saved.find((e) => e.data === l.id && e.tag === 'review'))
  const pending = lessons.find((_, i) => !reviews[i]?.done)
  const index =
    current && !latest.done ? lessons.indexOf(current) : lessons.indexOf(pending ?? current ?? lessons[0])
  const [root, bpm] = latest?.values ?? []
  return {
    index,
    reviews,
    root: Number.isInteger(root) && root >= 36 && root <= 80 ? root : 60,
    bpm: Number.isInteger(bpm) && bpm >= 48 && bpm <= 144 ? bpm : 84,
  }
}
