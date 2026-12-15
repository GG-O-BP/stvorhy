import test from 'node:test'
import assert from 'node:assert/strict'
import { type Frame, step, freq } from '../src/audio/core.ts'
import { corrected, describe, modulation, recommend, score, tessitura } from '../src/coach/analysis.ts'
import { sequence, patternDefault, piano } from '../src/coach/piano.ts'
import { blank, routine, sameTake } from '../src/coach/book.ts'
import { pack, unpack } from '../src/coach/transfer.ts'
import type { Summary } from '../src/history.ts'
const signal = (n = 100, hz = 440) =>
  Array.from({ length: n }, (_, i): Frame => ({
    t: step * i,
    hz,
    level: -20,
    peak: -15,
    confidence: 0.9,
    clarity: 0.95,
    air: 0,
    ring: 0,
    center: hz * 2,
  }))
test('target coverage, including dropout and uncertain pitch', () => {
  const g = signal(),
    v = signal(10)
  assert.deepEqual(score(v, g), {
    low: 69,
    high: 69,
    match: 100,
    error: 0,
    total: 10,
    targets: 100,
    coverage: 10,
  })
  v[0].harmonic = true
  v[1].confidence = 0.41
  g[2].confidence = 0.15
  assert.equal(score(v, g).total, 7)
  assert.equal(score(v, g).targets, 99)
  assert.equal(score([], g).match, null)
  assert.equal(score(v, g, 440, [0.048, 0.16]).coverage, 100)
})
test('local corrections preserve source and exclude the marked region', () => {
  const v = signal(100, 220)
  const out = corrected(
    v,
    [
      { range: [0, 0.8], value: 1, action: '내 옥타브' },
      { range: [0.8, 1.6], action: '제외', value: 0 },
    ],
    false,
    440,
  )
  assert.equal(v[0].hz, 220)
  assert.equal(out[0].hz, 440)
  assert.equal(out[72].hz, 0)
  assert.equal(score(out, signal()).match, 100)
})
test('vibrato fit separates drift, onset and peak-to-peak width', () => {
  const f = signal(140)
  for (const x of f)
    x.hz *= 2 ** ((14 * x.t + (x.t > 0.65 ? 32 * Math.sin(x.t * 2 * Math.PI * 5.5) : 0)) / 1200)
  const v = modulation(f)!
  assert.ok(v && Math.abs(v.rate - 5.5) < 0.28 && Math.abs(v.width - 64) < 15, JSON.stringify(v))
  assert.ok(Math.abs(v.onset - 0.65) < 0.19, JSON.stringify(v))
  assert.equal(modulation(f.slice(0, 28)), undefined)
  assert.equal(modulation(signal()), undefined)
  assert.equal(modulation(signal().map((x) => ({ ...x, hz: 440 + 10 * x.t }))), undefined)
})
test('timing and amplitude are independent of pitch error', () => {
  const g = signal(),
    v = signal()
  for (const x of v) {
    if (x.t < 0.16) x.hz = 0
    x.level = x.t < 0.08 ? -80 : -30 + 12 * Math.sin((Math.PI * x.t) / 1.6)
  }
  const d = describe(v, g, [0, 1.6], -55)
  assert.equal(d.attack, 0.08)
  assert.equal(d.entry, 160)
  assert.equal(d.contour[2], 0)
  assert.ok(d.levels[1] > d.levels[0] && d.levels[2] < d.levels[1])
  assert.ok(Math.abs(d.deltaDuration + 0.16) < 0.001)
})
test('recommendation keeps a fitting key and discounts rare pitch outliers', () => {
  const g = signal()
  g[2].hz = freq(83)
  assert.deepEqual(tessitura(g, 440), [69, 69])
  assert.equal(recommend(signal(), [58, 65], 440, 0)?.key, -4)
  assert.equal(recommend(signal(), [60, 70], 440, 0)?.key, 0)
  assert.equal(recommend([], [48, 72], 440, 0), undefined)
})
test('custom rhythm, rest, downward transposition and bounded duration', () => {
  const tones = sequence({ ...patternDefault, bpm: 60, score: '!0:0.5 - 7', rounds: 2, shift: -2 })
  assert.deepEqual(
    tones.map((t) => t.note),
    [60, 67, 58, 65],
  )
  assert.equal(tones[1].start, 1.74)
  assert.equal(piano(tones, 'test', 440).guide!.frames[63].hz, 0)
  assert.throws(() => sequence({ ...patternDefault, score: '0:900' }))
  assert.throws(() => sequence({ ...patternDefault, score: 'xyz' }))
})
test('all routine minutes are allocated after reordering and growth requires matching conditions', () => {
  for (const minutes of [3, 5, 10, 17, 120])
    assert.equal(
      routine({ ...blank(), minutes, order: [2, 1, 0] }).reduce((s, x) => s + x.minutes, 0),
      minutes,
    )
  const r = {
    profile: 'A',
    role: '수강생',
    source: 'test',
    conditions: { tempo: 1, key: 0, range: [1, 2] },
  } as Summary
  assert.ok(sameTake(r, r))
  assert.equal(sameTake(r, { ...r, conditions: { ...r.conditions!, tempo: 0.95 } }), false)
  assert.equal(sameTake(r, { ...r, profile: 'B' }), false)
})
test('backup binary roundtrip, corrupted content and incompatible books', async () => {
  const song = piano(sequence(patternDefault), '테스트', 440)
  const bytes = await pack({
    version: 1,
    book: blank(),
    mode: '백업',
    entries: [],
    assets: [
      ['model', { song }],
      ['voice', new Blob(['sample'], { type: 'audio/webm' })],
    ],
  })
  const loaded = await unpack(bytes)
  assert.deepEqual(loaded.assets[0][1], { song })
  assert.equal(await (loaded.assets[1][1] as Blob).text(), 'sample')
  bytes[bytes.length - 1] ^= 16
  await assert.rejects(unpack(bytes))
  await assert.rejects(unpack(await pack({ ...loaded, book: { ...blank(), focus: 88 } })))
})
import { probe, estimate } from '../src/coach/calibration.ts'
test('latency sweep requires three consistent acoustic returns', () => {
  const signal = probe().backing!,
    capture = new Float32Array(signal.length)
  capture.set(
    signal.slice(0, -4410).map((v) => v * -0.1),
    4410,
  )
  assert.equal(estimate(capture, 25), 125)
  capture.fill(0, 2 * 44100, 2.6 * 44100)
  assert.equal(estimate(capture, 25), undefined)
  assert.equal(estimate(new Float32Array(signal.length), 0), undefined)
})

import { transitions } from '../src/coach/analysis.ts'
test('mark an audible change separately from silence or a jump in pitch', () => {
  const f = signal(80).map((x, i) => ({ ...x, center: i < 40 ? 940 : 1640, ring: i < 40 ? 0.03 : 0.18 }))
  const changes = transitions(f, [0, 1.28])
  assert.equal(changes.length, 1)
  assert.ok(Math.abs(changes[0].t - 0.64) < 0.08)
  assert.equal(changes[0].ring, 15)
  assert.deepEqual(
    transitions(
      f.map((x, i) => ({ ...x, hz: i < 40 ? 220 : 440 })),
      [0, 1.28],
    ),
    [],
  )
  assert.deepEqual(
    transitions(
      f.filter((_, i) => i < 32 || i >= 48),
      [0, 1.28],
    ),
    [],
  )
})
