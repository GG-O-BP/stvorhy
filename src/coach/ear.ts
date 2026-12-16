import { term, ui } from '../i18n/index.ts'
import type { Segment } from '../audio/core.ts'

export const modes = ['높낮이', '간격', '화성 간격', '단음 모사', '선율 기억'] as const
export type Mode = (typeof modes)[number]
export type EarTurn = { mode: Mode; notes: number[]; chosen: number }
export type EarLog = { done: number; correct: number; recent?: EarTurn[] }
export const labels = ['낮다', '같다', '높다']
const intervals = [
  '같은 음',
  '단2도',
  '장2도',
  '단3도',
  '장3도',
  '완전4도',
  '트라이톤',
  '완전5도',
  '단6도',
  '장6도',
  '단7도',
  '장7도',
  '옥타브',
]
export function intervalName(answer: number) {
  return term(intervals[answer]) + ' · ' + answer + ui('반음')
}
export function answerFor(mode: Mode, notes: number[]) {
  const distance = notes[1] - notes[0]
  return mode === '높낮이' ? Math.sign(distance) + 1 : Math.abs(distance)
}
export function candidate(turn: EarTurn) {
  const {
    mode,
    notes: [start, end],
    chosen,
  } = turn
  const change =
    mode === '높낮이' ? (chosen - 1) * (Math.abs(end - start) || 1) : chosen * (Math.sign(end - start) || 1)
  return [start, start + change]
}
export const correct = (turn: EarTurn) => answerFor(turn.mode, turn.notes) === turn.chosen
export function recordAnswer(log: EarLog, turn: EarTurn): EarLog {
  return {
    done: log.done + 1,
    correct: log.correct + Number(correct(turn)),
    recent: [turn, ...(log.recent ?? []).slice(0, 63)],
  }
}
export function validEar(log: EarLog) {
  const integer = (v: number) => Number.isSafeInteger(v) && v >= 0
  return (
    log &&
    integer(log.done) &&
    integer(log.correct) &&
    log.correct <= log.done &&
    (log.recent == null ||
      (Array.isArray(log.recent) &&
        log.recent.length <= Math.min(log.done, 64) &&
        log.recent.every(
          (t) =>
            t &&
            modes.slice(0, 3).includes(t.mode) &&
            integer(t.chosen) &&
            t.chosen <= (t.mode === '높낮이' ? 2 : 12) &&
            Array.isArray(t.notes) &&
            t.notes.length === 2 &&
            t.notes.every((n) => Number.isInteger(n) && n >= 21 && n <= 108) &&
            Math.abs(t.notes[0] - t.notes[1]) <= 12,
        )))
  )
}

export function practiceRange(bounds?: Segment): Segment {
  if (!bounds) return [48, 72]
  return [Math.max(21, Math.ceil(bounds[0])), Math.min(108, Math.floor(bounds[1]))]
}

export function question(mode: Mode, log: EarLog, range: Segment, random = Math.random, repeat?: EarTurn) {
  const [low, high] = range
  const pick = <T>(a: T[]) => a[Math.floor(random() * a.length)]
  const roots = Array.from({ length: high - low + 1 }, (_, i) => low + i)
  if (!roots.length) throw Error('시작 음의 범위를 확인하세요.')
  if (mode === '단음 모사') return [pick(roots)]
  if (high === low) throw Error('두 음 이상을 포함하는 음역을 지정하세요.')
  if (mode === '선율 기억') {
    const notes = [pick(roots)]
    while (notes.length < 4) {
      const last = notes.at(-1)!
      const next = roots.filter((n) => n !== last && Math.abs(n - last) <= 5)
      notes.push(pick(next))
    }
    return notes
  }
  // Draw by answer class first. Drawing two independent pitches skews
  // larger intervals and makes unisons especially rare. Alternate neglected
  // answers and recent errors, separately for melodic and harmonic tasks.
  const turns = log.recent?.filter((x) => x.mode === mode) ?? []
  const choices = Array.from({ length: mode === '높낮이' ? 3 : Math.min(12, high - low) + 1 }, (_, i) => i)
  const seen = choices.map((n) => turns.filter((x) => answerFor(mode, x.notes) === n))
  const costs = seen.map((history) => {
    const first = history[0]
    if (!first) return -20
    const recent = turns.indexOf(first)
    return (
      history.length -
      (correct(first) ? 0 : 1.5) +
      (recent === 0 ? 100 : recent === 1 && choices.length > 2 ? 2 : 0)
    )
  })
  const answer = repeat
    ? answerFor(mode, repeat.notes)
    : pick(choices.filter((n) => costs[n] === Math.min(...costs)))
  if (!choices.includes(answer)) throw Error('이 간격은 현재 음역에서 부를 수 없습니다.')
  const step = repeat
    ? repeat.notes[1] - repeat.notes[0]
    : mode === '높낮이'
      ? (answer - 1) * pick(high - low > 1 ? [1, 2] : [1])
      : (random() > 0.5 ? 1 : -1) * answer
  if (Math.abs(step) > high - low) throw Error('다른 시작음으로 부르려면 음역을 넓히세요.')
  const possible = roots.filter((a) => a + step >= low && a + step <= high)
  const alternatives = possible.filter((a) => a !== repeat?.notes[0])
  if (!alternatives.length) throw Error('다른 시작음으로 부르려면 음역을 넓히세요.')
  const first = pick(alternatives)
  return [first, first + step]
}
