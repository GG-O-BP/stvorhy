import {
  calibrate,
  frameAt,
  fromTrack,
  matchVowel,
  personalize,
  prompts,
  relativePose,
  remember,
  snapshot,
  type Trace,
  type Observation,
} from '../src/tract/personal.ts'
import { advance, foldCycle } from '../src/tract/phonation.ts'
import { resting, landmarks, type Motion } from '../src/tract/inversion.ts'
import { register } from '../src/tract/registration.ts'
import atlas from '../src/tract/atlas.json' with { type: 'json' }
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SR, type Frame } from '../src/audio/core.ts'
import { layouts, views, layoutNames } from '../src/charts/layout.ts'
import { analyze, combine, estimate, reference, voiced } from '../src/tract/estimate.ts'

function synthetic(formants: number[], pitch: number) {
  const signal = new Float32Array(2048)
  for (let h = 1; h * pitch < 5000; h++) {
    const hz = h * pitch
    const strength = formants.reduce((sum, f) => sum + Math.exp(-0.5 * ((hz - f) / 90) ** 2), 0.015) / h
    for (let i = 0; i < signal.length; i++) signal[i] += strength * Math.sin((2 * Math.PI * hz * i) / SR)
  }
  return signal
}

test('the live tract view does not change the three movie formats', () => {
  assert.deepEqual(views, [...layouts, 'tract'])
  assert.deepEqual(Object.keys(layoutNames), ['pitch', 'spectrum', 'combined'])
})

test('the same pitch with different resonances changes tongue height and lip opening', () => {
  for (const pitch of [110, 175, 220, 330]) {
    const [a, i, u] = [
      [800, 1200, 2500],
      [300, 2300, 3000],
      [350, 750, 2500],
    ].map((formants) => {
      const signal = synthetic(formants, pitch)
      const before = signal.slice()
      const shape = estimate(signal, 2048)!
      assert.deepEqual(signal, before)
      assert.equal(shape.length, 248)
      assert.ok(shape.every(Number.isFinite))
      const dorsum = shape.slice(124, 198).filter((_, j) => j % 2 === 1)
      return { height: Math.max(...dorsum), opening: shape[229] - shape[247] }
    })
    // Synthetic resonances describe directions, not prescribed distances.
    assert.ok(a.height + 0.5 < i.height)
    assert.ok(a.opening > u.opening + 0.5)
  }
})

test('only captured samples influence a pose, independent of gain and moving monitor origin', () => {
  const signal = synthetic([320, 2100, 2900], 172)
  const window = new Float32Array(SR * 8).fill(1)
  window.set(
    signal.map((sample) => 0.1 * sample),
    SR * 7 - 2048,
  )
  const pose = estimate(signal, 2048)!
  const shifted = estimate(window, SR * 7)!
  assert.ok(pose.every((value, i) => Math.abs(value - shifted[i]) < 0.001))
  assert.notDeepEqual(pose, reference)
  assert.equal(estimate(new Float32Array(2048), 2048), undefined)
  assert.equal(estimate(signal, 2049), undefined)
  assert.equal(estimate(signal, 2000), undefined)
  assert.equal(estimate(signal.fill(NaN), 2048), undefined)
})

test('unvoiced, stale, leaked and gated input never drives articulation', () => {
  const frame = { hz: 160, level: -23, t: 5 } as Frame
  assert.ok(voiced(frame, 5.032, -52))
  for (const f of [
    undefined,
    { ...frame, hz: 0 },
    { ...frame, level: -60 },
    { ...frame, leak: true },
    { ...frame, t: 4.8 },
    { ...frame, t: 6 },
  ])
    assert.ok(!voiced(f, 5.032, -52))
})

