import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SR, guideMethods } from '../src/audio/core.ts'
import { decodeRmvpe, rmvpeBlocks } from '../src/audio/rmvpe.ts'
import {
  JapaneseLine,
  alignMora,
  hangulMora,
  normalizeMora,
  peaks,
  renderMora,
} from '../src/audio/japanese.ts'

test('the guide choices name the point where pitch is extracted', () => {
  assert.deepEqual(guideMethods, {
    split: '분리 전 · Mamba B + MF-TFA B',
    rmvpe: '분리 후 · RMVPE',
    fcpe: '분리 후 · FCPE',
    swift: '분리 후 · SwiftF0',
    mftfa: '분리 전 · MF-TFA B',
    solo: '분리 없이 · SwiftF0',
  })
})

test('RMVPE checks the peak before averaging the nine local bins and ignores distant harmonics', () => {
  const scores = new Float32Array(720)
  scores[100] = 0.5
  assert.deepEqual(decodeRmvpe(scores, 0), { hz: 0, confidence: 0.5 })
  scores[100] = 0.75
  scores[101] = 0.25
  scores[160] = 0.55
  scores[360 + 160] = 1
  const actual = decodeRmvpe(scores, 0)
  const higher = decodeRmvpe(scores, 1)
  assert.ok(Math.abs(1200 * Math.log2(higher.hz / actual.hz) - 1195) < 1e-6)
  assert.equal(actual.confidence, 0.75)
  scores.fill(0)
  scores[0] = 1
  scores[719] = 1
  assert.ok(Math.abs(decodeRmvpe(scores, 0).hz - 31.7) < 0.03)
  assert.ok(decodeRmvpe(scores, 1).hz > 1900)
  assert.throws(() => decodeRmvpe(scores, 2))
  scores[89] = NaN
  assert.throws(() => decodeRmvpe(scores, 0))
})

test('RMVPE retains every 10 ms frame across both overlaps and the final fractional hop', async () => {
  const step = SR / 100
  const source = Float32Array.from({ length: 1280 * step + 1 }, (_, i) => Math.floor(i / step) / 2000)
  const starts: number[] = [],
    updates: number[] = []
  const pitch = await rmvpeBlocks(
    source,
    async (pcm) => {
      const start = Math.round(pcm[0] * 2000)
      starts.push(start)
      const frames = 1 + Math.floor(pcm.length / 160)
      const scores = new Float32Array(360 * frames)
      for (let i = 0; i < frames; i++) scores[i * 360 + 80] = 0.6 + (start + i) / 4000
      return scores
    },
    (p) => updates.push(p),
  )
  assert.deepEqual(starts, [0, 544, 1184])
  assert.equal(pitch.hz.length, 1281)
  assert.equal(pitch.frameRate, 100)
  assert.equal(pitch.solo, false)
  assert.equal(pitch.method, 'rmvpe')
  assert.ok(pitch.confidence.every((x, i) => Math.abs(x - (0.6 + i / 4000)) < 1e-6))
  assert.ok(pitch.hz.every((x) => x === pitch.hz[0] && x > 0))
  assert.deepEqual(updates, [640 / 1281, 1280 / 1281, 1])
  const tiny = await rmvpeBlocks(
    new Float32Array(37),
    async (pcm) => {
      assert.ok(pcm.length >= 1600)
      return new Float32Array(360 * (1 + Math.floor(pcm.length / 160)))
    },
    () => {},
  )
  assert.deepEqual([...tiny.hz], [0])
})

test('RMVPE repeats only identical resampled input with the same two-sided context', async () => {
  const samples = new Float32Array(4 * 640 * (SR / 100))
  async function analyze() {
    let calls = 0
    const progress: number[] = []
    const result = await rmvpeBlocks(
      samples,
      async (pcm) => {
        calls++
        const frames = 1 + Math.floor(pcm.length / 160)
        const scores = new Float32Array(frames * 360)
        for (let j = 0; j < frames; j++) scores[j * 360 + 90] = 0.6 + j / 4000
        return scores
      },
      (p) => progress.push(p),
    )
    return { result, calls, progress }
  }
  const { result, calls, progress } = await analyze()
  assert.equal(calls, 3)
  assert.deepEqual(progress, [0.25, 0.5, 0.75, 1])
  assert.deepEqual(result.confidence.subarray(640, 1280), result.confidence.subarray(1280, 1920))
  assert.notEqual(result.confidence[0], result.confidence[640])
  // Change only the lookahead of the second full-context interval.
  samples[(1920 + 50) * (SR / 100)] = 0.01
  const changed = await analyze()
  assert.equal(changed.calls, 4)
  assert.deepEqual(changed.result, result)
})

