import assert from 'node:assert/strict'
import test from 'node:test'
import { type InputSetup, routeKey, resetDelay, dryChannel, differences } from '../src/coach/criteria.ts'
import {
  roomDifference,
  referenceMonitor,
  remaining,
  narrowAudition,
  levels,
} from '../src/coach/next/roomSound.ts'
import {
  reassemble,
  placement,
  referenceSlice,
  validDamaged,
  recoveryTarget,
  sameVersion,
  captureInfo,
} from '../src/coach/next/recovered.ts'
import { SR } from '../src/audio/core.ts'
import { conditions, take, song } from './next-fixtures.ts'

function fixture(input: InputSetup) {
  return take('1', { ...conditions(), input })
}
test('N125 retain the earlier delay for reference until a new path is checked', () => {
  const x = { path: 'usb', output: 'wired', direct: true, checkedAt: 115 }
  for (const y of [
    { ...x, output: 'wireless' },
    { ...x, direct: false },
    { ...x, path: 'internal' },
  ]) {
    assert.notEqual(routeKey(x), routeKey(y))
    assert.deepEqual(differences(fixture(x), fixture(y)), ['input'])
    const reset = resetDelay(y, 58, true)
    assert.equal(reset.checkedAt, undefined)
    assert.equal(reset.previousCheck, 115)
    assert.equal(reset.previousLatency, 58)
    assert.deepEqual(resetDelay(reset, 0, false), reset)
    const unverified = resetDelay(reset, 20, false)
    assert.equal(unverified.previousLatency, 20)
    assert.equal(unverified.previousCheck, undefined)
  }
})
test('N141 isolate effects channels and compare only compatible input setups', () => {
  const effects = { enabled: true, name: 'harmony', mode: 'left' as const }
  for (const mode of ['left', 'right', 'mix'] as const) {
    const wet = { effects: { ...effects, mode } }
    assert.deepEqual(differences(fixture({}), fixture(wet)), ['input'])
    assert.deepEqual(differences(fixture(wet), fixture(wet)), [])
    assert.equal(dryChannel(wet), mode === 'left' ? 0 : mode === 'right' ? 1 : undefined)
  }
  assert.deepEqual(differences(fixture({}), fixture({ effects: { ...effects, enabled: false } })), [])
  assert.deepEqual(differences(fixture({ room: 'booth' }), fixture({ room: 'dorm' })), ['input'])
})
const wave = (fn: (t: number) => number) => Float32Array.from({ length: SR * 2 }, (_, i) => fn(i / SR))
const sine = (f: number, t: number) => Math.sin(2 * Math.PI * f * t)
test('N126 compare spectral balance above both floors and audition a separate signal', () => {
  const quiet = wave((t) => 0.0001 * sine(125, t))
  const tone = wave((t) => 0.13 * sine(250, t) + 0.1 * sine(1000, t))
  const next = wave((t) => 0.13 * sine(250, t) + 0.02 * sine(1000, t))
  const original = next.slice()
  const eq = roomDifference({ quiet, tone }, { quiet, tone: next })
  assert.deepEqual(
    eq.bands.filter((b) => b.audible).map((x) => x.hz),
    [1000],
  )
  const transient = next.slice()
  transient.fill(0, 0, 1011)
  transient[11123] = 0.95
  transient.fill(0, -911)
  const adjusted = roomDifference({ quiet, tone }, { quiet, tone: transient })
  assert.deepEqual(
    adjusted.bands.filter((b) => b.audible).map((b) => b.hz),
    [1000],
  )
  const heard = referenceMonitor(next, eq)
  assert.deepEqual(next, original)
  const delta = levels(heard).db[3] - levels(next).db[3]
  assert.ok(delta > 5.5 && delta < 6.1, String(delta))
  assert.equal(
    roomDifference({ quiet, tone }, { quiet: tone, tone: next }).bands.some((b) => b.audible),
    false,
  )
  assert.equal(
    roomDifference({ quiet, tone }, { quiet, tone: tone.map((x) => x / 4) }).bands.some((b) => b.audible),
    false,
  )
})
test('N136 fixed fan line survives both samples, a moving note and a voice-only line do not', () => {
  const fan = wave((t) => 0.015 * sine(180, t))
  const sung = wave((t) => 0.015 * sine(180, t) + 0.11 * sine(550 + 110 * t, t) + 0.12 * sine(920, t))
  const peaks = remaining(fan, sung)
  assert.equal(peaks.length, 1)
  assert.ok(Math.abs(peaks[0].hz - 180) < 1)
  const listened = narrowAudition(sung, peaks[0].hz)
  assert.ok(levels(listened).db[3] < levels(sung).db[3] - 40)
  assert.ok(Math.abs(levels(listened).total - levels(fan).total) < 1.5)
  assert.deepEqual(remaining(new Float32Array(4), sung), [])
})
test('N127 preserve chronological holes and gaps when manually aligning a broken session', () => {
  const full = (i: number) => ({ i: i * SR, x: new Float32Array(SR).fill(i) })
  const audio = reassemble([full(3), full(1), { i: 2 * SR }, full(1), full(-1)], undefined, 5 * SR)
  assert.ok(validDamaged(audio))
  assert.deepEqual(audio.chunks, [
    [1, 2],
    [3, 4],
  ])
  assert.deepEqual(audio.holes, [
    [0, 1],
    [2, 3],
    [4, 5],
  ])
  assert.equal(placement(audio, [1.1, 2.5], [3, 5], 12), undefined)
  assert.equal(placement(audio, [1.1, 3.2], [7, 5], 12), undefined)
  assert.equal(placement(audio, [1.1, 3.2], [1, 9], 12), undefined)
  const map = placement(audio, [1, 4], [3.5, 8], 12)!
  assert.deepEqual(map.holes, [
    [2, 3.5],
    [5, 6.5],
    [8, 9.5],
  ])
  const heard = referenceSlice(audio, map, [2, 10])!
  assert.equal(heard.length, SR * 8)
  assert.deepEqual(
    [0, 2, 4, 5, 7].map((t) => heard[SR * t]),
    [0, 1, 0, 3, 0],
  )
  assert.ok(heard.subarray(SR * 3, SR * 4.5).every((x) => x === 0))
  assert.equal(audio.samples[3 * SR], 3)
  assert.equal(validDamaged(reassemble([])), false)
  assert.equal(validDamaged({ ...audio, holes: audio.holes.slice(1) }), false)
  assert.equal(validDamaged({ ...audio, holes: [...audio.holes, [0, 1]] }), false)
  assert.equal(validDamaged({ ...audio, chunks: audio.chunks.slice().reverse() }), false)
  const corrupt = audio.samples.slice()
  corrupt[SR * 2] = 0.3
  assert.equal(validDamaged({ ...audio, samples: corrupt }), false)
  corrupt[SR * 2] = 0
  corrupt[SR * 3] = NaN
  assert.equal(validDamaged({ ...audio, samples: corrupt }), false)
})
import { heldTime, recentPitch, repeatTones, type Zone } from '../src/coach/next/monitor.ts'
import { tones } from './next-fixtures.ts'
test('N132 rolling pitch snapshot is a detached eight second path, can be cut without audio', () => {
  const input = tones([55, 57, 59, 60, 62, 64])
  const path = recentPitch(input)
  assert.equal(path.length, 500)
  assert.equal(path[0].t, 0)
  input[100].hz = 0
  assert.ok(path[0].hz)
  const phrase = repeatTones(path, [0, 2.81], 440)
  assert.deepEqual(
    phrase.map((x) => x.note),
    [57, 59],
  )
  assert.ok(phrase[1].end < 3.02)
  assert.ok(phrase[1].start > phrase[0].end + 0.35)
  assert.ok(
    repeatTones(
      path.map((f) => ({ ...f, peak: 0 })),
      [0, 3],
      440,
    ).length === 0,
  )
})
test('N135 keep separate time for pitch only and level only, ignore gaps and automatic gain', () => {
  const samples = tones([57, 57, 59, 59, 57]).map((v, i) => ({
    ...v,
    level: (i >= 100 && i < 200) || (i >= 300 && i < 400) ? -40 : -20,
  }))
  const goal: Zone = { pitch: [56.5, 57.5], level: [-25, -16] }
  const measured = heldTime(samples, goal, 440, -60, false)
  assert.deepEqual(
    [measured.pitch, measured.level, measured.outside, measured.both, measured.longest].map(
      (t) => +t.toFixed(3),
    ),
    [1.6, 1.6, 1.6, 3.2, 1.6],
  )
  const agc = heldTime(samples, goal, 440, -60, true)
  assert.equal(agc.both + agc.level, 0)
  assert.equal(agc.held.toFixed(1), '4.8')
})

