import test from 'node:test'
import assert from 'node:assert/strict'
import { detectTechniques, SR, step, type Frame } from '../src/audio/core.ts'
import { realFFT } from '../src/audio/realFft.ts'
import { decodeFcpe } from '../src/audio/fcpe.ts'
import { dualityBlocks } from '../src/audio/duality.ts'
import { warpPath } from '../src/audio/warp.ts'
import { markVibrato, supportedLines } from '../src/audio/stars.ts'
import { notePositions, passages } from '../src/coach/notes.ts'

const voice = (t: number): Frame => ({
  t,
  hz: 440,
  level: -14,
  clarity: 1,
  center: 500,
  peak: 0.5,
  ring: 0.02,
  air: 0,
})
test('real transform preserves DC, Nyquist and phase across plan sizes', () => {
  for (const n of [1024, 32, 2048, 8192, 1024]) {
    const x = Float32Array.from(
      { length: n },
      (_, i) => 0.5 + 0.25 * (-1) ** i + Math.sin((i * 2 * Math.PI * 5) / n),
    )
    const fft = realFFT(n),
      bins = new Float32Array(n * 2),
      y = new Float32Array(n)
    fft.realTransform(bins, x)
    assert.ok(Math.abs(bins[0] / n - 0.5) < 1e-6)
    assert.ok(Math.abs(bins[n] / n - 0.25) < 1e-6)
    assert.ok(Math.abs(bins[11] / n + 0.5) < 1e-6)
    fft.inverse(y, bins)
    assert.ok(y.every((sample, i) => Math.abs(sample - x[i]) < 2e-6))
  }
})
test('FCPE rejects NaN and unvoiced bins and retains endpoint frequencies', () => {
  const x = new Float32Array(720)
  assert.equal(decodeFcpe(x, 0).hz, 0)
  x[0] = x[719] = 1
  assert.ok(Math.abs(decodeFcpe(x, 0).hz - 32.7) < 1e-5)
  assert.ok(Math.abs(decodeFcpe(x, 360).hz - 1975.5) < 1e-4)
  x[3] = NaN
  assert.throws(() => decodeFcpe(x, 0))
})
test('Duality applies the second complex mask to the vocal and reconstructs a fractional tail', async () => {
  const l = Float32Array.from({ length: 23407 }, (_, i) => Math.sin(i * 0.23))
  const r = Float32Array.from(l, (_, i) => Math.cos(i * 0.047))
  const { instrumental, lead, chorus } = await dualityBlocks(
    l,
    r,
    async (packed) => {
      const masks = new Float32Array(packed.length * 2)
      for (let i = 0; i < packed.length; i += 2) {
        masks[i] = 0.75
        masks[packed.length + i] = 0.25
      }
      return masks
    },
    () => {},
  )
  for (const [stem, ratio] of [
    [lead, 0.75 * 0.75],
    [chorus, 0.75 * 0.25],
    [instrumental, 0.25],
  ] as const) {
    assert.equal(stem.length, l.length)
    assert.ok(stem.every((v, i) => Math.abs(v - ratio * 0.5 * (l[i] + r[i])) < 2e-6))
  }
})
test('bounded DTW retains monotone anchors on long rests', () => {
  const n = 10013
  const a = {
    samples: n * 441,
    leadingZeros: 0,
    onsets: new Float32Array(0),
    chroma: new Float32Array(n * 12),
    attack: new Float32Array(n),
    tuning: 0,
    concentration: 0,
  }
  const path = warpPath(a, a, { rate: 1, intercept: 0, shift: 0 })
  assert.deepEqual(path[0], [0, 0])
  assert.deepEqual(path.at(-1), [n - 1, n - 1])
  assert.equal(path.length, n)
  assert.ok(path.every(([i, j], k) => i === k && j === k))
})
test('GAME segments repeated pitches while manual joins and acoustic values survive', () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({
    ...voice(i * step),
    game: { index: i < 15 ? 0 : 1, pitch: 70 },
  }))
  const notes = notePositions(frames, [0, 1])
  assert.equal(notes.length, 2)
  assert.equal(notes[0].pitch, 70)
  assert.equal(passages(frames, [0, 1])[0].pitch, 69)
  Object.assign(frames[15], { boundary: 'join' })
  assert.equal(notePositions(frames, [0, 1]).length, 1)
  assert.ok(frames.every((f) => f.hz === 440))
})
test('STARS respects guide offset, language, label threshold and measured rate', () => {
  const track = { samples: new Float32Array(3 * SR), start: 2, frames: [voice(2), voice(3), voice(4)] }
  assert.deepEqual(
    supportedLines(track, [
      { t: 2, text: 'Hello' },
      { t: 3, text: '가' },
      { t: 4, text: '你好' },
    ]),
    [
      [0, 1, 'Hello'],
      [2, 3, '你好'],
    ],
  )
  for (const f of track.frames) f.vibrato = 5.3
  markVibrato(track, [
    [0, 1, 0.2],
    [2, 3, 0.94],
  ])
  assert.deepEqual(
    track.frames.map((f) => detectTechniques(f).labels.includes('비브라토')),
    [false, true, true],
  )
  markVibrato(track, [])
  assert.ok(track.frames.every((f) => f.stars === undefined && f.vibrato === 5.3))
})
