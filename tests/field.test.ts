import test from 'node:test'
import assert from 'node:assert/strict'
import { tappedGuide, markedRange, cueTrace } from '../src/field.ts'
import { SR, step, type Frame } from '../src/audio/core.ts'
import { guideNotes } from '../src/phrase.ts'

test('the field plays one beat per strike, including repeated keys in a changed tuning', () => {
  const keys = [69, 69, 72, 64]
  for (const bpm of [45, 84, 160]) {
    const song = tappedGuide(keys, bpm, 442, 'melody')
    assert.equal(song.lyrics, undefined)
    assert.ok(song.guide?.samples.some((x) => x !== 0))
    const notes = guideNotes(song.guide?.frames, 442)
    assert.deepEqual(
      notes.map((n) => n.note),
      keys,
    )
    assert.equal(song.guide?.frames.find((f) => f.hz)?.hz, 442)
    for (const [i, n] of notes.entries()) assert.ok(Math.abs(n.t - 0.24 - (60 * i) / bpm) < 0.02)
    assert.ok(Math.abs(song.duration - 0.56 - (keys.length * 60) / bpm) < 0.001)
  }
})

test('replay stays in the recorded part of a guide and includes the missed sound', () => {
  const track = { start: 4, samples: new Float32Array(5 * SR), frames: [] }
  assert.deepEqual(markedRange(track, 4, 14), [4, 4.75])
  assert.deepEqual(markedRange(track, 6, 14), [4.5, 6.75])
  assert.deepEqual(markedRange(track, 9, 14), [7.5, 9])
  assert.deepEqual(markedRange(track, 8, 8.1), [6.5, 8.1])
  assert.equal(markedRange(track, 3.99, 14), undefined)
  assert.equal(markedRange(track, 9.01, 14), undefined)
  assert.deepEqual(markedRange(track, 4.2, 4.25), [4, 4.25])
  assert.equal(markedRange(track, 4, 4.05), undefined)
})

test('each cue plots only matching guide times, leaving uncertain or missing pitch blank', () => {
  const point = (i: number, hz = 440): Frame => ({
    t: 4 + i * step,
    hz,
    level: -16,
    peak: -13,
    ring: 0,
    center: 0,
    air: 0,
    clarity: 1,
    confidence: 0.9,
  })
  const guide = Array.from({ length: 9 }, (_, i) => point(i))
  const read = (voice: Frame[], demo = false) => cueTrace(guide, voice, 4, 4 + 8 * step, demo)
  assert.deepEqual(
    read([
      point(-1),
      point(1, 0),
      { ...point(2), harmonic: true },
      { ...point(3), confidence: 0.3 },
      point(8),
    ]),
    { thin: '', solid: '', edges: '' },
  )
  const voice = [point(0), point(1), point(2), point(4), point(5)]
  assert.equal(read(voice).solid.match(/M/g)?.length, 2)
  assert.ok(read(voice).solid.includes('M50 16'))
  const early = [{ ...point(1), confidence: undefined }, point(2), point(3)]
  assert.ok(read(early).thin.includes('L25 16'))
  assert.ok(read(early).solid.startsWith('M25 16'))
  assert.equal(read(early, true).thin, '')
  const edges = read([point(2, 220), point(4, 880)])
  assert.equal(edges.solid, '')
  assert.ok(edges.edges.startsWith('M25 31'))
  assert.ok(edges.edges.includes('M50 1'))
})