test('N127 placement belongs to the exact backing offset and guide start', () => {
  const x = { ...song([62]), backing: new Float32Array(400) }
  const info = captureInfo(
    x,
    {
      source: x.uid!,
      title: x.name,
      key: 0,
      tempo: 1,
      offset: 0.2,
      bpm: 80,
      count: 0,
      range: [0, 1],
      mix: { guide: 1, backing: 1, student: 1 },
    },
    0,
    1,
  )
  const key = recoveryTarget(x, 0.2)
  assert.equal(sameVersion(info, x, 0.2), true)
  assert.equal(sameVersion(info, x, 0.24), false)
  assert.notEqual(key, recoveryTarget(x, 0.24))
  x.guide!.start = 0.31
  assert.equal(sameVersion(info, x, 0.2), false)
  assert.notEqual(key, recoveryTarget(x, 0.2))
  x.guide!.start = 0
  x.backing[0] = 0.001
  assert.equal(sameVersion(info, x, 0.2), false)
  assert.notEqual(key, recoveryTarget(x, 0.2))
})

import {
  canOpen,
  linkHosts,
  dspProbe,
  clipProbe,
  songProbe,
  renderProbe,
} from '../src/coach/next/preflight.ts'

test('N128 offline checks isolate cold-start files, PDF, vocabularies and engine dependencies', async () => {
  const all = {
    version: 't',
    models: ['swift-f0', 'zipa', 'romaji'].map((x) => '/models/' + x + '.onnx'),
    entryFiles: ['/assets/new-shared-Ylv7.js'],
    files: [],
  }
  const status = (...files: string[]) => {
    const check = { ...all, files }
    return [
      canOpen(check, 'app'),
      canOpen(check, 'paper'),
      ...['swift-f0', 'zipa', 'romaji'].map((key) => canOpen(check, 'model', key)),
    ]
  }
  assert.equal(canOpen(undefined, 'app'), false)
  assert.equal(canOpen(all, 'model', 'unknown'), false)
  assert.deepEqual(status('/unrelated'), [true, true, true, true, true])
  assert.deepEqual(status('/assets/new-shared-Ylv7.js'), [false, true, true, true, true])
  assert.deepEqual(status('/input.js'), [false, true, true, true, true])
  assert.deepEqual(status('/assets/pdf.worker.min-Y.mjs'), [true, false, true, true, true])
  assert.deepEqual(status('/models/zipa.onnx', '/models/romaji.txt'), [true, true, true, false, false])
  assert.deepEqual(status('/assets/lyrics.worker-Z.js'), [true, true, true, false, false])
  assert.deepEqual(status('/assets/checkModel-K.js'), [true, true, false, true, true])
  assert.deepEqual(status('/runtime/ort-wasm-simd-threaded.wasm'), [true, true, false, false, false])
  assert.equal(dspProbe(), true)
  assert.equal(await clipProbe(new Blob(['file'], { type: 'audio/webm' }), 'video'), false)
  const piece = song([60])
  assert.equal(await songProbe(piece, [piece.duration, piece.duration + 1], 0), false)
  assert.equal(await renderProbe({ samples: new Float32Array([NaN]), start: 0, frames: [] }, [0, 1]), false)
  assert.deepEqual(
    linkHosts([
      'https://student:secret@Example.org/private/cue?key=1#id',
      undefined,
      'https://example.org/other http://localhost:7777/path',
    ]),
    ['example.org', 'localhost:7777'],
  )
})
