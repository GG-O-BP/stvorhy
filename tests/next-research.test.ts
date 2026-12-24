import test from 'node:test'
import assert from 'node:assert/strict'
import { createNgan } from '@wrinh/ngan'
import { createPraatWasm } from 'praat-wasm'
import { SR } from '../src/audio/core.ts'
import { tones, track, song, take, conditions } from './next-fixtures.ts'
import { source, synth } from '../src/coach/acoustics.ts'
import { parseGrid, formatGrid, type Tier, type Grid } from '../src/coach/textgrid.ts'
import { columns } from '../src/coach/next/instruments.ts'
import {
  benchmark,
  matchPitch,
  references,
  probes,
  octaveCandidates,
  pitchCsv,
  analyzePcm,
} from '../src/coach/next/detection.ts'
import {
  formatDifference,
  pulseStats,
  compareReports,
  agreement,
  variantFormants,
} from '../src/coach/next/comparison.ts'
import {
  cellsOf,
  groupCells,
  spread,
  heatmap,
  virtual,
  combineTiers,
  songTiers,
  gridSubset,
} from '../src/coach/next/layers.ts'
test('N063 equal intervals of silence and pitch with one planted octave mistake. Skip unknown', () => {
  const truth = references('time_s,hz\n0,0\n0.016,0\n0.032,220\n0.048,220\n0.064,')
  const fs = tones([57], 2, 5)
  fs[0].hz = 0
  fs[3].hz = 440
  assert.deepEqual(benchmark(truth, fs), {
    quiet: 2,
    sung: 2,
    hit: 1,
    octave: 1,
    falseVoiced: 1,
    missing: 0,
    other: 0,
    unknown: 1,
  })
  const rows = probes()
  assert.equal(rows.length, 6)
  assert.equal(rows[0].counts.quiet, rows[1].counts.sung)
  assert.ok(rows[2].counts.octave > 0)
  assert.ok(rows[1].counts.hit > 50)
  assert.throws(() => references('t,hz\n0,99\n0,123'))
})
test('N063 blank TSV reference at the end is unknown, zero is verified quiet', () => {
  const ref = references('time_s\thz\n0\t0\n0.016\t')
  assert.equal(ref[1].hz, undefined)
  const r = benchmark(ref, [])
  assert.equal(r.unknown, 1)
  assert.equal(r.quiet, 1)
  assert.equal(r.missing, 0)
})
test('N064 chroma agreement never passes an octave. Candidate leaves both source signals untouched', () => {
  const m = matchPitch(220, 440)
  assert.ok(!m.same && m.chroma && m.octave)
  const a = track(tones([69])),
    b = track(tones([57]))
  assert.equal(octaveCandidates(a, b, [0, 1.5]).length, 1)
  assert.equal(a.frames[0].hz, 440)
  assert.equal(b.frames[0].hz, 220)
})
test('N065 export retains clock, missing confidence, masked samples and real gaps', () => {
  const v = track(tones([60]))
  v.frames = v.frames.filter((x) => x.t < 0.9 || x.t > 1.1)
  v.engine = 'test'
  const csv = pitchCsv(v, [0.4, 1.4], [{ action: '제외', range: [0.5, 0.7], value: 0 }])
  const rows = csv
    .split('\r\n')
    .slice(1, -1)
    .map((x) => columns(x, ','))
  assert.equal(+rows[0][0], 0.4)
  assert.equal(+rows[0][4], 0)
  const muted = rows.filter((x) => x[14] === 'excluded')
  assert.ok(
    muted.length >= 12 &&
      muted.every((x) => x[12] === '' && x[10] === '' && +x[8] > 0 && x[15].includes('제외')),
  )
  const gap = rows.find((x) => x[14] === 'gap')!
  assert.ok(+gap[16] - Number(gap[3]) > 0.18 && gap[8] === '')
})
test('N065 rechecked hold and immutable first detector identity survive later edits', () => {
  const v = track(tones([60]))
  v.engine = 'offline'
  v.originalEngine = 'first'
  v.originalFrames = v.frames.map((f) => ({ ...f, confidence: 0.8, hz: 220 }))
  const rows = pitchCsv(
    v,
    [0, 2],
    [
      { action: '보류', range: [0, 1], value: 0 },
      { action: '확인', range: [0, 0.5], value: 0 },
    ],
  )
    .trim()
    .split('\r\n')
    .map((x) => columns(x, ','))
  assert.ok(rows.every((row) => row.length === rows[0].length))
  assert.deepEqual(rows[1].slice(17, 21), [String(SR), 'first', '0', '0.8'])
  assert.ok(+rows[1][12] > 250)
  assert.equal(rows[51][14], 'held')
  assert.equal(rows[51][12], '')
  assert.equal(rows.at(-1)?.[14], 'gap')
})
import { steadyWindow, frameHold, available, pcm } from '../src/coach/tools/research.ts'
test('N066 E07 screen only the requested time span and distinguish gaps, noise bleed and out-of-range pitch', () => {
  const v = track(tones([72, 57, 55]))
  assert.equal(frameHold(SR, v.frames.slice(0, 62)), 'pitch')
  assert.equal(frameHold(SR, v.frames.slice(100, 162)), undefined)
  assert.equal(frameHold(SR, v.frames.slice(80, 142)), 'gap')
  const stable = steadyWindow(v.frames, [0, 4.6])
  assert.deepEqual(stable, [2, 3])
  assert.equal(steadyWindow(v.frames, [0.1, 2.99]), undefined)
  v.frames[139].leak = true
  assert.equal(frameHold(SR, v.frames.slice(100, 162)), 'bleed')
  assert.equal(steadyWindow(v.frames, [2, 3.6]), undefined)
  v.start = 3.33
  v.samples.fill(0.5)
  const r = available(v, [2, 4.33])
  assert.deepEqual(r, [3.33, 4.33])
  const x = pcm(v, r)
  assert.equal(x.length, SR)
  assert.ok(x[0] === 0.5 && x.at(-1) === 0.5)
  x[0] = 0
  assert.equal(v.samples[0], 0.5)
})

