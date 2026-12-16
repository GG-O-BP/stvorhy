import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describe,
  detectTechniques,
  features,
  fullLabel,
  label,
  techniques,
  vibrato,
  type Frame,
  type Technique,
} from '../src/audio/core.ts'

function voice(): Frame {
  return {
    t: 0,
    hz: 220,
    level: -18,
    peak: -7,
    clarity: 0.92,
    ring: 0.03,
    air: 0.02,
    center: 850,
    ai: { rough: 0.05, bright: 0.5, breath: 0.3, straight: 0.91, belt: 0.02, breathy: 0.03, vowel: '아' },
  }
}

test('all 48 combinations of base quality and four concurrent cues survive the readout', () => {
  for (const base of ['클린', '언클린', undefined] as const) {
    for (let mask = 0; mask < 16; mask++) {
      const f = voice(),
        ai = f.ai!
      ai.rough = base === '클린' ? 0.02 : base === '언클린' ? 0.98 : 0.6
      const expected: Technique[] = base ? [base] : []
      if (mask & 1) {
        f.ring = 0.28
        f.center = 1500
        expected.push('트왱')
      }
      if (mask & 2) expected.push('브레시')
      if (mask & 4) expected.push('벨팅')
      if (mask & 6) {
        ai.straight = 0.08
        ai.bright = 0.82
        ai.breath = 0.68
        ai.breathy = mask & 2 ? (mask & 4 ? 0.44 : 0.86) : 0.02
        ai.belt = mask & 4 ? (mask & 2 ? 0.44 : 0.86) : 0.02
      }
      if (mask & 8) {
        f.vibrato = 5.5
        expected.push('비브라토')
      }
      assert.deepEqual(detectTechniques(f).labels, expected)
      assert.equal(fullLabel(f), expected.join(' · ') || '불확실')
      assert.equal(describe(f).includes('undefined'), false)
    }
  }
})

test('twang does not displace a belt, with or without vibrato or a custom match', () => {
  const f = voice()
  f.ring = 0.25
  f.center = 1082
  Object.assign(f.ai!, { belt: 0.99, straight: 0.005, breathy: 0.001 })
  assert.equal(fullLabel(f), '클린 · 트왱 · 벨팅')
  f.vibrato = 5.25
  assert.equal(fullLabel(f), '클린 · 트왱 · 벨팅 · 비브라토')
  const examples = [
    { label: '트왱', features: features(f) },
    { label: '브레시', features: features(voice()) },
  ]
  assert.equal(label(f, examples), '트왱 · 맞춤')
  assert.equal(fullLabel(f, examples), '클린 · 트왱(맞춤) · 벨팅 · 비브라토')
  examples[0].label = '언클린'
  assert.equal(fullLabel(f, examples), '언클린(맞춤) · 트왱 · 벨팅 · 비브라토')
  examples[1].features = features(f)
  assert.deepEqual(detectTechniques(f, examples), detectTechniques(f))
})

test('borderline or unvoiced frames need corroboration, silence has no labels', () => {
  const f = voice()
  const ai = f.ai!
  Object.assign(ai, { belt: 0.44, breathy: 0.4, straight: 0.1 })
  assert.equal(fullLabel(f), '클린')
  Object.assign(ai, { belt: 0.04, breathy: 0.4, straight: 0.49, breath: 0.7 })
  assert.equal(fullLabel(f), '클린 · 브레시')
  Object.assign(f, { center: 1450, ring: 0.19, air: 0.18 })
  ai.bright = 0.98
  assert.ok(!detectTechniques(f).labels.includes('트왱'))
  ai.breath = 0.3
  assert.equal(fullLabel(f), '클린 · 트왱')
  f.hz = 0
  f.vibrato = 5
  assert.equal(fullLabel(f), '불확실')
  ai.rough = 0.99
  assert.equal(fullLabel(f), '언클린')
  f.level = -70
  assert.equal(fullLabel(f), '—')
  assert.equal(fullLabel(), '—')
  assert.equal(fullLabel({ ...voice(), ai: undefined }), '클린')
  assert.equal(techniques.length, 6)
})

test('vibrato follows a moving pitch at live and file cadences and resets at gaps', () => {
  for (const step of [0.016, 1024 / 44100]) {
    const run = (note: (t: number) => number) =>
      Array.from({ length: 64 }, (_, i) => {
        const t = i * step
        return { ...voice(), t, hz: 220 * 2 ** (note(t) / 12) }
      })
    const wave = (t: number, hz: number) => 0.5 * Math.sin(2 * Math.PI * hz * t)
    for (const rate of [4.25, 5.5, 7.5]) {
      const frames = run((t) => 7 * t + wave(t, rate))
      assert.ok(Math.abs(vibrato(frames)! - rate) <= 0.25)
      frames.at(-7)!.boundary = 'start'
      assert.equal(vibrato(frames), undefined)
      frames.at(-7)!.boundary = undefined
      frames.at(-7)!.hz = 0
      assert.equal(vibrato(frames), undefined)
    }
    for (const note of [
      () => 0,
      (t: number) => 8 * t,
      (t: number) => wave(t, 3),
      (t: number) => wave(t, 9),
      (t: number) => Math.floor(t * 10) % 2,
      (t: number) => (t > 0.75 ? 12 : 0),
    ]) {
      assert.equal(vibrato(run(note)), undefined)
    }
  }
})
