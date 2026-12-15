import type { Segment } from '../audio/core.ts'
import { signatures, minors, checkScore, type Sheet, type Mark } from './score.ts'

export const voices: Record<string, Segment> = {
  소프라노: [60, 81],
  메조소프라노: [57, 77],
  알토: [53, 74],
  테너: [48, 69],
  바리톤: [45, 65],
  베이스: [40, 62],
}
export const levels = ['순차 진행', '3도와 쉼표', '5도와 엇박', '옥타브와 붙임줄']
export { signatures, minors }
export const meters = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8']
export type Prompt = {
  voice: string
  bounds: Segment
  meter: string
  tonality: string
  level: number
  bars: number
  bpm: number
  seed: number
}
export const starter: Prompt = {
  voice: '알토',
  bounds: [53, 74],
  meter: '4/4',
  tonality: 'C',
  level: 0,
  bars: 4,
  bpm: 80,
  seed: 1,
}
export function buildSight(p: Prompt) {
  let state = p.seed | 0
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const minor = minors.includes(p.tonality)
  const fifths = (minor ? minors : signatures).indexOf(p.tonality) - 6
  const tonic = (7 * fifths + 120 + (minor ? 9 : 0)) % 12
  const [lo, hi] = p.bounds,
    level = p.level
  const err = () => Error('조표와 으뜸음이 맞는 음역을 넓게 지정하세요.')
  if (
    !meters.includes(p.meter) ||
    Math.abs(fifths) > 6 ||
    !levels[level] ||
    !Number.isInteger(p.bars) ||
    p.bars < 1 ||
    p.bars > 32 ||
    p.bpm < 40 ||
    p.bpm > 220 ||
    lo < 21 ||
    hi > 108 ||
    !Number.isInteger(lo) ||
    !Number.isInteger(hi) ||
    lo >= hi
  )
    throw err()
  const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
  const choices: number[] = []
  for (let n = lo; n <= hi; n++) if (scale.includes((n + 12 - tonic) % 12)) choices.push(n)
  const roots = choices.map((n, i) => ({ n, i })).filter((x) => x.n % 12 === tonic)
  if (choices.length < 4 || !roots.length) throw err()
  const center = lo + (hi - lo) * 0.42
  const root = roots.sort((a, b) => Math.abs(a.n - center) - Math.abs(b.n - center))[0].i
  const meter = p.meter.split('/').map(Number) as Segment
  const pulses = meter[0] * (8 / meter[1]),
    total = p.bars * pulses
  const lengths = [2, 1, 1, 1],
    steps = [1, 2, 4, 7],
    spans = [3, 4, 6, 9]
  const spansByBar: { a: number; b: number }[] = []
  for (let a = 0; a < total;) {
    const left = pulses - (a % pulses)
    let units =
      level === 0
        ? meter[1] === 8 && left % 3 === 0
          ? 3
          : 2
        : lengths[level] + Math.floor(random() * (level < 2 ? 2 : 4))
    if (level >= 2 && a % pulses === 0 && random() < 0.45) units = 3
    units = Math.min(units, left)
    if (total - a <= Math.min(3, pulses)) units = total - a
    if (!level || !a || a + units === total || a % pulses === 0 || random() > 0.13)
      spansByBar.push({ a, b: a + units })
    a += units
  }
  const notes: Mark[] = []
  let last = root,
    previous = root
  for (let i = 0; i < spansByBar.length; i++) {
    const { a, b } = spansByBar[i]
    const remaining = spansByBar.length - 1 - i
    const options = choices
      .map((_, j) => j)
      .filter(
        (j) =>
          Math.abs(j - last) <= steps[level] &&
          Math.abs(j - root) <= Math.min(remaining * steps[level], spans[level]),
      )
    const weight = (j: number) => {
      const turn = (last - previous) * (j - last) < 0
      if (last === j) return 0.06
      return (
        (Math.abs(last - previous) >= 3 && turn ? 3 : 1) *
        (Math.abs(last - j) === 1 ? 2 : 1) *
        (a % pulses === 0 && ((j - root + 14) % 7) % 2 === 0 ? 1.8 : 1)
      )
    }
    let win = random() * options.reduce((sum, j) => sum + weight(j), 0)
    const index = i === 0 ? root : (options.find((j) => (win -= weight(j)) <= 0) ?? root)
    previous = last
    last = index
    const prev = notes.at(-1)
    if (prev && level === 3 && a % pulses === 0 && prev.end === a / 2 && remaining > 1 && random() < 0.4) {
      prev.end = b / 2
      last = previous
    } else notes.push({ note: choices[last], start: a / 2, end: b / 2, accent: a % pulses === 0 })
  }
  return checkScore({
    title: '시창 ' + p.seed + ' · ' + p.tonality + ' ' + p.meter,
    meter,
    fifths,
    minor,
    clef: lo + hi < 115 ? 'bass' : 'treble',
    tempo: [{ at: 0, bpm: p.bpm }],
    parts: [{ name: p.voice, notes, gain: 1 }],
    selected: 0,
  } satisfies Sheet)
}

export const sightId = (p: Prompt) => 'sight-' + JSON.stringify(p)

// The same seed always recreates the same page. New test material must
// differ in musical content, even when only a few notes fit the range.
export function unseenPrompt(p: Prompt, used: Set<string>) {
  const shape = (sheet: Sheet) => JSON.stringify(sheet.parts[sheet.selected].notes)
  const current = shape(buildSight(p))
  for (let i = 1; i <= 32; i++) {
    const next = { ...p, seed: ((p.seed + i - 1) % 999999) + 1 }
    if (used.has(sightId(next))) continue
    const sheet = buildSight(next)
    if (shape(sheet) !== current) return { prompt: next, sheet }
  }
  throw Error('같은 조건에서 다른 악보를 찾지 못했습니다. 마디 수나 음역을 늘리세요.')
}

export function readingIndex(notes: { from: number; to: number }[], at: number, counting = false) {
  let left = 0,
    right = notes.length
  while (left < right) {
    const mid = (left + right) >> 1
    if (notes[mid].from <= at) left = mid + 1
    else right = mid
  }
  const i = left - 1
  const active = !counting && i >= 0 && at < notes[i].to
  const next = counting && i >= 0 && at < notes[i].to ? i : left
  return { cursor: active ? i : Math.max(0, Math.min(notes.length - 1, next)), active, next }
}
