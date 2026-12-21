import assert from 'node:assert/strict'
import test from 'node:test'
import { describe, detectTechniques, features, type AI, type Frame } from '../src/audio/core.ts'
import { frame, PitchState, refine } from '../src/audio/dsp.ts'
import { resonanceProfile, resonances } from '../src/audio/resonance.ts'
import { term } from '../src/i18n/index.ts'

const style: AI = {
  rough: 0.02,
  straight: 0.75,
  belt: 0.21,
  breathy: 0.04,
  bright: 0.58,
  breath: 0.35,
  vowel: '',
}
const hasTwang = (x: Frame) => detectTechniques(x).labels.includes('트왱')

// An impulse train through three known pole pairs. Discard the attack before
// checking the estimates. No recorded voices, learned scores or language data.
function vowel(f0: number, poles = [650, 1500, 3200]) {
  const data = new Float32Array(2048)
  for (let i = 0; i < data.length; i += 16000 / f0) data[Math.round(i)] = 1
  const r = Math.exp((-Math.PI * 120) / 16000)
  for (const hz of poles) {
    const a = 2 * r * Math.cos((2 * Math.PI * hz) / 16000)
    for (let i = 2; i < data.length; i++) data[i] += a * data[i - 1] - r * r * data[i - 2]
  }
  const tail = data.slice(1024)
  const peak = Math.max(...tail.map(Math.abs))
  return tail.map((y) => (y * 0.5) / peak)
}
function focused() {
  return vowel(200).map(
    (y, i) =>
      y +
      0.05 * Math.sin((2 * Math.PI * i * 3200) / 16000) +
      0.012 * Math.sin((2 * Math.PI * i * 4800) / 16000),
  )
}

test('weighted estimates track three resonances across pitches, tract lengths and gains', () => {
  for (const poles of [
    [650, 1500, 3200],
    [850, 1650, 2600],
  ]) {
    for (const f0 of [100, 160, 200, 250, 320]) {
      for (const gain of [1, 0.025]) {
        const peaks = resonances(vowel(f0, poles).map((v) => v * gain))
        assert.ok(peaks)
        for (const [i, hz] of [peaks.f1, peaks.f2, peaks.f3].entries()) {
          assert.ok(Math.abs(hz - poles[i]) < 80, `F${i + 1} at ${f0} Hz estimated ${hz} Hz`)
        }
      }
    }
  }
  assert.equal(resonances(new Float32Array(1024)), undefined)
})

test('every analysis timestamp has a fresh fit, including strong ringing, quiet input and silence', () => {
  const state = new PitchState()
  const strong = vowel(200, [360, 2600, 3350]).map(
    (y, i) => y + 0.035 * Math.sin((2 * Math.PI * i * 4800) / 16000),
  )
  const loud = frame(strong, 16000, 512, 0, -55, state)
  // These values previously bypassed resonance analysis.
  assert.ok(
    loud.center > 1050 && loud.ring > 0.16 && loud.air >= 0.005 && loud.air < 0.16 && loud.clarity > 0.74,
  )
  assert.equal(loud.resonance?.shape, 'upper')
  assert.match(describe({ ...loud, ai: { ...style, bright: 0.92 } }), /세 번째 공명/)
  const weak = vowel(200)
  const plain = frame(weak, 16000, 512, 0.016, -55, state)
  assert.ok(plain.ring < 0.01 && plain.air < 0.001)
  assert.deepEqual(plain.resonance, resonances(weak))
  assert.ok(plain.resonance && !plain.resonance.shape)
  const quiet = frame(
    weak.map((x) => x / 1000),
    16000,
    512,
    0.032,
    -55,
    state,
  )
  assert.ok(quiet.level < -55)
  assert.deepEqual(quiet.resonance, plain.resonance)
  assert.equal(quiet.hz, 0)
  assert.equal(hasTwang(quiet), false)
  assert.equal(state.resonance, undefined)
  const silence = frame(new Float32Array(1024), 16000, 512, 0.048, -55, state)
  assert.equal(silence.resonance, null)
  assert.equal(hasTwang(silence), false)
})