test('N066 same PCM and fixed margins in two engines. Unstable input retained separately', async () => {
  const e = await createNgan(),
    p = await createPraatWasm()
  try {
    const x = synth({ ...source, pitch: 119, width: 0, f1: 600, f2: 1150, tilt: 5 }).slice(0.2 * SR, 1.7 * SR)
    const f = analyzePcm(x)
    const report = compareReports(e, p, x, f)
    assert.equal(formatDifference(report.shimmer), '+0.04031 %p')
    assert.equal(formatDifference(report.jitter), '+4.2e-7 %p')
    assert.equal(formatDifference(undefined), '—')
    assert.ok(report.pass && report.methodB.pulses > 150 && report.methodA.pulses > 150)
    const held = compareReports(
      e,
      p,
      x,
      f.map((v) => ({ ...v, vibrato: 6 })),
    )
    assert.equal(held.pass, undefined)
    assert.equal(held.reason, 'modulation')
    assert.ok(held.methodA.held && !held.methodB.held)
    assert.equal(pulseStats([0, 0.005, 0.01, 0.02]).excluded, 1)
  } finally {
    p.destroy()
  }
})
test('N067 six short Burg settings, no single result when settings diverge or F0 is high', async () => {
  const rows = variantFormants(await createNgan(), synth(source), 5500, 20)
  assert.equal(rows.length, 6)
  assert.ok(rows.every((x) => x.points.length > 2))
  const points = [330, 420, 500, 720].map((f1) => ({ t: 0.03, f1, f2: 1600 }))
  assert.equal(agreement(points, tones([55])[0])?.f1, undefined)
  const same = points.map((x) => ({ ...x, f1: 450 }))
  assert.equal(agreement(same, tones([84])[0])?.f1, undefined)
  assert.equal(agreement(same, tones([55])[0])?.f1, 450)
})
test('N068 voice range cells preserve underlying vowel. Single sample, leakage and other mic', () => {
  const s = song([60])
  s.lyrics = { language: 'ja', cues: [{ t: 0, text: 'あ' }] }
  const bad = song([60])
  bad.student!.frames[30].leak = true
  const v = take('main')
  const data = cellsOf(v, [
    { take: v, song: s },
    { take: take('other', { ...conditions(), device: 'other' }), song: s },
    { take: take('bad'), song: bad },
  ])
  assert.equal(data.length, 1)
  assert.equal(groupCells(data)[0].items[0].vowel, 'あ')
  assert.equal(spread([0.52]).length, 1)
  assert.equal(spread([0.52, 0.74]).length, 3)
})
test('N069 narrow and wide windows share the same selection and column clock', () => {
  const t = track(tones([60]))
  t.samples[Math.round(0.5 * SR)] = 1
  const a = heatmap(t, [0.4, 0.6], 512, 8000, 100, 50),
    b = heatmap(t, [0.4, 0.6], 8192, 4000, 100, 50)
  assert.equal(a.dt, b.dt)
  assert.ok(a.bin > b.bin && a.window < b.window)
  const peak = (h: typeof a) =>
    Array.from({ length: 100 }, (_, i) => h.data[4 * i + 1]).reduce(
      (i, _, j) => (h.data[4 * i + 1] >= h.data[4 * j + 1] ? i : j),
      0,
    )
  assert.ok(Math.abs(peak(a) - peak(b)) < 5)
})
test('N070 vary resonances independently of the source fundamental', () => {
  const a = virtual(170, 330, 2300),
    b = virtual(170, 760, 1200)
  assert.notDeepEqual(a.slice(15000, 15100), b.slice(15000, 15100))
  const corr = (x: Float32Array, lag: number) =>
    x.slice(10000, 14000).reduce((sum, v, i) => sum + v * x[10000 + i + lag], 0)
  for (const x of [a, b]) assert.ok(corr(x, Math.round(SR / 170)) > 0.99 * corr(x, 0))
})
test('N071 preserve conflicts and omit unchecked private tier after TextGrid round trip', () => {
  const tier = (name: string, text: string): Tier => ({
    name,
    domain: [0, 3],
    kind: 'IntervalTier',
    items: [{ a: 1, b: 2, text }],
  })
  const grid: Grid = { domain: [0, 3], tiers: [tier('mark', 'A'), tier('private', 'hidden')] }
  const merged = combineTiers(grid, [tier('mark', 'B'), tier('mark', 'A')])
  assert.equal(merged.duplicates, 1)
  assert.equal(merged.conflicts, 1)
  const file = formatGrid(gridSubset(merged.grid, [0, 2]))
  assert.ok(!file.includes('hidden') && !file.includes('private'))
  assert.deepEqual(
    parseGrid(new TextEncoder().encode(file)).tiers.flatMap((t) =>
      t.items.map((i) => i.text).filter(Boolean),
    ),
    ['A', 'B'],
  )
  const s = song([60, 62])
  s.lyrics = { language: 'ja', cues: [{ t: 0, text: 'あ', breath: 'A' }] }
  assert.equal(songTiers(s, []).length, 3)
})

