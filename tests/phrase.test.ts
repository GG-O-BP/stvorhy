import test from 'node:test'
import assert from 'node:assert/strict'
import { freq, type Frame } from '../src/audio/core.ts'
import { pitchReading, guideNotes, currentCue } from '../src/phrase.ts'

const point = (t: number, hz: number): Frame => ({
  t,
  hz,
  level: -15,
  peak: -12,
  ring: 0,
  center: 0,
  air: 0,
  clarity: 1,
})

test('live difference uses guide at the input frame, not the playhead or closest note', () => {
  const guide = [point(1, freq(60)), point(1.1, freq(67))]
  const { nearest, delta } = pitchReading(point(1, 392), guide, 1.1, 440)
  assert.equal(nearest, 0)
  assert.equal(delta, 700)
  assert.equal(pitchReading(point(1, freq(59.3)), guide, 1, 440).delta, -70)
  assert.equal(pitchReading(point(1, freq(60)), guide, 1, 432).delta, 0)
})

test('free practice, silence, unstable estimates and missing targets do not produce a match', () => {
  const guide = [point(1, 440)],
    voice = point(1, 444)
  assert.equal(pitchReading(voice, undefined, 1, 444).nearest, 0)
  assert.equal(pitchReading(voice, undefined, 1, 444).delta, undefined)
  for (const f of [
    undefined,
    point(1, 0),
    point(2, 440),
    { ...voice, harmonic: true },
    { ...voice, confidence: 0.4 },
  ]) {
    assert.equal(pitchReading(f, guide, 1, 440).delta, undefined)
  }
  assert.equal(pitchReading(voice, [point(1, 0)], 1, 440).delta, undefined)
  assert.equal(pitchReading(voice, [{ ...guide[0], confidence: 0.3, clarity: 0.5 }], 1, 440).delta, undefined)
})

test('cues keep the original onset and split repeated pitches across silent and missing frames', () => {
  const phrase = guideNotes(
    [
      point(0, 440),
      point(0.08, 440),
      point(0.1, 0),
      point(0.12, 440),
      point(0.2, 440),
      point(0.5, 440),
      point(0.57, 440),
    ],
    440,
  )
  assert.deepEqual(
    phrase.map((x) => [x.text, x.t, x.end]),
    [
      ['A4', 0, 0.08],
      ['A4', 0.12, 0.2],
      ['A4', 0.5, 0.57],
    ],
  )
  assert.equal(currentCue(phrase, -0.01), -1)
  assert.equal(currentCue(phrase, 0.11), 0)
  assert.equal(currentCue(phrase, 0.12), 1)
  assert.equal(currentCue(phrase, 0.5), 2)
  assert.equal(currentCue([], 1), -1)
})
