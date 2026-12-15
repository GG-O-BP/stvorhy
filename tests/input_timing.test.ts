import test from 'node:test'
import assert from 'node:assert/strict'
import { SR } from '../src/audio/core.ts'
import { audioPorts } from '../src/audio/routes.ts'
import { measureDelay, probe } from '../src/coach/calibration.ts'
import { PairCheck, RelativeTiming } from '../src/coach/inputPair.ts'

function noise(n: number, amp = 1) {
  let seed = 71
  return Float32Array.from(
    { length: n },
    () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * amp,
  )
}
const signal = probe().backing!
function returns(delay: number, prior = 0, echo = 0, jitter = 0) {
  const samples = noise(signal.length, 0.001)
  for (let i = 0; i < signal.length; i++) {
    if (!signal[i]) continue
    const late = i > SR * 3 ? jitter : 0
    const j = i + Math.round(((delay - prior + late) * SR) / 1000)
    samples[j] -= 0.25 * signal[i]
    if (echo) samples[j + Math.round((echo * SR) / 1000)] += signal[i]
  }
  return measureDelay(samples, prior)
}

test('first arrival survives a louder opposite-polarity reflection and previous offset', () => {
  for (const lag of [5, 10, 20, 32, 50]) {
    const report = returns(80, 25, lag)
    assert.equal(report.delay, 80)
    assert.ok(report.attempts.every((v) => v.later != null && Math.abs(v.later - 80 - lag) < 0.1))
  }
  for (const first of [-200, 0, 317, 600])
    for (const prior of [-200, 0, 600]) assert.equal(returns(first, prior).delay, first)
})

test('do not suggest a delay from saturation, a missing path, shifting returns or noise', () => {
  assert.equal(
    measureDelay(
      signal.map((v) => Math.min(1, Math.max(-1, v * 10))),
      0,
    ).reason,
    'clipped',
  )
  assert.equal(returns(113, 0, 32, 18).reason, 'unstable')
  assert.equal(returns(605).reason, 'outside')
  assert.equal(measureDelay(noise(signal.length), 0).reason, 'missing')
  const x = signal.slice()
  x.fill(0, SR * 2, SR * 2.2)
  const partial = measureDelay(x, 0)
  assert.equal(partial.delay, undefined)
  assert.deepEqual(
    partial.attempts.map((a) => a.lag),
    [0, undefined, 0],
  )
})

test('ignore camera changes and non-default enumeration order, detect a new default audio group', () => {
  const mic = { kind: 'audioinput', deviceId: 'A', groupId: 'in' } as const
  const out = { kind: 'audiooutput', deviceId: 'default', groupId: 'out' } as const
  const b = { ...mic, deviceId: 'B' },
    c = { ...mic, deviceId: 'C' }
  const snapshot = audioPorts([mic, b, c, out])
  assert.equal(snapshot, audioPorts([out, mic, c, b, { ...mic, kind: 'videoinput' }]))
  assert.notEqual(snapshot, audioPorts([mic, b, c, { ...out, groupId: 'headphones' }]))
  assert.notEqual(snapshot, audioPorts([c, mic, b, out]))
})

test('delayed, inverted, gain-scaled copies and relative lag sign at three sample rates', () => {
  for (const rate of [44100, 48000, 96000]) {
    const size = rate > 56000 ? 8192 : 4096
    const a = noise(size),
      checker = new PairCheck(size, rate)
    for (const ms of [-30, -13, 0, 22, 34]) {
      const offset = Math.round((ms * rate) / 1000)
      const b = Float32Array.from(a, (_, i) => 0.04 - (a[i - offset] ?? 0) * 0.09)
      const r = checker.inspect(a, b, -55, 20)
      assert.ok(r.held)
      assert.ok(r.lag != null && Math.abs(r.lag - ms) < 0.02)
    }
    const sine = (hz: number) =>
      Float32Array.from({ length: size }, (_, i) => Math.sin((i * 2 * Math.PI * hz) / rate))
    const tone = sine(220),
      octave = sine(440)
    assert.equal(checker.inspect(tone, tone, -55, 0).lag, undefined)
    for (let n = 0; n < 3; n++) checker.inspect(tone, octave, -55, 0)
    assert.deepEqual(checker.inspect(tone, octave, -55, 0), { held: false, lag: undefined })
    const silence = new Float32Array(size)
    assert.deepEqual(checker.inspect(silence, silence, -55, 0), { held: false, lag: undefined })
  }
})

test('relative timing requires distinct observations, tolerates a single glitch and flags unstable paths', () => {
  const stable = new RelativeTiming(),
    unstable = new RelativeTiming()
  for (let n = 0; n <= 20; n++) {
    const t = n * 0.5
    stable.add(t, n === 7 ? 19 : 4 + 0.1 * t)
    stable.add(t + 0.1, 20)
    unstable.add(t, n % 2 ? 5 : 0)
    if (t < 5) assert.equal(stable.readout.change, undefined)
  }
  assert.equal(stable.readout.count, 21)
  assert.ok(Math.abs(stable.readout.change! - 1) < 0.01)
  assert.equal(unstable.readout.unstable, true)
  assert.equal(unstable.readout.change, undefined)
})