test('pure tones cannot drive a mouth pose, while soft and high voiced vowels still can', () => {
  for (const hz of [110, 220, 440, 660]) {
    const sine = Float32Array.from({ length: 2048 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / SR))
    assert.equal(analyze(sine, sine.length, hz), undefined)
    const soft = synthetic([800, 1200, 2500], hz).map((v) => v * 0.01)
    assert.ok(analyze(soft, soft.length, hz)?.strength)
  }
})
test('direct model disagreement reduces emphasis and cannot collapse the lip gap', () => {
  const a = estimate(synthetic([800, 1200, 2500], 160), 2048)!
  const u = estimate(synthetic([350, 750, 2500], 160), 2048)!
  const close = combine(
    a,
    a.map((v) => v + 0.04),
  )
  const far = combine(a, u)
  assert.ok(close.agreement > far.agreement)
  assert.ok(close.shape[125] > a[125])
  assert.ok(Math.abs(far.shape[229] - far.shape[247] - a[229] + a[247]) < 0.08)
  assert.ok(far.shape.every((v, i) => Math.abs(v - a[i]) < 0.15))
})

test('portable inversion changes supraglottal and source estimates at a fixed pitch', () => {
  const vowel = synthetic([300, 2300, 3000], 160)
  const a = analyze(vowel, 2048, 160)!
  const b = analyze(
    vowel.map((x) => x * 0.02),
    2048,
    160,
  )!
  assert.ok(a.motion.folds > 0 && a.motion.throat > 0 && a.motion.velum > 0)
  for (const key of Object.keys(a.motion) as (keyof Motion)[]) {
    assert.ok(Number.isFinite(a.motion[key]))
    assert.ok(Math.abs(a.motion[key] - b.motion[key]) < 0.001, key)
  }
  const c = analyze(synthetic([800, 1200, 2500], 160), 2048, 160)!
  assert.notEqual(a.motion.gap, c.motion.gap)
  const av = landmarks(a.shape),
    cv = landmarks(c.shape)
  assert.ok(Number.isFinite(av.width) && Number.isFinite(cv.width))
  assert.notEqual(av.height, cv.height)
  assert.notEqual(av.velum, cv.velum)
  assert.ok(!analyze(vowel, 2048, 1400))
})

test('geometric glottis has two edges, a fixed commissure and a controllable posterior gap', () => {
  const closed = { ...resting, pitch: 160, rest: -0.025, gap: 0 }
  const open = foldCycle(closed, 0)
  const shut = foldCycle(closed, 0.5)
  assert.equal(shut.aperture, 0)
  assert.ok(open.aperture > 5)
  const leak = foldCycle({ ...closed, gap: 0.4 }, 0.5)
  assert.ok(leak.aperture > shut.aperture && leak.opening[24] > 0)
  for (let i = 0; i <= 64; i++) {
    const c = foldCycle(closed, i / 64)
    assert.equal(c.opening[0], 0)
    assert.ok(c.opening.every((v, j) => v >= 0 && v <= c.upper[j] && v <= c.lower[j]))
  }
  assert.notDeepEqual(foldCycle(closed, 0.18).upper, foldCycle(closed, 0.18).lower)
  const high = foldCycle({ ...closed, pitch: 320 }, 0)
  assert.ok(high.length > open.length && high.tension > open.tension && high.thickness < open.thickness)
  assert.equal(advance(0, 180, 1), 0)
  assert.deepEqual(foldCycle(resting, 0), foldCycle(resting, 0.5))
})

test('the calibrated drawing uses one stable coordinate system including the lower teeth', () => {
  const u = atlas.bank.u.shape
  const anchors: [number, number, number][] = [
    [16, 58, -47],
    [24, 165, 20],
    [7, -88, 45],
    [52, 157, 47],
    [54, 162, 66],
  ]
  for (const [i, x, y] of anchors) assert.deepEqual(register(u[2 * i], u[2 * i + 1]), [x, y])
  for (const pose of Object.values(atlas.bank)) {
    for (let i = 0; i < 212; i += 2)
      assert.ok(register(pose.shape[i], pose.shape[i + 1]).every(Number.isFinite))
  }
})

