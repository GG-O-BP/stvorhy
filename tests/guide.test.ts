import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bands,
  framesPerBlock,
  features,
  hop,
  melodySamples,
  normalizeFeatures,
  rawFeatures,
} from '../src/audio/cfp.ts'
import { decodeMelody, applyMelody } from '../src/audio/melody.ts'
import { separateBlocks } from '../src/audio/separate.ts'
import { blockSources, sameSamples } from '../src/audio/blocks.ts'
import { frame } from '../src/audio/dsp.ts'
import { SR, step, pitchFromFrames } from '../src/audio/core.ts'

test('stereo resampling and CFP match the 8 kHz reference, including the partial final block', () => {
  const left = Float32Array.from(
    { length: 57330 },
    (_, i) => 0.2 * Math.sin((2 * Math.PI * i * 220) / SR) + 0.03 * Math.sin(0.03 * i * i),
  )
  const original = left.slice()
  const x = melodySamples(left)
  assert.equal(x.length, 10400)
  assert.deepEqual(left, original)
  const silence = melodySamples(
    left,
    left.map((x) => -x),
  )
  assert.ok(silence.every((x) => x === 0))
  assert.ok(features(silence, 0, 5)[0].every((x) => x === 0))
  const blocks = features(x, 0, 130)
  assert.equal(blocks.length, 2)
  assert.equal(blocks[0].length, 3 * bands * framesPerBlock)
  // OhMyMelody cfp.py at 73f2b95, channels in spectrum / frequency / period order.
  const expected = [
    [0.549322, 0.579314, 0.574014],
    [0.578867, 0.859651, 0.807281],
    [0.053471, 0.181058, 0.113536],
  ]
  for (let c = 0; c < 3; c++) {
    const offset = (c * bands + 167) * framesPerBlock
    const actual = [blocks[0][offset], blocks[0][offset + 64], blocks[1][offset]]
    for (const [i, value] of actual.entries()) assert.ok(Math.abs(value - expected[c][i]) < 0.003)
    assert.equal(blocks[1][offset + 2], 0)
  }
})

test('all resampler phases preserve mono and stereo sums across padded edges', () => {
  for (const length of [1, 51, 441, 1109, 4413]) {
    const left = Float32Array.from({ length }, (_, i) => ((i % 37) - 18) / 64)
    const right = left.map((_, i) => ((i % 19) - 9) / 32)
    const mono = left.map((v, i) => (v + right[i]) / 2)
    assert.deepEqual(melodySamples(mono), melodySamples(left, right))
    assert.deepEqual(melodySamples(left), melodySamples(left, left.slice()))
  }
})

test('prefetched CFP keeps both sides of each boundary and normalizes the entire group together', () => {
  const count = framesPerBlock * 2 + 5
  const pcm = new Float32Array(count * hop - 11)
  pcm[0] = 0.01
  pcm[framesPerBlock * hop - 9] = 0.06
  pcm[framesPerBlock * 2 * hop + 18] = 0.99
  const expected = features(pcm, 0, count)
  const start = framesPerBlock - 5
  const chunk = pcm.slice(start * hop, (2 * framesPerBlock + 5) * hop)
  const buffer = new Float32Array(expected[1].length).fill(1)
  const [middle] = rawFeatures(chunk, 5, framesPerBlock, buffer)
  assert.equal(middle, buffer)
  const blocks = rawFeatures(pcm, 0, count)
  blocks[1] = middle
  assert.deepEqual(normalizeFeatures(blocks), expected)
})

test('the ensemble combines probabilities, preserves silence and refines cents near a shared peak', () => {
  const a = new Float32Array(361 * 128),
    b = new Float32Array(a.length)
  const track = { hz: new Float32Array(132), confidence: new Float32Array(132), solo: false }
  // Both individual maxima disagree, but class 226 is strongest in the mean.
  a[166 * 128] = b[286 * 128] = 0.55
  a[226 * 128] = b[226 * 128] = 0.45
  a[1] = 0.9
  b[226 * 128 + 1] = 0.7
  a[226 * 128 + 2] = b[226 * 128 + 2] = 0.75
  a[227 * 128 + 2] = b[227 * 128 + 2] = 0.25
  a[3] = b[3] = 0.4
  a[128 + 3] = b[128 + 3] = 0.6
  decodeMelody(a, b, track, 128)
  assert.equal(track.hz[128], 440)
  assert.equal(track.hz[129], 0)
  assert.ok(Math.abs(track.confidence[129] - 0.55) < 1e-6)
  assert.ok(Math.abs(1200 * Math.log2(track.hz[130] / 440) - 5) < 0.001)
  assert.ok(Math.abs(track.hz[131] - 32.7032) < 0.001)
})

test('reuse requires identical float bits across every channel and respects subarray offsets', () => {
  const a = Float32Array.of(8, 0, 0.5, 0.25, -9).subarray(1, 4)
  const signed = Float32Array.of(-0, 0.5, 0.25)
  const changed = a.slice()
  new Uint32Array(changed.buffer)[2]++
  assert.equal(sameSamples(a, a.slice()), true)
  assert.equal(sameSamples(a, signed), false)
  assert.equal(sameSamples(a, changed), false)
  assert.equal(sameSamples(a, a.subarray(0, 2)), false)
  assert.deepEqual(blockSources([a, a.slice(), changed, changed.slice()]), [0, 0, 2, 2])
  assert.deepEqual(blockSources([a, a, a, a], [a, signed, signed.slice(), changed]), [0, 1, 1, 3])
})

