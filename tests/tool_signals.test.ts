import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createNgan } from '@wrinh/ngan'
import { createPraatWasm } from 'praat-wasm'
import { SR, step, freq, type Frame, type Track, type Song, type Segment } from '../src/audio/core.ts'
import { wave } from '../src/audio/mix.ts'
import { source, synth } from '../src/coach/acoustics.ts'
import { blank, type Setting } from '../src/coach/book.ts'
import type { Summary } from '../src/history.ts'
import { equalize, joinAudio, shiftTime, speechRegions } from '../src/coach/tools/audio.ts'
import { layerKey, tessitura, vowelOf } from '../src/coach/tools/range.ts'
import { harmonicDistance, cycles, micro, correction } from '../src/coach/tools/research.ts'
import { initials, memoryText, mergeLine, timing, wordDifferences } from '../src/coach/tools/words.ts'
import {
  transposeProgression,
  leading,
  degreeName,
  harmony,
  attacks,
  beatOffsets,
} from '../src/coach/tools/music.ts'
import { chords, draftScore, realign, staffDraft } from '../src/coach/tools/arrange.ts'
import { partDrift } from '../src/coach/tools/duet.ts'
import { day, daysAfter } from '../src/coach/tools/log.ts'
import { blocked, usage, pauses, relativeLevel } from '../src/coach/tools/routine.ts'
import { individualTask, isolatedTask, classBars, stateOf } from '../src/coach/tools/teaching.ts'
import { protect, unprotect } from '../src/coach/tools/protect.ts'
import { pack, unpack } from '../src/coach/transfer.ts'
import { spots, soften, byteSize } from '../src/coach/tools/safety.ts'
import { detector } from '../src/audio/provenance.ts'
const range: Segment = [0, 2]
function frames(n = 69, k = 100, start = 0): Frame[] {
  return Array.from({ length: k }, (_, i) => ({
    t: start + i * step,
    hz: freq(n),
    peak: -9,
    level: -20,
    center: 300,
    clarity: 1,
    ring: 0,
    air: 0,
  }))
}
const track = (a = frames()): Track => ({ frames: a, samples: harmony([69], 2), start: 0 })
test('B03 local days and independent listening copies C01 C02 C05 C06 C08', () => {
  assert.equal(day(daysAfter(Date.now(), 1)), daysAfter(day(), 1))
  const a = new Float32Array(3000).fill(0.5),
    b = new Float32Array(3000).fill(0.125)
  const [x, y] = equalize(a, b)
  assert.equal(x[1], y[1])
  assert.equal(a[1], 0.5)
  const copy = joinAudio([x, y], 1)
  assert.equal(copy.length, x.length + y.length + SR)
  assert.equal(copy[4000], 0)
  assert.equal(shiftTime(a, 30)[100], 0)
  assert.equal(a[100], 0.5)
  const spans = speechRegions(track([...frames(69, 10), ...frames(70, 10, 1.4)]), range, -50)
  assert.equal(spans.length, 2)
  assert.ok(spans[0][1] < 1)
})
test('D01 D02 D04 D06 D08 L01 range layers, vowel, duration and preview key', () => {
  const profile = (distance: number) => ({ conditions: { device: 'X', input: { distance } } }) as Summary
  assert.notEqual(layerKey(profile(20)), layerKey(profile(35)))
  assert.equal(vowelOf('기'), 'ㅣ')
  const high = tessitura(frames(70), range, 0, 70)
  const touch = tessitura([...frames(70, 1), ...frames(69, 99, step)], range, 0, 70)
  assert.equal(high.top, touch.top)
  assert.ok(high.longest > touch.longest)
  assert.equal(tessitura(frames(70), range, -1, 70).total, 0)
})
test('E02 E05 changing vibrato width and nearest harmonic', () => {
  const vib = frames(69, 180).map((x, i) => ({
    ...x,
    hz: freq(69 + (i < 90 ? 0.21 : 0.62) * Math.sin(2 * Math.PI * x.t * 5)),
  }))
  const row = cycles(vib)
  assert.ok(row.length > 8 && row.at(-1)!.width > row[1].width * 2)
  assert.equal(cycles(vib.slice(0, 24)).length, 0)
  assert.deepEqual(harmonicDistance(670, 220), { k: 3, delta: 10 })
})
test('E04 E07 jitter and shimmer on a sustained tone and an independent resonator response', async () => {
  const pitch = 119
  const signal = synth({ ...source, pitch, width: 0, f1: 600, f2: 1150, tilt: 5 })
  const f = frames(69, 118).map((v) => ({ ...v, hz: pitch }))
  const engine = await createNgan()
  assert.equal(micro(engine, signal.slice(0, 5000), f), undefined)
  assert.equal(
    micro(
      engine,
      signal,
      f.map((v) => ({ ...v, vibrato: 5 })),
    ),
    undefined,
  )
  const m = micro(engine, signal, f)!
  const p = await createPraatWasm()
  try {
    const wav = p.readAudio(wave(signal).buffer as ArrayBuffer)!
    const pt = p.call(wav, 'To PointProcess (periodic, cc)', 60, 450)
    const jitter = Number(p.call(pt, 'Get jitter (local)', 0, 0, 0.0001, 0.02, 1.3))
    const shimmer = Number(p.call([wav, pt], 'Get shimmer (local)', 0, 0, 0.0001, 0.02, 1.3, 1.6))
    assert.ok(Math.abs(m.jitter - jitter * 100) < 0.01)
    assert.ok(Math.abs(m.shimmer - shimmer * 100) < 0.1)
  } finally {
    p.destroy()
  }
  const poles = [
    { frequency: 600, bandwidth: 90 },
    { frequency: 1150, bandwidth: 120 },
    { frequency: 3020, bandwidth: 250 },
  ]
  // Analogue conjugate poles. The digital resonator will differ slightly at high frequency.
  const response = (n: number) =>
    poles.reduce(
      (sum, { frequency: a, bandwidth: b }) =>
        sum - 20 * Math.log10(Math.hypot(n - a, b / 2) * Math.hypot(n + a, b / 2)),
      0,
    )
  const ref = response(pitch) - response(2 * pitch)
  assert.ok(Math.abs(correction(pitch, poles) - ref) < 0.01)
  const { frames: analysis } = engine.analyzeFormants(signal, SR, {
    timeStep: 0.02,
    windowLength: 0.025,
    maxFormantFreq: 5500,
    maxNumFormants: 5,
  })
  // Compare against the same *measured* poles, not a synthesizer control value.
  const values = analysis
    .flatMap((row) => {
      const measured = row.formants.slice(0, 3)
      if (
        measured.length < 3 ||
        measured[0].frequency < 200 ||
        measured.some((p) => p.bandwidth <= 15 || p.bandwidth >= 650)
      )
        return []
      const analogue = (n: number) =>
        measured.reduce(
          (sum, { frequency: a, bandwidth: b }) =>
            sum - 10 * Math.log10(((n - a) ** 2 + (b / 2) ** 2) * ((n + a) ** 2 + (b / 2) ** 2)),
          0,
        )
      return [analogue(pitch) - analogue(2 * pitch)]
    })
    .sort((a, b) => a - b)
  assert.ok(values.length >= 10)
  assert.ok(
    m.raw != null &&
      m.corrected != null &&
      Math.abs(m.raw - values[Math.floor(values.length / 2)] - m.corrected) < 0.03,
  )
})
test('F01 F02 F03 F04 F07 F08 Korean recall, protected cues, timing uncertainty, deletion alignment', () => {
  const cues = [
    { t: 0, text: '꽃', locked: true, melisma: [0, 0.1] },
    { t: 0.3, text: '이', breath: 'A' },
    { t: 0.7, text: '피' },
  ]
  const fresh = mergeLine(
    cues,
    [0, 0.6],
    [
      { t: 0, text: '꼬' },
      { t: 0.3, text: '치' },
    ],
  )
  assert.deepEqual(fresh[0], cues[0])
  assert.equal(fresh[1].text, '치')
  assert.equal(fresh[1].breath, 'A')
  assert.deepEqual(fresh[2], cues[2])
  assert.equal(initials('꽃이 Love'), 'ㄲㅇ Love')
  assert.equal(memoryText('꽃이', 4), '···')
  assert.deepEqual(
    wordDifferences(cues, [cues[0], cues[2]]).map((x) => x.from),
    ['이'],
  )
  const a = track()
  a.diction = [
    { phones: 'kk', consonant: -0.06, vowel: 0, coda: 0.2, evidence: 1 },
    { phones: 'i', vowel: 0.31, evidence: 1 },
  ]
  assert.equal(timing(a, cues, 0, false)?.delta, undefined)
  assert.equal(timing(a, cues, 0, true)?.delta, 0)
  assert.equal(timing(a, cues, 0, true)?.length, 110)
})
test('G01 G02 G03 G04 G05 G06 G07 G08 H01 degree, common tone, missing beat, tuning and chord draft', () => {
  assert.equal(degreeName(63, 60, 1), degreeName(65, 62, 1))
  assert.equal(leading(['C', 'F'], 60, 0)[1].n, 60)
  assert.equal(transposeProgression('C Am F G7', 2), 'D Bm G A7')
  assert.deepEqual(beatOffsets([0.01, 1.02], [0, 0.5, 1], 0.5), [10, undefined, 20])
  const s = new Float32Array(SR)
  s.fill(0.4, 4400, 4800)
  s.fill(0.4, 26400, 26800)
  assert.equal(attacks({ start: 0, frames: [], samples: s }, -60).length, 2)
  const a = harmony([60, 64, 67], 1)
  assert.notDeepEqual(a, harmony([60, 60 + 12 * Math.log2(1.25), 67], 1))
  assert.equal(chords(a, [0, 0.9], 100, 0)[0].options[0], 'C')
  assert.equal(chords(new Float32Array(SR), [0, 1], 120, 0)[0].uncertain, true)
})
test('H04 H05 H06 independent segments, transcription and five-line note candidates', async () => {
  const s = track([...frames(60, 20), ...frames(64, 20, 1)])
  const score = draftScore(s, range, 90, 0.25, true, true, true, true)
  assert.equal(score.parts[0].notes.length, 2)
  const data = new Uint8ClampedArray(320 * 110 * 4).fill(255)
  for (let y = 0; y < 110; y++)
    for (let x = 0; x < 320; x++) {
      if ((y >= 30 && y <= 70 && y % 10 === 0) || Math.hypot(x - 110, y - 70) < 6)
        data.fill(0, 4 * (y * 320 + x), 4 * (y * 320 + x) + 3)
    }
  assert.equal(staffDraft(data, 320, 110)[0][0].note, 64)
  const a = await realign(
    s.samples,
    [
      { bar: 0, audio: 0 },
      { bar: 1, audio: 1, skip: true },
      { bar: 2, audio: 2 },
    ],
    2,
  )
  assert.deepEqual(a.subarray(0, SR), s.samples.subarray(0, SR))
  assert.ok(!a.subarray(SR).some(Boolean))
})
test('I02 I03 protect unison and diagnose return separately', () => {
  const a = track(),
    b = track([...frames(69, 25), ...frames(73, 70, 25 * step)])
  assert.deepEqual(
    partDrift(a, b, range, undefined, 4, []).map((v) => v.kind),
    ['away', 'back'],
  )
  assert.equal(partDrift(a, a, range, undefined, 0, [])[0].kind, 'unison')
  assert.deepEqual(partDrift(a, b, range, undefined, 4, [range]), [])
})
test('J03 J05 J06 J07 measured time, release of daily limit, unvoiced level only', () => {
  const f = [...frames(62, 15), ...frames(71, 18, 1)]
  const t = track(f)
  const u = usage(t, 440, 70)
  assert.ok(Math.abs(u.seconds - 33 * step) < 0.001 && u.top < u.seconds)
  assert.equal(pauses(f, range).length, 1)
  assert.equal(blocked({ top: 70, day: day(), repeats: 5 }, [], f, range, 440), 'high')
  assert.equal(blocked({ top: 70, day: daysAfter(day(), -1), repeats: 5 }, [], f, range, 440), undefined)
  assert.ok(
    relativeLevel(
      f.map((v) => ({ ...v, hz: 0 })),
      range,
      -60,
    ),
  )
  assert.ok(
    !relativeLevel(
      f.map((v) => ({ ...v, peak: 0 })),
      range,
      -60,
    ),
  )
})
const setting: Setting = {
  source: 'one',
  title: 'melody',
  tempo: 1,
  key: 0,
  backingKey: -1,
  range,
  count: 0,
  offset: 0,
  bpm: 80,
  mix: { guide: 0.5, backing: 0.5, student: 1 },
}
const task = individualTask(setting, { alias: 'pupil', part: 'A', key: -2, criteria: 'beat' }, 'line', 'g')
test('K01 K02 K03 K05 K08 export excludes other pupils, consent and minimum group', async () => {
  const song: Song = {
    kind: '트레이닝',
    name: 'melody',
    duration: 2,
    uid: 'one',
    guide: track(),
    student: track(),
    catalog: { 가수: 'private' },
  }
  const data = await unpack(await isolatedTask(task, song))
  assert.equal(data.book.tasks.length, 1)
  assert.equal(data.book.tasks[0].backingKey, -3)
  assert.equal(data.entries.length, 0)
  assert.ok(!JSON.stringify(data).includes('private"'))
  assert.equal(stateOf(task), 0)
  assert.equal(stateOf({ ...task, submission: 't', reply: 'ok' }), 3)
  const rows = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    task,
    consent: true,
    takes: [{ taskId: task.id, conditions: { range } } as Summary],
  }))
  assert.equal(classBars(rows, range, 1).length, 2)
  rows[0].consent = false
  assert.equal(classBars(rows, range, 1).length, 0)
})
test('K06 protected round trip, invalid password and malformed optional data', async () => {
  const archive = { version: 1 as const, mode: '백업' as const, book: blank(), entries: [], assets: [] }
  const data = await pack(archive)
  const secret = await protect(data, 'test-only-192')
  await assert.rejects(unprotect(secret, 'wrong'))
  assert.equal((await unpack(await unprotect(secret, 'test-only-192'))).mode, '백업')
  const bad = await pack({ ...archive, book: { ...blank(), entries: [{} as never] } })
  await assert.rejects(unpack(bad))
})
test('L02 L04 L07 version, capacity and non-destructive noise preview', () => {
  const version = JSON.parse(
    readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
  ).version
  assert.ok(version)
  for (const method of ['rmvpe', 'SwiftF0', 'DSP', 'split'])
    assert.equal(detector(method).split(' · ')[1], 'Stvorhy ' + version)
  assert.match(detector('rmvpe'), /rmvpe@[a-f0-9]{12}/)
  const a = track()
  a.frames[2].air = 0.7
  a.frames[2].center = 5200
  const noise = spots(a, range)
  assert.equal(noise[0].kind, 's')
  const b = soften(a.samples, range, noise)
  assert.notDeepEqual(a.samples, b)
  assert.equal(byteSize([a.samples, a.samples]), a.samples.byteLength)
})
