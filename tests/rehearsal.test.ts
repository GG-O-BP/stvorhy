import test from 'node:test'
import assert from 'node:assert/strict'
import { rehearsal, sessionLength } from '../src/coach/repetition.ts'
import { chooseSong } from '../src/coach/repertoire.ts'
import { patternDefault } from '../src/coach/piano.ts'
import { freq, step, type Frame } from '../src/audio/core.ts'
import { auditionCut } from '../src/coach/groove.ts'
const options = {
  rounds: 7,
  rest: 0,
  echo: false,
  fade: true,
  targetTempo: 1.07,
  increase: 0,
  moveKey: 2,
  stepRepeats: 2,
}
test('audible steps are fixed from the first tempo, with no cumulative rounding or overshoot', () => {
  const plan = rehearsal(options, 1, -2, 0.6)
  assert.equal(plan.issue, '')
  assert.deepEqual(
    plan.rows.map((x) => x.key),
    [-2, -2, 0, 0, 2, 2, 4],
  )
  assert.deepEqual(
    plan.rows.map((x) => x.tempo),
    [1, 1, 1.02, 1.02, 1.05, 1.05, 1.07],
  )
  assert.equal(plan.rows.at(-1)?.guide, 0)
  for (const rounds of [2, 3, 7, 12])
    for (let percent = 50; percent <= 150; percent++) {
      const { rows, issue } = rehearsal(
        { ...options, rounds, moveKey: 0, stepRepeats: 1, targetTempo: percent / 100 },
        1,
        0,
        0.5,
      )
      assert.equal(issue, '')
      assert.equal(rows.at(-1)?.tempo, percent / 100)
      assert.equal(rows[0].tempo, 1)
      assert.ok(
        rows.every(
          (x, i) => Math.abs(100 * x.tempo - (100 + ((percent - 100) * i) / (rounds - 1))) <= 0.5001,
        ),
      )
    }
})
test('preflight guards the first invalid round and counts simultaneous intro and preparation once', () => {
  const opts = { ...options, moveKey: 4, stepRepeats: 1 }
  assert.match(rehearsal(opts, 1, 0, 1).issue, /5회차/)
  assert.match(
    rehearsal({ ...opts, increase: 0.2, moveKey: 0, targetTempo: undefined }, 1, 0, 1).issue,
    /4회차/,
  )
  const { rows } = rehearsal({ ...opts, rounds: 2, echo: true, targetTempo: 1 }, 1, 0, 1)
  assert.ok(rows.every((x) => x.guide === 0))
  assert.deepEqual(sessionLength(rows, 1.2, 2, 1, 3, 8, 2, 120, true), { singing: 4, total: 13.4 })
})
function melody(pitches: number[], hold = 0.3, extra = 0) {
  return pitches.flatMap((n, i) =>
    Array.from(
      { length: Math.round((i === pitches.length - 1 ? hold : 0.3) / step) },
      (_, j) => ({ t: i * 0.4 + j * step + (i > 1 ? extra : 0), hz: freq(n), level: -18, peak: -9 }) as Frame,
    ),
  )
}
test('recommendations retain both leaps and match transposition despite a held ending and uneven entry', () => {
  const plain = chooseSong(melody([57, 64, 57]), 2, 0, [48, 72], 440, 2)!
  assert.deepEqual(
    plain.options.map((x) => x.why),
    ['7반음 상행', '7반음 하행'],
  )
  const find = (frames: Frame[]) =>
    chooseSong(frames, 12, 0, [47, 73], 440, 4, { ...patternDefault, score: '0 2 4 2', bpm: 100 })?.snippet
  assert.ok(find(melody([62.5, 64, 66, 64], 1.8)))
  assert.equal(find(melody([62, 64, 66, 64], 0.3, 4)), undefined)
  assert.equal(find(melody([62, 64, 69, 64])), undefined)
})
test('a custom cut from the middle of a measure tracks tempo changes and stops at song end', () => {
  const sheet = {
    title: 's',
    meter: [4, 4] as [number, number],
    parts: [],
    selected: 0,
    tempo: [
      { at: 0, bpm: 120 },
      { at: 4, bpm: 60 },
    ],
  }
  const cut = auditionCut(0.5, 2, 4, 4, 110, 1, Infinity, sheet)
  assert.ok(Math.abs(cut[1] - 7) < 1e-7)
  assert.deepEqual(auditionCut(1, 32, 6, 8, 90, 1, 9), [1, 9])
})
