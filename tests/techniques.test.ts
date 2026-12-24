import test from 'node:test'
import assert from 'node:assert/strict'
import { markVibrato } from '../src/audio/vibrato.ts'
import { LiveAnalysis } from '../src/audio/live.ts'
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
test('custom matches use the closest different label, regardless of repeated examples or ordering', () => {
  const f = voice()
  function example(label: string, distance: number) {
    const vector = features(f)
    vector[0] -= distance
    return { label, features: vector }
  }
  const same = [example('벨팅', 0.11), example('벨팅', 0.12)]
  assert.equal(detectTechniques(f, same).custom, undefined)
  for (const distance of [0.13, 0.18, 0.11]) {
    const examples = [example('클린', 0.21), ...same, example('트왱', distance)]
    const expected = distance === 0.18 ? '벨팅' : undefined
    assert.equal(detectTechniques(f, examples).custom, expected)
    assert.equal(detectTechniques(f, examples.reverse()).custom, expected)
  }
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

test('independent scores can corroborate a weak belt and breath together without vetoing a strong belt', () => {
  const f = voice()
  Object.assign(f, { ring: 0.24, center: 1600, vibrato: 5.5 })
  const ai = f.ai!
  ai.timbre = { belt: 0.96, breathy: 0.95 }
  assert.equal(fullLabel(f), '클린 · 트왱 · 브레시 · 비브라토')
  Object.assign(ai, { straight: 0.35, belt: 0.22, breathy: 0.26 })
  assert.equal(fullLabel(f), '클린 · 트왱 · 브레시 · 벨팅 · 비브라토')
  ai.timbre.belt = 0
  assert.equal(fullLabel(f), '클린 · 트왱 · 브레시 · 비브라토')
  Object.assign(ai, { belt: 0.56, straight: 0.1 })
  assert.equal(fullLabel(f), '클린 · 트왱 · 브레시 · 벨팅 · 비브라토')
  ai.rough = 0.99
  assert.equal(fullLabel(f), '언클린 · 트왱 · 벨팅 · 비브라토')
  f.harmonic = true
  assert.equal(fullLabel(f), '언클린 · 비브라토')
  f.hz = 0
  assert.equal(fullLabel(f), '언클린')
})

test('twang uses the middle band only with corroboration and rejects isolated vowel energy', () => {
  const f = voice()
  Object.assign(f, { ring: 0.07, midBand: 0.59, center: 1380 })
  assert.equal(fullLabel(f), '클린')
  Object.assign(f.ai!, { belt: 0.85, straight: 0.1, bright: 0.75 })
  assert.equal(fullLabel(f), '클린 · 트왱 · 벨팅')
  assert.match(describe(f), /1–2 kHz/)
  f.midBand = undefined
  assert.equal(fullLabel(f), '클린 · 벨팅')
  Object.assign(f, { ring: 0.27, air: 0.003, ai: voice().ai })
  assert.equal(fullLabel(f), '클린')
  f.air = 0.04
  assert.equal(fullLabel(f), '클린 · 트왱')
})

test('recorded vibrato can reach back inside a sustained note without crossing a break or changing pitches', () => {
  for (const stop of [{ hz: 0 }, { level: -60 }, { boundary: 'start' as const }, { t: 0.38 }]) {
    const frames = Array.from({ length: 73 }, (_, i) => {
      const t = i * 0.016
      return { ...voice(), t, hz: 220 * 2 ** ((0.56 * Math.sin(2 * Math.PI * 6.25 * t)) / 12) }
    })
    Object.assign(frames[20], stop)
    const pitches = frames.map((f) => f.hz)
    assert.equal(vibrato(frames.slice(0, 30), -55), undefined)
    markVibrato(frames, -55)
    assert.deepEqual(
      frames.map((f) => f.hz),
      pitches,
    )
    assert.ok(frames.slice(0, 20).every((f) => !f.vibrato))
    assert.ok(Math.abs(frames[29].vibrato! - 6.25) <= 0.25)
    frames.forEach((f) => {
      f.hz = 220
    })
    markVibrato(frames, -55)
    assert.ok(frames.every((f) => f.vibrato == null))
  }
})

test('repeated and irregular vibrato windows agree after an explicit phrase boundary', () => {
  const frames = Array.from({ length: 1200 }, (_, i): Frame => {
    const t = i * 0.016 + (i < 900 ? Math.sin(i * 0.253) * 0.001 : 0)
    return {
      ...voice(),
      t,
      hz: 220 * 2 ** ((0.6 * Math.sin(2 * Math.PI * 5.25 * t)) / 12),
      boundary: i === 900 ? 'start' : undefined,
    }
  })
  const tail = frames.slice(900).map((f) => ({ ...f }))
  markVibrato(frames, -55)
  markVibrato(tail, -55)
  assert.ok(tail.some((f) => f.vibrato === 5.25))
  assert.deepEqual(frames.slice(900), tail)
})

test('late live pitch corrections preserve timbre and live styles stop at rests and loop boundaries', () => {
  const workers: Worker[] = []
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  class MockWorker {
    constructor() {
      workers.push(this as unknown as Worker)
    }
    postMessage() {}
    terminate() {}
  }
  Object.defineProperty(globalThis, 'Worker', { value: MockWorker, configurable: true })
  try {
    const live = new LiveAnalysis(assert.fail, false)
    const frames: Frame[] = []
    const track = { start: 0, samples: new Float32Array(44100), frames }
    live.start(track, 1)
    const [preview, pitch, style] = workers
    const send = (worker: Worker, data: object) => worker.onmessage!(new MessageEvent('message', { data }))
    const add = (t: number, level: number) => {
      live.capture(Math.round(t * 44100), t, -55)
      send(preview, { run: 1, frame: { ...voice(), ai: undefined, t, level }, gate: -55 })
    }
    add(0.03, -10)
    add(0.06, -60)
    send(style, { ready: true })
    add(0.09, -10)
    const stale = { ...frames[2], hz: 240, confidence: 0.9 }
    send(style, { run: 1, end: 0.09, ai: voice().ai })
    send(pitch, { run: 1, refined: [stale] })
    assert.equal(frames[2].hz, 240)
    assert.deepEqual(frames[2].ai, voice().ai)
    assert.ok(frames.slice(0, 2).every((f) => !f.ai))
    // A spare request covers an unclassified attack before the rest.
    add(0.16, -10)
    const onset = { ...voice().ai!, belt: 0.87, straight: 0.04 }
    send(style, { run: 1, end: 0.155, ai: onset })
    assert.deepEqual(frames[0].ai, onset)
    assert.equal(frames[1].ai, undefined)
    add(0.18, -10)
    assert.deepEqual(frames.at(-1)?.ai, voice().ai)
    add(0.3, -10)
    add(0.32, -60)
    send(style, { run: 1, end: 0.3, ai: voice().ai })
    add(0.34, -10)
    assert.equal(frames.at(-1)?.ai, undefined)
    live.start(track, 2)
    send(style, { run: 1, end: 0.34, ai: voice().ai })
    assert.equal(frames.at(-1)?.ai, undefined)
    live.terminate()
  } finally {
    if (original) Object.defineProperty(globalThis, 'Worker', original)
    else Reflect.deleteProperty(globalThis, 'Worker')
  }
})

test('low resonance twang needs independent upper-band evidence and preserves a concurrent belt', () => {
  const f = voice()
  Object.assign(f, { midBand: 0.08, ring: 0.025, air: 0.008, center: 620, clarity: 0.98 })
  Object.assign(f.ai!, { bright: 0.74, breath: 0.33, belt: 0.02 })
  assert.equal(fullLabel(f), '클린 · 트왱')
  assert.match(describe(f), /1 kHz 아래/)
  for (const changes of [
    { midBand: undefined },
    { midBand: 0.002 },
    { air: 0.001 },
    { ring: 0.005 },
    { clarity: 0.88 },
    { harmonic: true },
    { ai: { ...f.ai!, breath: 0.7 } },
    { ai: { ...f.ai!, bright: 0.5 } },
    { ai: undefined },
  ]) {
    assert.ok(!detectTechniques({ ...f, ...changes }).labels.includes('트왱'))
  }
  f.vibrato = 5
  Object.assign(f.ai!, { belt: 0.85, straight: 0.08 })
  assert.equal(fullLabel(f), '클린 · 트왱 · 벨팅 · 비브라토')
  Object.assign(f.ai!, { belt: 0.36, straight: 0.38, timbre: { belt: 0.42, breathy: 0.05 } })
  assert.equal(fullLabel(f), '클린 · 트왱 · 벨팅 · 비브라토')
  f.ai!.straight = 0.55
  assert.equal(fullLabel(f), '클린 · 트왱 · 비브라토')
})

test('strong upper resonance can retain a supported belt under a roughness cue', () => {
  const f = voice()
  Object.assign(f, { ring: 0.31, center: 1500, clarity: 0.84, vibrato: 5.5 })
  const ai = {
    ...f.ai!,
    belt: 0.38,
    straight: 0.27,
    rough: 0.91,
    timbre: { belt: 0.79, breathy: 0.04 },
  }
  f.ai = ai
  assert.equal(fullLabel(f), '언클린 · 트왱 · 벨팅 · 비브라토')
  for (const changes of [
    { belt: 0.12 },
    { straight: 0.56 },
    { timbre: undefined },
    { timbre: { belt: 0.35, breathy: 0.1 } },
  ]) {
    assert.equal(fullLabel({ ...f, ai: { ...ai, ...changes } }), '언클린 · 트왱 · 비브라토')
  }
  f.clarity = 0.65
  assert.equal(fullLabel(f), '언클린 · 비브라토')
})

test('a breathy vowel can retain its timbre through pitch abstention without filling the pitch gap', () => {
  const f = voice()
  Object.assign(f, { hz: 0, confidence: 0.23, vibrato: 5.25 })
  const ai = { ...f.ai!, straight: 0.1, breathy: 0.78, breath: 0.72, timbre: { belt: 0.05, breathy: 0.9 } }
  f.ai = ai
  assert.equal(fullLabel(f), '브레시')
  assert.equal(f.hz, 0)
  for (const changes of [
    { harmonic: true },
    { clarity: 0.4 },
    { level: -70 },
    { ai: { ...ai, rough: 0.99 } },
    { ai: { ...ai, breathy: 0.5 } },
    { ai: { ...ai, breath: 0.4 } },
    { ai: { ...ai, timbre: undefined } },
    { ai: { ...ai, timbre: { belt: 0.1, breathy: 0.5 } } },
  ]) {
    assert.ok(!detectTechniques({ ...f, ...changes }).labels.includes('브레시'))
  }
})

test('file vibrato follows rate changes and short sustained notes without spilling across a pitch jump', () => {
  const run = (n: number, note: (t: number) => number) =>
    Array.from({ length: n }, (_, i) => {
      const t = i * 0.016
      return { ...voice(), t, hz: 220 * 2 ** (note(t) / 12) }
    })
  const sweep = run(125, (t) => 3 * t + 0.55 * Math.sin(2 * Math.PI * (4.5 + 0.5 * t) * t))
  markVibrato(sweep, -55)
  assert.ok(sweep.filter((f) => f.vibrato && Math.abs(f.vibrato - (4.5 + f.t)) < 0.75).length > 110)
  const short = run(60, (t) => (t < 0.48 ? 0 : 7 + 0.52 * Math.sin(2 * Math.PI * 6.25 * t)))
  markVibrato(short, -55)
  assert.ok(short.slice(0, 30).every((f) => !f.vibrato))
  assert.ok(short.slice(30).every((f) => f.vibrato && Math.abs(f.vibrato - 6.25) <= 0.25))
  for (const note of [
    (t: number) => 7 * t,
    (t: number) => 0.5 * Math.sin(2 * Math.PI * 3 * t),
    (t: number) => 0.5 * Math.sin(2 * Math.PI * 9 * t),
    (t: number) => Math.floor(t * 10) % 2,
    (t: number) => (t < 0.32 ? 0.5 * Math.sin(2 * Math.PI * 6 * t) : 7),
  ]) {
    const frames = run(75, note)
    markVibrato(frames, -55)
    assert.ok(frames.every((f) => f.vibrato == null))
  }
})