test('projected aperture preserves the inferred minimum area fraction and cycle timing', () => {
  for (const [pitch, gap, duty, rest] of [
    [95, 0, 0.24, -0.023],
    [160, 0.21, 0.36, 0.01],
    [235, 0.43, 0.58, 0.067],
    [488, 0.52, 0.73, 0.08],
  ]) {
    const m = { ...resting, pitch, gap, duty, rest }
    const widths = Array.from({ length: 400 }, (_, i) => foldCycle(m, i / 400).aperture)
    const min = Math.min(...widths),
      max = Math.max(...widths)
    const fraction = widths.filter((w) => w > min + 0.1 * (max - min)).length / widths.length
    assert.ok(Math.abs(min / max - gap) < 0.001)
    assert.ok(Math.abs(fraction - duty) < 0.005)
  }
})

function sample(index: number, pitch: number, at = 0): Observation {
  const f = [
    [800, 1200, 2500],
    [510, 1960, 2750],
    [300, 2300, 3000],
    [440, 920, 2800],
    [350, 750, 2500],
  ]
  const signal = synthetic(f[index % f.length], pitch)
  const m = analyze(signal, 2048, pitch)!
  return { motion: m.motion, shape: m.shape, spectrum: m.spectrum, at, level: -18 }
}

test('calibration uses each singer’s vowels and pitch span without mutating the mic estimate', () => {
  const observations = (pitch: number) =>
    prompts.map((p, i) =>
      Array.from({ length: 9 }, (_, j) => sample(i, p === 'slide' ? 110 + j * 24 : pitch, j * 0.1)),
    )
  const rows = observations(150)
  const base = calibrate(rows),
    higher = calibrate(observations(240))
  const row = rows[2][0]
  const original = structuredClone(row)
  assert.ok(base.low <= base.pitch && base.pitch < base.high)
  assert.ok(base.warp >= 0.88 && base.warp <= 1.18)
  assert.equal(matchVowel(row.spectrum, base).vowel, 'i')
  assert.equal(matchVowel(rows[0][0].spectrum, base).vowel, 'a')
  const lower = personalize(row, base)
  assert.ok(lower.reference)
  assert.equal(lower.live.motion.pitch, 180)
  assert.ok(relativePose(row, higher).motion.pitch < lower.live.motion.pitch)
  assert.ok(lower.live.shape.every(Number.isFinite))
  assert.deepEqual(row, original)
  assert.throws(() => calibrate(rows.slice(0, -1)))
})

test('saved contours track the sample clock, preserve gaps and never include PCM', () => {
  const frames: Trace['frames'] = []
  const item = sample(0, 170)
  for (let i = 0; i <= 90; i++) remember(frames, { ...item, at: i / 10 })
  assert.ok(frames.length <= 61)
  const trace = snapshot(frames)!
  assert.equal(trace.frames[0].at, 0)
  assert.deepEqual(Object.keys(trace.frames[0]).sort(), ['at', 'motion', 'shape', 'spectrum'])
  assert.ok(frameAt(trace, 0.05))
  assert.equal(frameAt(trace, 7), undefined)
  assert.equal(frameAt(trace, -1), undefined)
  const silent = { ...trace, frames: [trace.frames[0], trace.frames[12]] }
  assert.equal(frameAt(silent, 0.3), undefined)
  remember(frames, item)
  assert.equal(frames.length, 1)
  assert.equal(snapshot(frames), undefined)
})

test('a lesson contour comes from the selected student interval and ignores guide leakage', () => {
  const start = 23
  const samples = new Float32Array(4 * SR)
  const frames = Array.from({ length: 16 }, (_, i) => {
    const end = (SR * (i + 1)) / 4
    samples.set(synthetic([800, 1200, 2500], 160), end - 2048)
    return { t: start + end / SR, hz: 160, level: -17, leak: i < 6 } as Frame
  })
  const track = { samples, frames, start }
  assert.equal(fromTrack(track, 0, -50)?.frames.length, 10)
  assert.equal(fromTrack(track, 2.25, -50)?.frames.length, 8)
  assert.equal(fromTrack(track, 3.5, -50), undefined)
  assert.equal(fromTrack(track, 0, -10), undefined)
})
