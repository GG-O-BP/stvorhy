import test from 'node:test'
import assert from 'node:assert/strict'
import { freq, SR, type Segment } from '../src/audio/core.ts'
import {
  pins,
  bend,
  components,
  groupRun,
  runCheck,
  release,
  backingRest,
  shapeLevels,
  vibratoEntry,
  quizScore,
} from '../src/coach/next/expression.ts'
import { criteriaAtTempo, standard } from '../src/coach/criteria.ts'
import { evaluate } from '../src/coach/performance.ts'
import { tones, conditions } from './next-fixtures.ts'
import { item } from '../src/coach/tools/log.ts'
import type { Studio } from '../src/studio.ts'
const r: Segment = [0, 1.6]
const a = tones([60])
const pitched = (f: (i: number, t: number) => number) => a.map((q, i) => ({ ...q, hz: freq(60 + f(i, q.t)) }))
test('N043 scoop reaches target, gentle movement and held flats are not scoops', () => {
  const contour = pitched((i) =>
    i < 15
      ? (-1.8 * (15 - i)) / 15
      : i >= 86
        ? -(i - 86) * 0.13
        : i > 45 && i < 56
          ? -1.7 * Math.sin(((i - 45) * Math.PI) / 11)
          : 0,
  )
  const snapshot = contour.map((f) => f.hz)
  assert.deepEqual(
    pins(contour, a, r).map((q) => q.type),
    ['rise', 'turn', 'fall'],
  )
  assert.deepEqual(pins(tones([58]), a, r), [])
  assert.deepEqual(
    pins(
      pitched((_, t) => 0.5 * Math.sin(10 * Math.PI * t)),
      a,
      r,
    ),
    [],
  )
  assert.deepEqual(
    snapshot,
    contour.map((f) => f.hz),
  )
})
test('N043 A05 accepted decoration and vibrato windows follow speed without mutating the original take', () => {
  const saved = criteriaAtTempo(
    { ...standard, expression: [{ type: 'rise', range: [1, 2] }], vibrato: [0, 1] },
    0.8,
  )
  const fast = criteriaAtTempo(saved, 1)
  assert.deepEqual(fast.expression?.[0].range, [0.8, 1.6])
  assert.deepEqual(fast.vibrato, [0, 0.8])
  assert.deepEqual(saved.expression?.[0].range, [1, 2])
  assert.deepEqual(criteriaAtTempo(fast, 0.8), saved)
})
test('N044 no measurements with too few cycles, separate second beat entry and depth', () => {
  assert.equal(vibratoEntry(a, r, 120), undefined)
  const b = pitched((_, t) => (t < 0.5 ? 0 : 0.38 * Math.sin(10 * Math.PI * (t - 0.5))))
  const v = vibratoEntry(b, r, 120, 2)!
  assert.ok(Math.abs(v.beat - 2) < 0.13, JSON.stringify(v))
  assert.ok(Math.abs(v.width - 76) < 3)
  assert.equal(vibratoEntry(b, [0, 0.8], 120), undefined)
})
test('N045 independent drift and periodic width. Pitch-synchronous audition has same duration', () => {
  const x = components(
    pitched((_, t) => 0.4 * Math.sin(10 * Math.PI * t)),
    r,
  )!
  const y = components(
    pitched((_, t) => 0.4 * Math.sin(10 * Math.PI * t) - 0.5 * t),
    r,
  )!
  assert.ok(Math.abs(x.width! - y.width!) < 2)
  assert.ok(Math.abs(x.drift) < 2 && y.drift < -62)
  const original = Float32Array.from({ length: SR }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / SR))
  const shifted = bend(
    original,
    0,
    a.map((f) => ({ ...f, hz: 220, shift: 2 })),
  )
  assert.equal(shifted.length, original.length)
  const count = shifted.filter((v, i) => i > 0 && v >= 0 && shifted[i - 1] < 0).length
  assert.ok(Math.abs(count - 247) < 4, 'cycles ' + count)
  assert.deepEqual(
    bend(
      original,
      0,
      a.map((f) => ({ ...f, hz: 0, shift: 3 })),
    ),
    original,
  )
})
test('N046 relative curves keep the same maximum after a constant gain. AGC and overload withhold', () => {
  const x = a.map((f, i) => ({ ...f, level: -20 - Math.abs(40 - i) * 0.25 }))
  const y = x.map((f) => ({ ...f, level: f.level - 10 }))
  assert.deepEqual(shapeLevels(x, r), shapeLevels(y, r))
  assert.equal(shapeLevels(x, r, true), undefined)
  assert.equal(shapeLevels([...x, { ...x[0], t: 1.599, peak: -0.01 }], r), undefined)
})
test('N047 fade and cut remain distinct. Noise does not prolong voiced release', () => {
  const x = a.map((f, i) => ({ ...f, level: f.level - Math.max(0, i - 82) * 1.05 }))
  const y = [...x, ...a.slice(0, 6).map((q) => ({ ...q, t: q.t + 1.6, hz: 0, level: -45 }))]
  assert.equal(release(a, r)?.shape, 'cut')
  const q = release(y, [0, 1.8])!
  assert.equal(q.shape, 'fade')
  assert.equal(q.voiced, 1.6)
  assert.ok(q.audible > q.voiced)
  assert.deepEqual(
    release([...y, ...a.slice(0, 14).map((f) => ({ ...f, t: f.t + 1.75 }))], [0, 2.2], -60, 1.6),
    q,
  )
})
test('N047 backing rest uses the alignment offset and holds for at least 100 ms', () => {
  const x = new Float32Array(2 * SR).fill(0.125)
  x.fill(0, 0.4 * SR, 0.46 * SR)
  x.fill(0, 1 * SR, 1.5 * SR)
  assert.deepEqual(backingRest(x, 0.25, [0.25, 2.25], 0.6), [1.25, 1.75])
  assert.deepEqual(backingRest(x, -0.25, [0.05, 1.75], 1), [0.75, 1.25])
  assert.equal(backingRest(x, 2, [0, 1], 0.6), undefined)
  assert.equal(backingRest(new Float32Array(SR), 0, [0, 1], 0.6), undefined)
})
test('N048 preserve six notes, change accents, distinguish absent and early notes', () => {
  const g = tones([60, 64, 67, 65, 62, 60])
  const [x, y] = [
    [3, 3],
    [2, 2, 2],
  ].map((k) => groupRun(g, [0, 12], k, 0))
  assert.deepEqual(
    x.map((q) => q.note),
    y.map((q) => q.note),
  )
  assert.deepEqual(
    x.map((q) => q.accent),
    [true, false, false, true, false, false],
  )
  assert.deepEqual(
    y.map((q) => q.accent),
    [true, false, true, false, true, false],
  )
  const v = g.filter((f) => f.t < 4 || f.t >= 6).map((f) => ({ ...f, t: f.t >= 6 ? f.t - 0.1 : f.t }))
  const m = runCheck(g, v, [0, 12])
  assert.equal(m[2].offset, undefined)
  assert.equal(m[3].offset, -100)
})
test('N049 N050 N052 label, continuous gesture and chosen video instant remain separate with stable links', () => {
  const p = { song: { uid: 'src' }, coach: { key: 0, tempo: 1 }, current: { id: 'take' } } as Studio
  const x = item(p, 'N049', r, { text: 'a', tag: '♫', data: 'note' })
  const y = item(p, 'N049', r, { text: 'b', tag: '♫', data: 'other' })
  assert.notEqual(x.id, y.id)
  assert.equal(x.data, 'note')
  const q = item(p, 'N050', r, { text: 'teacher', values: [60.3, 8, 2.5] })
  assert.deepEqual(q.values, [60.3, 8, 2.5])
  const video = item(p, 'N052', r, { link: 'clip', value: 2.5, text: 'scene', take: undefined })
  assert.equal(video.take, undefined)
  assert.equal(video.media, undefined)
  assert.equal(video.value, 2.5)
})
test('N049 N050 intermediate semitones in a gesture are not independent error targets', () => {
  const x = evaluate(tones([60, 60.3, 60.5, 60.8, 61], 0.25, 14), a, r, {
    ...conditions(),
    intent: '가창 표현',
  })
  assert.equal(x.stats.match, null)
  assert.equal(x.summary.targets, 0)
  assert.equal(x.summary.matched, 0)
  assert.equal(x.summary.centers, undefined)
})
test('N051 labels can overlap, unsure is excluded', () => {
  assert.equal(quizScore(['a', 'b'], ['b', 'a']), true)
  assert.equal(quizScore(['a', 'b'], ['a']), false)
  assert.equal(quizScore(['a'], [], true), undefined)
})