test('a supported compact profile adds twang without lyrics, changing the pitch or requiring a belt', () => {
  const pcm = focused()
  const f = frame(pcm, 16000, 512, 0.032, -55, new PitchState())
  assert.equal(f.resonance?.shape, 'compact')
  assert.ok(Math.abs(f.hz - 200) < 1)
  f.ai = style
  const bare = { ...f, resonance: undefined }
  assert.equal(hasTwang(bare), false)
  assert.ok(hasTwang(f))
  assert.deepEqual(features(f), features(bare))
  assert.match(describe(f), /공명 간격/)
  assert.match(
    describe(f, [], (s) => term(s, 'en')),
    /Formant/,
  )
  assert.match(
    describe(f, [], (s) => term(s, 'ja')),
    /共鳴/,
  )
  const combined = { ...f, ai: { ...style, vowel: 'i', belt: 0.92 }, vibrato: 5.4 }
  assert.deepEqual(detectTechniques(combined).labels, ['클린', '트왱', '벨팅', '비브라토'])
  for (const changes of [
    { hz: 0 },
    { hz: 480 },
    { hz: 600 },
    { harmonic: true },
    { confidence: 0.2 },
    { ai: undefined },
    { ai: { ...style, breath: 0.8 } },
    { ai: { ...style, bright: 0.2 } },
  ])
    assert.equal(hasTwang({ ...f, ...changes }), false)
  refine(f, 500, 0.95)
  assert.equal(hasTwang(f), false)
})

test('upper resonance support requires two distinct regions and a voiced, resolved pitch', () => {
  const p = { f1: 360, f2: 2500, f3: 3350, e1: 0.53, e2: 0.075, e3: 0.09, focus: 0.3 }
  const resonance = resonanceProfile(p, 0.18, 0.21)
  assert.equal(resonance?.shape, 'upper')
  for (const change of [{ e3: 0 }, { e2: 0 }, { f2: 1900 }, { f3: 3800 }])
    assert.equal(resonanceProfile({ ...p, ...change }, 0.18, 0.21), undefined)
  const f: Frame = {
    t: 0,
    level: -12,
    peak: -6,
    center: 1540,
    hz: 175,
    ring: 0.18,
    air: 0.21,
    clarity: 0.87,
    ai: { ...style, bright: 0.89 },
    resonance,
  }
  assert.match(describe(f), /세 번째 공명/)
  for (const changes of [{ resonance: undefined }, { hz: 260 }, { resonance: { ...resonance!, f2: 3250 } }])
    assert.equal(hasTwang({ ...f, ...changes }), false)
})

test('a secondary period supports only the matching pitch and survives correction without overwriting F0', () => {
  const f: Frame = {
    t: 1,
    level: -22,
    peak: -14,
    hz: 330,
    clarity: 0.65,
    ring: 0.21,
    air: 0.03,
    center: 1590,
    ai: style,
    alternatePeriod: { hz: 165, clarity: 0.93 },
  }
  assert.equal(hasTwang(f), false)
  refine(f, 165, 0.95)
  assert.ok(hasTwang(f))
  assert.equal(f.clarity, 0.65)
  assert.equal(f.hz, 165)
  assert.equal(hasTwang({ ...f, harmonic: true }), false)
  assert.equal(hasTwang({ ...f, air: 0.0005, ai: { ...style, bright: 0.99, belt: 0.02 } }), false)
})

test('power smoothing stops at pitch jumps, gaps, new takes, silence and independent streams', () => {
  const pcm = focused()
  const state = new PitchState()
  const probe = (t: number) => frame(pcm, 16000, 512, t, -55, state)
  const first = probe(1)
  assert.ok(state.resonance)
  const observed = { ...state.resonance }
  state.resonance.e1 = 0
  probe(1.016)
  assert.ok(state.resonance!.e1 < observed.e1)
  assert.deepEqual(frame(pcm, 16000, 512, 1, -55, new PitchState()), first)
  state.candidate = 400
  probe(1.032)
  assert.deepEqual(state.resonance, observed)
  state.resonance!.e1 = 0
  probe(1.2)
  assert.deepEqual(state.resonance, observed)
  state.resonance!.e1 = 0
  state.time = -Infinity
  probe(1.216)
  assert.deepEqual(state.resonance, observed)
  const silent = frame(new Float32Array(1024), 16000, 512, 1.232, -55, state)
  assert.equal(silent.resonance, null)
  assert.equal(state.resonance, undefined)
  assert.equal(hasTwang(silent), false)
})
