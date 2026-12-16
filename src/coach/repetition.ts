import { format } from '../i18n/index.ts'
import type { RunOptions } from './session.ts'

type Controls = Pick<
  RunOptions,
  'rounds' | 'increase' | 'moveKey' | 'targetTempo' | 'stepRepeats' | 'echo' | 'stage' | 'fade'
>
export type Round = { number: number; step: number; tempo: number; key: number; guide: number }
export function stepCount(rounds: number, repeat = 1) {
  return Math.ceil(rounds / Math.max(1, repeat))
}
export function rehearsal(opts: Controls, tempo: number, key: number, guide: number) {
  const { rounds, targetTempo, increase, moveKey = 0, stepRepeats = 1 } = opts
  const changes = stepCount(rounds, stepRepeats) - 1
  const rows: Round[] = []
  if (
    !Number.isInteger(rounds) ||
    rounds < 1 ||
    rounds > 12 ||
    !Number.isInteger(stepRepeats) ||
    stepRepeats < 1 ||
    stepRepeats > rounds
  )
    return { rows, issue: '녹음 횟수와 단계별 반복 횟수를 확인하세요.' }
  for (let i = 0; i < rounds; i++) {
    const index = Math.floor(i / stepRepeats)
    // Interpolate from the initial value. Rounding one change and adding
    // it repeatedly otherwise accumulates errors on long progressions.
    const rate =
      targetTempo == null || changes === 0
        ? tempo + increase * index
        : tempo + ((targetTempo - tempo) * index) / changes
    const next = index === 0 || (!increase && targetTempo == null) ? tempo : Math.round(rate * 100) / 100
    const transposed = key + index * moveKey
    const level = opts.echo || opts.stage ? 0 : guide * (opts.fade && rounds > 1 ? 1 - i / (rounds - 1) : 1)
    if (!Number.isFinite(next) || next < 0.5 || next > 1.5)
      return { rows, issue: format('{}회차가 속도 범위(50~150%)를 벗어납니다.', i + 1) }
    if (!Number.isInteger(transposed) || Math.abs(transposed) > 12)
      return { rows, issue: format('{}회차가 키 범위(−12~+12)를 벗어납니다.', i + 1) }
    rows.push({ number: i + 1, step: index + 1, tempo: next, key: transposed, guide: level })
  }
  return { rows, issue: '' }
}
export function sessionLength(
  rows: Round[],
  start: number,
  length: number,
  tempo: number,
  rest: number,
  preRoll: number,
  count: number,
  bpm: number,
  replay: boolean,
) {
  let singing = 0,
    preparation = 0
  for (const r of rows) {
    const ratio = tempo / r.tempo
    singing += length * ratio
    preparation += Math.max((count * 60) / bpm, Math.min(start * ratio, (preRoll * 60) / bpm))
  }
  return { singing, total: singing * (replay ? 2 : 1) + preparation + Math.max(0, rows.length - 1) * rest }
}
