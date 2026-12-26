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
