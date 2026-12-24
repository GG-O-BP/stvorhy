import { SR, at, midi, clamp, step, noteName, type Track, type Segment, type Song } from '../../audio/core.ts'
import { leakage } from '../acoustics.ts'
import { voiced, selectedFrames } from '../analysis.ts'
import { barPositions, audioClock, checkScore, type Sheet } from '../score.ts'
import { piano } from '../piano.ts'
import { partDrift } from '../tools/duet.ts'
import { layout, stageScore } from './versions.ts'
import { shiftedExcerpt } from './alignment.ts'
export const levels = [1, 0.6, 0.3, 0]
export const duetDemo = (): Sheet =>
  checkScore({
    title: 'A + B · 4/4',
    selected: 0,
    meter: [4, 4],
    tempo: [{ at: 0, bpm: 120 }],
    parts: [
      {
        name: 'A',
        gain: 0.65,
        notes: [
          { note: 57, start: 2, end: 4 },
          { note: 59, start: 4, end: 5 },
          { note: 60, start: 5, end: 7 },
          { note: 57, start: 7, end: 8 },
        ],
      },
      {
        name: 'B',
        gain: 0.65,
        notes: [
          { note: 55, start: 0, end: 1 },
          { note: 57, start: 1, end: 2 },
          { note: 53, start: 2, end: 4 },
          { note: 55, start: 4, end: 5 },
          { note: 57, start: 5, end: 7 },
          { note: 57, start: 7, end: 8 },
        ],
      },
    ],
  })
export function partNotes(s: Sheet, part: number, rate: number, key: number) {
  const sec = audioClock(s)
  return (
    s.parts[part]?.notes.flatMap((n, i) => {
      const start = sec(n.start) / rate,
        end = sec(n.end) / rate
      if (!(end > start)) return []
      return [{ ...n, note: n.note + key, start, end, i, label: n.text || noteName(n.note + key) }]
    }) ?? []
  )
}

// Only the other score parts belong in the backing. A reference track might
// already contain the singer, a prior part, or an unrelated accompaniment.
const bedParts = (sheet: Sheet) => sheet.parts.filter((p, i) => i !== sheet.selected && !p.mute && p.gain > 0)
const bedName = (sheet: Sheet) =>
  bedParts(sheet)
    .map((p) => p.name)
    .join(' · ')
export function isChoirScore(song: Song) {
  const sheet = song.sheet
  if (!sheet || !song.guide || song.kind !== '건반 음형') return false
  const name = bedName(sheet)
  return (
    song.bedName === '♬ ' + name || (!sheet.sync?.length && !sheet.omitted?.length && song.bedName === name)
  )
}

export function choralPractice(sheet: Sheet, rate: number, key: number, a4: number) {
  checkScore(sheet)
  const end = Math.max(...sheet.parts.map((p) => p.notes.at(-1)!.end))
  const duration = audioClock(sheet)(end) / rate + 0.32
  if (!(duration > 0.32 && duration < 900)) throw Error('15분 미만의 악보를 선택하세요.')
  const name = sheet.title + ' · ' + sheet.parts[sheet.selected].name
  const guide = partNotes(sheet, sheet.selected, rate, key)
  const lyrics = { language: 'ja' as const, cues: guide.map((n) => ({ t: n.start, text: n.label })) }
  const song = { sheet, name, duration, kind: '건반 음형', lyrics }
  const order = layout([{ label: name, range: [0, duration] }], duration)
  const rendered = stageScore(song, order, 0, sheet.selected, rate, key, a4)
  return { ...rendered, sheet, kind: song.kind, name, bedName: '♬ ' + bedName(sheet) }
}
export function choralDrift(
  s: Sheet,
  other: Track,
  voice: Track,
  guide: Track,
  r: Segment,
  rate: number,
  level: number,
  clean: boolean,
  bed?: Float32Array,
  offset = 0,
) {
  const sec = audioClock(s)
  const rows = partDrift(other, voice, r, guide, 0, [])
  const lost = rows.filter((x) => x.kind === 'away')
  const edges = barPositions(s).map((x) => sec(x) / rate)
  const bars = edges.slice(0, -1).flatMap((a, i) => {
    const b = edges[i + 1]
    if (b - a < 0.025 || !lost.some((x) => x.range[0] < b && x.range[1] > a)) return []
    return [{ bar: i + 1, range: [a, b] as Segment }]
  })
  const frames = selectedFrames(voice.frames, r)
  const leak =
    frames.some((f) => f.leak) ||
    !!(bed && leakage(voice, bed, offset)) ||
    !!(level < levels.length - 1 && leakage(voice, guide.samples, guide.start))
  const goal = selectedFrames(guide.frames, r).filter(voiced)
  const measured = goal.filter((g) => {
    const f = at(voice.frames, g.t)
    return voiced(f) && Math.abs(g.t - f.t) < step * 1.1
  })
  const enough =
    clean &&
    !leak &&
    measured.length >= 10 &&
    measured.length >= goal.length * 0.6 &&
    frames.filter((f) => f.peak >= -0.2).length < 2
  const correct = measured.filter(
    (g) => Math.abs(midi(g.hz) - midi(at(voice.frames, g.t)!.hz)) <= 0.55,
  ).length
  const ready = enough && bars.length === 0 && correct >= 0.8 * measured.length
  return {
    rows,
    bars,
    leak,
    enough,
    ready,
    next: ready ? clamp(level + 1, 0, levels.length - 1) : level,
    correct,
    measured: measured.length,
  }
}
export function cuePair(
  s: Sheet,
  mine: number,
  theirs: number,
  word: number,
  entrance: number,
  rate: number,
  key: number,
) {
  if (mine === theirs) return
  const prompts = partNotes(s, theirs, rate, key),
    targets = partNotes(s, mine, rate, key)
  const prompt = prompts.find((n) => n.i === word),
    target = targets.find((n) => n.i === entrance)
  if (!prompt || !target || prompt.start >= target.start) return
  const range: Segment = [
    target.start,
    Math.max(target.start + 0.25, target.end, Math.min(target.start + 6, targets.at(-1)!.end)),
  ]
  return {
    prompt,
    target,
    range,
    delay: target.start - prompt.start,
    rest: target.start - Math.min(target.start, prompt.end),
  }
}
export function entranceCue(
  pair: NonNullable<ReturnType<typeof cuePair>>,
  a4: number,
  muted: boolean,
  take?: Track,
) {
  const { prompt, target, delay } = pair
  if (delay > 15 && !muted) return
  if (muted) {
    const dur = Math.min(0.3, delay * 0.7)
    return {
      samples: piano([{ note: target.note, start: 0, end: dur }], '♪', a4).guide!.samples,
      before: Math.min(0.6, delay),
    }
  }
  const end = Math.min(target.start, prompt.end)
  if (take) {
    if (take.start > prompt.start + 1 / SR || take.start + take.samples.length / SR < end - 1 / SR) return
    return { samples: shiftedExcerpt(take.samples, take.start, [prompt.start, end]), before: delay }
  }
  const samples = piano([{ note: prompt.note, start: 0, end: end - prompt.start }], '♪', a4).guide!.samples
  return { samples, before: delay }
}
