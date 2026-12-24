import test from 'node:test'
import assert from 'node:assert/strict'
import { SR } from '../src/audio/core.ts'
import { tones, track, song, conditions, take } from './next-fixtures.ts'
import type { LogItem } from '../src/coach/tools/log.ts'
import {
  setupDescription,
  readSetup,
  exerciseMode,
  compareWarmup,
  reflectPhrase,
  revisitCells,
  cellQuality,
  doubleScale,
  directionRows,
  directionWindow,
  activities,
  breathEdges,
} from '../src/coach/next/warmup.ts'
import {
  clock,
  readSensors,
  sensorLayer,
  plotRange,
  assignChannel,
  annotated,
  channelScale,
  pairChannels,
  waveform,
  drops,
} from '../src/coach/next/instruments.ts'
const entry = (x: Partial<LogItem>) => x as LogItem
test('N053 free setup, tube conditions and no equipment fallback', () => {
  const v = { kind: 'tube', length: '14', diameter: '4', water: false, position: '', name: 'X' }
  assert.notEqual(setupDescription(v), setupDescription({ ...v, water: true }))
  assert.notEqual(setupDescription(v), setupDescription({ ...v, diameter: '6' }))
  assert.deepEqual(readSetup('tube', JSON.stringify(v)), v)
  assert.equal(readSetup('mask', JSON.stringify(v)).diameter, '')
  assert.equal(readSetup('tube', '{').name, '')
  assert.equal(exerciseMode('hum', 'sing'), 'voice')
})
test('N054 bubble noise is observation only. No mic in timer. Recheck after removal', () => {
  assert.equal(exerciseMode('mask', 'compare'), 'voice')
  assert.equal(exerciseMode('mask', 'observe'), 'observe')
  assert.equal(exerciseMode('tube', 'observe'), 'observe')
  assert.equal(exerciseMode('tube', 'timer'), 'timer')
})
test('N055 pair checks onset, range and distance before comparing preference', () => {
  const before = take('a', { ...conditions(), input: { distance: 23 } }),
    after = take('b', { ...conditions(), input: { distance: 13 } })
  const a = track(tones([60])),
    b = track(tones([62]))
  assert.deepEqual(compareWarmup(before, before, a, a), [])
  assert.deepEqual(compareWarmup(before, after, a, b), ['input', 'first'])
  assert.ok(compareWarmup(before, take(), a, a).includes('distance?'))
})
test('N056 start lowered to respect comfort, skip unplayable jumps, source unchanged', () => {
  const s = song([60, 65, 67])
  s.lyrics = {
    language: 'ja',
    cues: [
      { t: 0, text: 'あ' },
      { t: 2, text: 'い' },
      { t: 4, text: 'う' },
    ],
  }
  const phrase = reflectPhrase(s, [0, 6], [52, 60], 59)!
  assert.deepEqual(
    phrase.tones.map((v) => v.note),
    [53, 58, 60],
  )
  assert.deepEqual(
    phrase.tones.map((v) => v.text),
    ['あ', 'い', 'う'],
  )
  assert.equal(reflectPhrase(s, [0, 6], [52, 56], 56), undefined)
  assert.equal(s.lyrics.cues[0].t, 0)
  assert.equal(s.guide?.frames[0].hz, tones([60])[0].hz)
})
test('N057 poor signals, exclusions, pending and attempts are different', () => {
  const logs = ['failed', 'skip', 'measured'].map((text, i) =>
    entry({ tool: 'N057', value: 60 + i, tag: 'あ', text, values: [+(i === 2), 0, 3] }),
  )
  logs.push(entry({ tool: 'N057', tag: 'try', text: 'あ', values: [59, 58, 62] }))
  assert.deepEqual(
    revisitCells([58, 62], 'あ', logs).map((x) => x.state),
    ['empty', 'pending', 'failed', 'skip', 'thin'],
  )
  assert.ok(revisitCells([58, 62], 'お', logs).every((x) => x.state === 'empty'))
  assert.equal(cellQuality(tones([60]).slice(0, 15), [0, 2], 60, 440).confident, false)
  assert.equal(cellQuality(tones([61]), [0, 1.5], 60, 440).hit, false)
  assert.equal(
    cellQuality(
      tones([60]).map((x) => ({ ...x, peak: 0 })),
      [0, 1.5],
      60,
      440,
    ).hit,
    undefined,
  )
})
test('N058 separate ascending and descending shifts for identical vowel and tempo', () => {
  assert.deepEqual(
    doubleScale([60, 62], 90, 'う').map((t) => t.note),
    [60, 61, 62, 62, 61, 60],
  )
  assert.deepEqual(directionWindow([60, 62], 120, [0, 4], false), [0, 2])
  assert.deepEqual(directionWindow([60, 62], 120, [0, 4], true), [2, 4])
  const x = directionRows(
    ['up', 'down', 'up'].map((tag, i) =>
      entry({ tag, value: i === 2 ? 80 : 90, text: 'う', values: [60 + i, 62 + i] }),
    ),
    'う',
    90,
  )
  assert.deepEqual(
    x.map((s) => s.rows.map((v) => v.values)),
    [[[60, 62]], [[61, 63]]],
  )
})
test('N059 overlapping recordings and lessons count once. Blank day has no minutes', () => {
  const m = 60000,
    z = 20 * m
  const logs = [entry({ tool: 'N059', values: [0, z] })]
  const takes = [{ ...take(), seconds: 480, created: 10 * m }]
  assert.deepEqual(activities(logs, takes, [0, z]), { input: z, recorded: 8 * m, total: z, overlap: 8 * m })
  assert.equal(activities(logs, takes, [z, 2 * z]).total, 0)
  assert.equal(activities(logs, takes, [4 * m, 10 * m]).overlap, 6 * m)
  assert.equal(
    activities(
      [],
      takes.map((t) => ({ ...t, conditions: { ...t.conditions!, device: 'file' } })),
      [0, z],
    ).recorded,
    0,
  )
})
test('N060 a voicing gap does not prove a breath. Only observed vowel times are compared', () => {
  const s = song([60, 60]),
    v = s.student!
  s.lyrics = {
    language: 'ja',
    cues: [
      { t: 0, text: 'あ', marks: [1] },
      { t: 2, text: 'い', breath: '✓' },
    ],
  }
  assert.equal(breathEdges(s, v, [0, 4])[0].previous, undefined)
  v.diction = [
    { vowel: 1.3, evidence: 0.8, phones: 'a' },
    { vowel: 2.2, evidence: 0.9, phones: 'i' },
  ]
  const edge = breathEdges(s, v, [0, 4])[0]
  assert.equal(edge.short, true)
  assert.ok(Math.abs(edge.previous! - 0.3) < 0.001)
  assert.equal(edge.next, 2.2)
  assert.equal(edge.silence, undefined)
  const gap = tones([60], 2, 25).map((f, i) => ({
    ...f,
    hz: 0,
    t: 1.6 + i * 0.016,
    level: i < 4 ? -45 : -74,
  }))
  v.frames.splice(100, 0, ...gap)
  assert.ok(Math.abs(breathEdges(s, v, [0, 4])[0].silence! - 0.336) < 0.001)
  const shifted = breathEdges(
    s,
    v,
    [0, 4],
    [
      { t: 0, text: 'あ' },
      { t: 2.1, text: 'い' },
    ],
  )[0]
  assert.equal(shifted.previous, undefined)
  assert.equal(shifted.next, undefined)
})
test('N061 independent sensor clock, missing intervals and period in milliseconds', () => {
  const m = readSensors('time_ms,belt[V]\n0,1\n10,2\n20,\n30,2\n60,3')
  assert.equal(m.period, 0.01)
  assert.equal(m.missing[0].length, 2)
  const c = clock([0, 0.06], [0.3, 0.42])!
  assert.equal(c.audio(0.06), 0.42)
  assert.ok(sensorLayer(m, 0, c, [0.29, 0.43]).some((x) => Number.isNaN(x.y)))
  assert.equal(clock([1, 0], [0, 1]), undefined)
  assert.throws(() => readSensors('t,ch\n0,1\n0,2'))
})
test('N061 preserve a final blank TSV field, a very short impulse and subunit signals', () => {
  const t = readSensors('time_ms\tbelt[V]\n0\t1\n10\t\n')
  assert.equal(t.missing[0].length, 1)
  assert.ok(Number.isNaN(t.data[0][1]))
  const data = readSensors(
    't,low\n' +
      Array.from(
        { length: 22000 },
        (_, i) => i + ',' + (i === 1919 ? -0.0001 : i === 1920 ? 0.0002 : 0),
      ).join('\n'),
  )
  const trace = sensorLayer(data, 0, clock([0, 21999], [0, 1])!, [0, 1])
  assert.deepEqual(plotRange(trace), [-0.0001, 0.0002])
  assert.ok(trace.length < 1420)
  assert.ok(trace.every((p, i) => !i || p.t > trace[i - 1].t))
})
test('N062 channels can swap, uncalibrated units are suppressed in annotation', () => {
  const m = readSensors('time_s,"A,B [Pa]",C\n0,1,2\n1,2,3\n2,3,4')
  assert.equal(channelScale(m.channels[0]), undefined)
  Object.assign(m.channels[0], { role: 'nasal', zero: '1', gain: '2' })
  m.channels[1].role = 'oral'
  assert.deepEqual(
    assignChannel(m.channels, 0, { role: 'oral' }).map((x) => x.role),
    ['oral', 'nasal'],
  )
  assert.equal(m.channels[0].role, 'nasal')
  const c = clock([0, 2], [1, 5])!
  assert.equal(sensorLayer(m, 0, c, [1, 5])[2].y, 4)
  const csv = annotated(m, c, [2, 4], '=1')
  assert.ok(csv.includes("'=1") && csv.includes('"nasal","Pa"') && csv.includes('"oral","raw"'))
})
test('N072 electrode attenuation and low mic are separate and require two channels', () => {
  const mic = Float32Array.from({ length: SR }, (_, i) => Math.sin(i * 0.25))
  const egg = mic.map((x) => x * 0.2)
  assert.equal(pairChannels(mic), false)
  assert.equal(pairChannels(mic, mic), false)
  const c = clock([0, 1], [0, 1])!
  egg.fill(0, 0.2 * SR, 0.4 * SR)
  egg.fill(0, 0.6 * SR, 0.8 * SR)
  mic.fill(0, 0.6 * SR, 0.8 * SR)
  assert.equal(pairChannels(mic, egg), true)
  assert.deepEqual(
    drops(mic, egg, c).map((v) => v.kind),
    ['electrode', 'quiet'],
  )
  assert.notEqual(waveform(egg, [0, 0.1], c, -1, true)[1].y, waveform(egg, [0, 0.1], c, -1)[1].y)
})