const sounds = (text: string) => text.split(' ').map((text, i) => ({ text, t: i * 0.12 }))
const spell = (text: string) =>
  renderMora(normalizeMora(sounds(text)))
    .map((x) => x.text)
    .join('')

test('RomajiASR covers the shipped vocabulary, merges nasals and closures, and keeps held vowels', () => {
  const vocab = readFileSync(new URL('../public/models/romaji.txt', import.meta.url), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(' ')[0])
  assert.equal(vocab.length, 161)
  for (const token of vocab.slice(4)) if (/[aiueo]$/.test(token)) assert.match(hangulMora(token), /^[가-힣]$/)
  assert.equal(spell('ko N ni chi wa'), '콘니치와')
  assert.equal(spell('kyo u ryo ku'), '쿄우료쿠')
  assert.equal(spell('ga cl ko u'), '각코우')
  assert.equal(spell('i cl pa i'), '입파이')
  assert.equal(spell('ki cl te'), '킷테')
  assert.equal(spell('sh i tsu shu chu sho su'), '시츠슈추쇼스')
  assert.equal(spell('a ri ga to o'), '아리가토오')
})

test('CTC needs a blank between repeated labels and ignores special symbols', () => {
  const vocab = ['blank', 'unknown', 'sos', 'eos', 'ka', 'i']
  const scores = Float32Array.from(
    [4, 4, 0, 4, 1, 2, 3, 5].flatMap((i) => vocab.map((_, j) => (i === j ? 1 : 0))),
  )
  assert.deepEqual(peaks(scores, vocab), [
    { t: 0, text: 'ka' },
    { t: 0.06, text: 'ka' },
    { t: 0.14, text: 'i' },
  ])
  assert.throws(() => peaks(scores.subarray(1), vocab))
  assert.throws(() => peaks(new Float32Array([Infinity, 0, 0, 0, 1, 1]), vocab))
})

test('ZIPA moves only compatible onsets and cannot overwrite the romaji or reuse a peak', () => {
  const roman = [
    { text: 'ka', t: 0.3 },
    { text: 'ka', t: 0.42 },
    { text: 'shi', t: 0.7 },
  ]
  const result = alignMora(
    roman,
    [
      { text: 'k', t: 0.31 },
      { text: 'p', t: 0.65 },
    ],
    1,
  )
  assert.deepEqual(
    result.map((x) => x.text),
    roman.map((x) => x.text),
  )
  assert.ok(Math.abs(result[0].t - (0.285 * 0.75 + 0.31 * 0.25)) < 1e-6)
  assert.ok(Math.abs(result[1].t - 0.405) < 1e-6)
  assert.ok(Math.abs(result[2].t - 0.62) < 1e-6)
  const fast = alignMora(
    [
      { text: 'a', t: 0 },
      { text: 'sa', t: 0.02 },
      { text: 'shi', t: 0.04 },
    ],
    [],
    0.05,
  )
  assert.ok(fast[0].t === 0 && fast[1].t > fast[0].t && fast[2].t > fast[1].t && fast[2].t < 0.05)
})

test('Japanese recognition joins consecutive 12 s cores, drops duplicate edges and silences', () => {
  const pcm = new Float32Array(14 * 16000).fill(0.07)
  const line = new JapaneseLine()
  line.append(
    pcm,
    [
      { t: 0.98, text: 'ta' },
      { t: 12.98, text: 'ko' },
      { t: 13, text: 'ko' },
    ],
    [{ t: 12.94, text: 'k' }],
    0,
    12,
  )
  line.append(
    pcm,
    [
      { t: 1.02, text: 'ko' },
      { t: 1.12, text: 'N' },
      { t: 1.3, text: 'ni' },
      { t: 13, text: 'i' },
    ],
    [],
    12,
    24,
  )
  line.append(new Float32Array(pcm.length), [{ t: 1.1, text: 'ha' }], [], 24, 24.5)
  const cues = line.cues(24.5)
  assert.deepEqual(
    cues.map((x) => x.text),
    ['콘', '니'],
  )
  assert.ok(cues[0].t < 12 && cues[1].t > 12)
})