test('source pitch wins even over a silent stem or an instrumental tone, including after tempo and key edits', () => {
  const track = {
    hz: Float32Array.of(0, 110, 220, 330, 440),
    confidence: Float32Array.of(0, 1, 1, 1, 0.75),
    solo: false,
  }
  const f = frame(new Float32Array(SR), SR, 0, 0.016, -55)
  applyMelody(f, track)
  assert.equal(f.hz, 220)
  f.t = 0.032
  applyMelody(f, track, 1.25, 12)
  assert.equal(f.hz, 880)
  assert.equal(f.confidence, 0.75)
  f.t = 0
  f.clarity = 1
  applyMelody(f, track)
  assert.equal(f.hz, 0)
  assert.equal(track.hz[4], 440)
})

test('SC-Former complex STFT reconstructs stereo, high frequencies, overlap and tail without shifting', async () => {
  const left = Float32Array.from({ length: 526013 }, (_, i) => 0.4 * Math.sin((i * 2 * Math.PI * 16000) / SR))
  const right = left.map((_, i) => 0.2 * Math.cos((i * 2 * Math.PI * 440) / SR))
  const progress: number[] = []
  const { guide, backing } = await separateBlocks(
    left,
    right,
    async (spec) => {
      assert.equal(spec.length, 4 * 2048 * 256)
      if (progress.length === 2) {
        // Reused tensor storage must not leak the preceding full block.
        const valid = left.length - 2 * 237 * 1024
        const used = 3 + Math.ceil(valid / 1024)
        assert.ok(spec.some((v, i) => i % 256 === used - 1 && v !== 0))
        assert.ok(spec.every((v, i) => i % 256 < used || v === 0))
      }
      // Only the L real and imaginary planes pass through.
      spec.fill(0, 2 * 2048 * 256)
      return spec
    },
    (p) => progress.push(p),
  )
  assert.equal(progress.length, 3)
  assert.ok(progress[0] < progress[1] && progress[1] < 1)
  assert.equal(progress[2], 1)
  assert.equal(guide.length, left.length)
  assert.equal(backing.length, right.length)
  let worst = 0
  for (let i = 0; i < guide.length; i++) {
    worst = Math.max(worst, Math.abs(guide[i] - 0.5 * left[i]), Math.abs(backing[i] - 0.5 * right[i]))
    assert.ok(Math.abs(guide[i] + backing[i] - (left[i] + right[i]) * 0.5) < 1e-6)
  }
  // A Nyquist bin is intentionally omitted by this model.
  assert.ok(worst < 0.0002, 'largest reconstruction error ' + worst)
})

test('a very short mono clip is padded on the model input only', async () => {
  const a = Float32Array.of(0.25, -0.25, 0.5)
  const { guide, backing } = await separateBlocks(
    a,
    a,
    async (input) => {
      const half = input.length / 2
      assert.ok(input.some((value) => value !== 0))
      assert.deepEqual(input.subarray(0, half), input.subarray(half))
      return input.fill(0)
    },
    (p) => assert.equal(p, 1),
  )
  assert.deepEqual(guide, new Float32Array(3))
  assert.deepEqual(backing, a)
})

test('SC-Former reuses exact stereo windows before crossfading and preserves partial tail and progress', async () => {
  const stride = 237 * 1024
  const length = 253 * 1024
  const left = new Float32Array(5 * stride + length + 517)
  for (let i = 0; i < 6; i++) left[i * stride + length / 2] = i % 2 ? 0.25 : 0.75
  left[left.length - 1] = -0.25
  const right = left.slice()
  right[5 * stride + 20000] = 0.125
  const distinct = right.slice()
  for (let i = 0; i < 6; i++) distinct[i * stride + 20001] = (i + 1) * 0.1
  async function analyze(channel: Float32Array) {
    let runs = 0
    const progress: number[] = []
    const result = await separateBlocks(
      left,
      channel,
      async (input) => {
        runs++
        // A left-only prediction with nonzero energy on both edges, even
        // though the distinct right channels force the reference to run.
        input.fill(0, input.length / 2)
        input.fill(input[129] * 100, 0, 256)
        return input
      },
      (p) => progress.push(p),
    )
    return { ...result, progress, runs }
  }
  const reference = await analyze(distinct)
  const actual = await analyze(right)
  assert.equal(reference.runs, 7)
  assert.equal(actual.runs, 4)
  assert.deepEqual(actual.guide, reference.guide)
  assert.deepEqual(actual.progress, reference.progress)
  assert.equal(actual.progress.at(-1), 1)
  assert.deepEqual(
    actual.backing,
    left.map((x, i) => 0.5 * (x + right[i]) - actual.guide[i]),
  )
})

test('exercise and legacy guides retain the source contour and gaps across key and speed edits', () => {
  const f = frame(new Float32Array(SR), SR, 0, 0, -55)
  const frames = [0, 220, 330, 0, 440].map((hz, i) => ({ ...f, t: i * step, hz }))
  const ref = pitchFromFrames(frames)
  for (const [speed, key] of [
    [0.5, 7],
    [1.5, -12],
    [1, 0],
  ]) {
    for (const point of frames) {
      f.t = point.t / speed
      applyMelody(f, ref, speed, key)
      assert.ok(Math.abs(f.hz - point.hz * 2 ** (key / 12)) < 1e-4)
    }
  }
  // A previously saved guide was rendered at half speed, one octave up.
  const legacy = pitchFromFrames(frames, 0.5, 12)
  f.t = step
  applyMelody(f, legacy)
  assert.equal(f.hz, 165)
  assert.equal(f.confidence, undefined)
  assert.equal(frames[2].hz, 330)
})
