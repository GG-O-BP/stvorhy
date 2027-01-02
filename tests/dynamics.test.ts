import assert from 'node:assert/strict'
import test from 'node:test'
import { step, type Frame } from '../src/audio/core.ts'
import { dynamicsTrace } from '../src/audio/dynamics.ts'
import { pitchInk, pressure } from '../src/charts/dynamicsInk.ts'

const dynamicsDelta = (voice: Frame[], guide: Frame[], current: Frame) => {
  const level = dynamicsTrace(voice, guide, [current]).delta[0]
  return Number.isFinite(level) ? level : undefined
}

const frames = (count: number, offset = 0, dt = step): Frame[] =>
  Array.from({ length: count }, (_, i) => ({
    t: 17 + i * dt,
    hz: 330,
    clarity: 1,
    level: -24 + offset,
    peak: -4,
    air: 0,
    ring: 0,
    center: 0,
  }))

test('dynamics compare simultaneous expression, independent of pitch and fixed gain', () => {
  const guide = frames(500, 0, 0.01)
  const vocal = frames(280, -11)
  for (const f of [...guide, ...vocal]) f.level += 6 * Math.sin(f.t * 3)
  const current = vocal[240]
  for (const f of vocal) {
    f.hz = 392
    if (f.t > current.t || f.t < current.t - 3) f.level = -8
  }
  const gap = () => dynamicsDelta(vocal, guide, current)!
  assert.ok(Math.abs(gap()) < 0.15)
  for (const f of vocal.slice(233, 241)) f.level += 7
  assert.ok(Math.abs(gap() - 7) < 0.15)
  for (const f of vocal.slice(233, 241)) f.level -= 13
  assert.ok(Math.abs(gap() + 6) < 0.15)
})

test('the reference width follows the guide while microphone gain cancels out', () => {
  const guide = frames(200)
  const voice = frames(200, -15)
  for (let i = 100; i < 200; i++) {
    guide[i].level += 9
    voice[i].level += 9
  }
  const { delta, target } = dynamicsTrace(voice, guide, voice)
  assert.equal(target[90], -24)
  assert.equal(target[120], -15)
  assert.ok(Math.abs(delta[120]) < 1e-5)
  assert.ok(Number.isNaN(target[10]))
  for (const f of voice.slice(113, 121)) f.level -= 10
  const quieter = dynamicsTrace(voice, guide, voice)
  assert.equal(quieter.target[120], target[120])
  assert.equal(quieter.delta[120], -10)
})

test('the pitch cursor withholds comparison during rests, dropouts and unreliable input', () => {
  const guide = frames(150)
  const vocal = frames(150)
  const current = vocal[100]
  const gap = () => dynamicsDelta(vocal, guide, current)
  assert.equal(dynamicsDelta(vocal, guide, vocal[12]), undefined)
  assert.equal(dynamicsDelta(vocal, [], current), undefined)
  assert.equal(gap(), 0)
  for (const track of [guide, vocal]) {
    const f = track[100]
    for (const change of [
      { hz: 0 },
      { level: -95 },
      { level: NaN },
      { harmonic: true },
      { confidence: 0.1 },
      { leak: true },
    ]) {
      track[100] = { ...f, ...change }
      assert.equal(gap(), undefined)
    }
    track[100] = f
  }
  current.peak = 0
  assert.equal(gap(), undefined)
  current.peak = -4
  guide.splice(91, 9)
  assert.equal(gap(), undefined)
  assert.equal(dynamicsDelta(vocal, guide, vocal[109]), 0)
})

test('pressure is continuous, monotonic and still bounded for large level differences', () => {
  assert.equal(pressure(0), 1)
  assert.equal(pressure(-1), 1)
  for (let db = -40; db <= 40; db += 0.25) {
    const a = pressure(db)
    const b = pressure(db + 0.25)
    assert.ok(a > 0.3 && a < 1.7 && b >= a && b - a < 0.03)
  }
})

test('the light follows sustained pitch and relative volume together, and breaks on gaps', () => {
  const guide = frames(480)
  const voice = frames(480, -8)
  const trace = () => dynamicsTrace(voice, guide, voice).aligned
  const matched = trace()
  assert.equal(matched[12], 0)
  assert.ok(matched[95] > 40)
  assert.equal(matched.at(-1), 255)
  voice[100].hz *= 2 ** (38 / 1200)
  for (const f of voice.slice(150, 162)) f.level -= 6
  for (const f of voice.slice(200, 212)) f.level += 6
  guide[255].hz = 0
  voice[290].leak = true
  voice[330].confidence = 0.1
  const changed = trace()
  assert.deepEqual(changed.slice(0, 100), matched.slice(0, 100))
  assert.equal(changed[101], 1)
  for (const i of [100, 160, 210, 255, 290, 330]) assert.equal(changed[i], 0, String(i))
  assert.ok(changed[400] > 40)
})

test('pitch contrast follows absolute error, with a distinct ink for unmeasured frames', () => {
  assert.equal(pitchInk(0), pitchInk(15))
  assert.equal(pitchInk(-37.7), pitchInk(38))
  assert.notEqual(pitchInk(0), pitchInk(38))
  assert.notEqual(pitchInk(100), pitchInk(38))
  assert.equal(pitchInk(-1200), pitchInk(100))
  assert.equal(pitchInk(NaN), pitchInk(undefined))
  assert.notEqual(pitchInk(undefined), pitchInk(0))
})

test('a full pitch trace preserves differences when the cursor moves or the viewport changes', () => {
  const vocal = frames(700)
  const guide = frames(700)
  for (const [i, f] of vocal.entries()) {
    f.level += 5 * Math.sin(f.t * 4) + (i < 420 ? 0 : -3)
    if (i >= 310 && i < 323) f.hz = 0
  }
  const all = dynamicsTrace(vocal, guide, vocal).delta
  const zoom = dynamicsTrace(vocal, guide, vocal.slice(250, 490)).delta
  for (let i = 0; i < zoom.length; i++) {
    const a = zoom[i],
      b = all[i + 250]
    assert.ok((Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) < 1e-5)
  }
  assert.ok(zoom.some((d) => d > 3) && zoom.some((d) => d < -3) && zoom.some((d) => Math.abs(d) < 1))
  assert.ok(Number.isNaN(all[315]))
  assert.ok(Number.isNaN(all[324]))
  assert.deepEqual(all.slice(0, 412), dynamicsTrace(vocal.slice(0, 412), guide, vocal.slice(0, 412)).delta)
})