test('N068 different profiles, unknown input, noise floor and saturation never inflate a cell', () => {
  const sample = song([58]),
    clipped = song([58])
  clipped.student!.frames[7].peak = 0
  const v = take('this'),
    intake = conditions()
  const data = cellsOf(v, [
    { take: v, song: sample },
    { take: { ...take('other'), profile: 'elsewhere' }, song: sample },
    { take: take('hot'), song: clipped },
    { take: take('loud', { ...intake, input: { noise: -29 } }), song: sample },
  ])
  assert.deepEqual(
    data.map((x) => x.take.id),
    ['this'],
  )
  const a = take('a', { ...intake, device: 'file' }),
    b = take('b', { ...intake, device: 'file' })
  assert.equal(
    cellsOf(a, [
      { take: a, song: sample },
      { take: b, song: sample },
    ]).length,
    1,
  )
})
test('N071 explicitly accepted gestures follow tempo. Rejections and other performances stay private', () => {
  const model = song([60, 63])
  const v = take('this')
  const e = {
    tool: 'N043',
    id: 'e',
    source: model.uid,
    key: 0,
    take: v.id,
    tempo: 1,
    range: [0, 1] as [number, number],
    tag: '×',
    text: 'rejected',
    at: 1,
  }
  const a = songTiers(
    model,
    [
      e,
      { ...e, tool: 'E03', tag: '?' },
      { ...e, tool: 'E03', tag: '+', take: 'another' },
      { ...e, tool: 'E03', tag: '+', text: 'label', author: 'teacher' },
      { ...e, tool: 'N050', tag: '♫', text: 'named', author: 'self' },
    ],
    v,
    { ...conditions().criteria!, rangeTempo: 0.5, expression: [{ type: 'rise', range: [1, 2] }] },
  )
  assert.deepEqual(
    a.filter((t) => t.name.startsWith('Technique')).map((t) => [t.name, t.items]),
    [
      ['Technique', [{ a: 0.5, b: 1, text: 'rise' }]],
      ['Technique / teacher', [{ a: 0, b: 1, text: 'label' }]],
      ['Technique / self', [{ a: 0, b: 1, text: 'named' }]],
    ],
  )
  assert.equal(JSON.stringify(a).includes('rejected'), false)
})
