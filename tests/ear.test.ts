import test from 'node:test'
import assert from 'node:assert/strict'
import {
  question,
  answerFor,
  recordAnswer,
  candidate,
  validEar,
  type EarLog,
  type EarTurn,
} from '../src/coach/ear.ts'
import { readingIndex, unseenPrompt, starter, sightId, buildSight } from '../src/coach/sight.ts'
const empty: EarLog = { done: 0, correct: 0 }
test('melodic and harmonic training cover every reachable answer before recycling and stay within range', () => {
  for (const mode of ['간격', '화성 간격', '높낮이'] as const) {
    let log = empty
    const answers = new Set<number>()
    for (let i = 0; i < 80; i++) {
      const notes = question(mode, log, [54, 66], () => 0.42)
      assert.ok(notes.every((n) => n >= 54 && n <= 66))
      const chosen = answerFor(mode, notes)
      const turn = { mode, notes, chosen }
      assert.deepEqual(candidate(turn), notes)
      answers.add(chosen)
      log = recordAnswer(log, turn)
      if (i === (mode === '높낮이' ? 2 : 12)) assert.equal(answers.size, i + 1)
    }
    assert.equal(log.recent?.length, 64)
    assert.equal(log.correct, 80)
    assert.ok(validEar(log))
  }
  assert.equal(validEar({ done: 1, correct: 2 }), false)
})
test('an incorrect answer is audible from the same root, then the signed interval moves to a new root', () => {
  const turn: EarTurn = { mode: '간격', notes: [65, 60], chosen: 7 }
  assert.deepEqual(candidate(turn), [65, 58])
  const log = recordAnswer(empty, turn)
  const notes = question('간격', log, [53, 68], () => 0.78, turn)
  assert.notEqual(notes[0], 65)
  assert.equal(notes[1] - notes[0], -5)
  assert.equal(log.correct, 0)
  assert.throws(() => question('간격', log, [60, 65], () => 0.8, turn))
  assert.ok(!validEar({ ...log, recent: [{ ...turn, chosen: 13 }] }))
})
test('new sheet excludes practiced numbers and keeps the key, range and meter', () => {
  const previous = buildSight(starter)
  const { sheet, prompt } = unseenPrompt(starter, new Set([sightId({ ...starter, seed: 2 })]))
  assert.ok(prompt.seed >= 3)
  assert.deepEqual({ ...prompt, seed: 1 }, starter)
  assert.notDeepEqual(sheet.parts[0].notes, previous.parts[0].notes)
})
test('a count-in points to the first sounding note, rests identify the next note and the last note clears', () => {
  const notes = [
    { from: 0.4, to: 1 },
    { from: 1.2, to: 1.7 },
  ]
  assert.deepEqual(readingIndex(notes, 0), { cursor: 0, next: 0, active: false })
  assert.deepEqual(readingIndex(notes, 0.4, true), { cursor: 0, next: 0, active: false })
  assert.deepEqual(readingIndex(notes, 0.4), { cursor: 0, next: 1, active: true })
  assert.deepEqual(readingIndex(notes, 1), { cursor: 1, next: 1, active: false })
  assert.deepEqual(readingIndex(notes, 1.7), { cursor: 1, next: 2, active: false })
})
