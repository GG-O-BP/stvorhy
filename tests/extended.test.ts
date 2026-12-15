import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkScore,
  clock,
  exportMidi,
  midiSheet,
  notation,
  renderScore,
  timed,
  exportXml,
  type Sheet,
} from '../src/coach/score.ts'
import { adapt, evaluate } from '../src/coach/performance.ts'
import { chorus, individual, interval, type Stem } from '../src/coach/ensemble.ts'
import { alignPhones, targets, alignCues } from '../src/audio/articulation.ts'
import { freq, SR, type Frame } from '../src/audio/core.ts'
import { blank } from '../src/coach/book.ts'
import type { Summary } from '../src/history.ts'
import { pack, unpack } from '../src/coach/transfer.ts'
const sheet: Sheet = {
  title: '보컬 & 반주',
  selected: 0,
  tempo: [
    { at: 0, bpm: 120 },
    { at: 2, bpm: 60 },
  ],
  meter: [4, 4],
  parts: [
    {
      name: '선율',
      gain: 0.8,
      notes: [
        { start: 0, end: 1, note: 60, text: '밤' },
        { start: 1, end: 5, note: 62, accent: true, hold: true, text: '하늘' },
      ],
    },
    { name: '테너', gain: 0.45, notes: [{ start: 1, end: 6, note: 52 }] },
  ],
}
test('multitrack MIDI and tied MusicXML include the tempo change in the middle of a note', () => {
  const file = exportMidi(sheet),
    result = midiSheet(file, '검사')
  assert.equal(result.parts.length, 2)
  assert.equal(result.parts[0].notes[0].text, '밤')
  assert.deepEqual(result.tempo, sheet.tempo)
  assert.equal(timed(result)[1].end, 4)
  assert.equal(timed(result, 1)[0].end, 5)
  assert.equal(clock(sheet.tempo)(1.5), 0.75)
  assert.match(exportXml(sheet), /tie type="stop"/)
  assert.match(exportXml(sheet), /보컬 &amp; 반주/)
  assert.equal(notation(sheet, 1).positions.size, 4)
  const song = renderScore(result, 440)
  assert.ok(song.backing?.some((x) => Math.abs(x) > 0.05))
  assert.equal(song.guide!.samples.length, song.backing!.length)
  assert.equal(song.lyrics!.cues[1].t, 0.5)
  assert.throws(() => midiSheet(file.slice(0, -3), 'bad'))
  assert.throws(() => checkScore({ ...sheet, tempo: [] }))
})
const signal = (start: number, pitch: number, len = 100) =>
  Array.from({ length: len }, (_, i): Frame => ({
    t: start + i * 0.016,
    hz: freq(pitch),
    level: -23,
    peak: -10,
    clarity: 0.97,
    confidence: 0.96,
    center: 300,
    air: 0,
    ring: 0,
  }))
const stem = (id: string, n: number, delay = 0): Stem => ({
  part: { id, take: id, name: id, gain: 0.5, shift: delay, solo: false, mute: false },
  track: {
    frames: signal(0, n),
    start: 0,
    samples: new Float32Array(SR * 2).fill(0.3),
  },
})
test('separate three vocal stems preserve entries and isolate the selected part', () => {
  const a = stem('A', 60),
    b = stem('B', 64, 100),
    c = stem('C', 67)
  b.model = stem('teacher', 64).track
  assert.equal(individual(b, [0, 2], 440).gap, 100)
  assert.equal(interval(a, b, [0, 2])?.center, 400)
  const s = { duration: 2, name: '합창', kind: '연습' }
  const song = chorus(s, [a, b, c], a, '제외', 0, 0)
  assert.ok(Math.abs(song.backing![100] - 0.15) < 1e-5)
  assert.ok(Math.abs(song.backing![SR] - 0.3) < 1e-5)
  assert.notEqual(song.guide, a.track)
  b.part.mute = true
  assert.ok(Math.abs(chorus(s, [a, b, c], a, '제외', 0, 0).backing![SR] - 0.15) < 1e-5)
  c.part.mute = true
  assert.throws(() => chorus(s, [a, b, c], a, '제외', 0, 0))
})
const conditions: NonNullable<Summary['conditions']> = {
  key: 0,
  tempo: 1,
  bpm: 90,
  gate: -60,
  latency: 0,
  a4: 440,
  device: 'a',
  checked: true,
  freeTime: false,
  range: [0, 2],
  guide: 0.8,
  backing: 0.8,
  intent: '따라 부르기',
}
test('performance pairs only supported notes and gates rhythm and mixed-voice evaluation', () => {
  const g = [60, 62, 64, 65].flatMap((n, i) => signal(i * 0.48, n, 24))
  const v = [60, 62, 64, 65].flatMap((n, i) => signal(i * 0.48 + 0.064, n + 0.23, 23))
  const { summary } = evaluate(v, g, [0, 2], conditions)
  assert.equal(summary.centers, 23)
  assert.equal(summary.entry, 64)
  assert.equal(summary.length, 16)
  assert.equal(summary.matched, 4)
  assert.equal(evaluate(v, g, [0, 2], { ...conditions, freeTime: true }).summary.entry, undefined)
  assert.equal(evaluate(v, g, [0, 2], { ...conditions, checked: false }).summary.entry, undefined)
  assert.equal(evaluate(v, g, [0, 2], { ...conditions, mixed: true }).rows.length, 0)
  assert.equal(evaluate(v.slice(0, 9), g, [0, 2], conditions).stable, false)
})
test('adaptive practice uses matched repetitions and ignores bad input', () => {
  const take = (match: number, created: number, coverage = 93) =>
    ({
      role: '수강생',
      profile: 'demo',
      id: String(created),
      source: 'exercise-1-test',
      match,
      coverage,
      conditions,
      created,
    }) as Summary
  const b = blank()
  assert.equal(adapt(b, [take(92, 1), take(95, 2)], 85).bpm, 94)
  assert.equal(adapt(b, [take(40, 1), take(35, 2)], 85).bpm, 83)
  assert.equal(adapt(b, [take(40, 1), take(35, 2, 20)], 85).bpm, 90)
  assert.equal(adapt(b, [take(99, 1), { ...take(99, 2), conditions: { ...conditions, key: 1 } }], 85).bpm, 90)
  b.comfort = [54, 57]
  assert.equal(adapt(b, [], 86).shorten, true)
})
test('ordered phone emissions retain /p a m/, leave a missing syllable empty, reject silence', () => {
  const cues = [
      { t: 0.2, text: '밤' },
      { t: 0.8, text: '하' },
    ],
    p = ['<blk>', '_', '_', '_', 'p', 'a', 'm', 'h']
  const logits = new Float32Array(p.length * 160).fill(-11)
  const x = new Float32Array(3 * SR)
  for (const [i, phone] of [
    [60, 4],
    [64, 5],
    [81, 6],
  ])
    logits[i * p.length + phone] = Math.log(0.8)
  const matches = alignPhones(targets(cues, 0, 1.2), p, logits, -1)
  assert.equal(matches.size, 3)
  assert.equal(alignCues(cues, p, logits, x, 0, 1.2, 0).length, 0)
  x.fill(0.4)
  const aligned = alignCues(cues, p, logits, x, 0, 1.2, 0)
  assert.equal(aligned.length, 1)
  assert.equal(aligned[0][1].phones, 'pam')
  assert.ok(aligned[0][1].vowel! > aligned[0][1].consonant!)
  assert.ok(aligned[0][1].coda! > aligned[0][1].vowel!)
})
test('a feedback packet is separate from recordings and rejects attached private notes', async () => {
  const data = {
    mode: '피드백',
    version: 1,
    book: blank(),
    assets: [],
    entries: [],
    feedback: {
      task: 'task',
      source: 'source',
      receipt: 'take',
      at: 10,
      id: 'id',
      reply: '다시 들어 보세요.',
    },
  } as const
  const packet = { ...data, assets: [], entries: [] }
  assert.deepEqual((await unpack(await pack(packet))).feedback, data.feedback)
  data.book.privateNote = 'excluded'
  await assert.rejects(unpack(await pack(packet)))
})
import { groove, chord, auditionCut } from '../src/coach/groove.ts'
import { contours, link, resynthesize, voices, frequencies, hop, bins } from '../src/audio/choir.ts'
import { measureRegion, isolate } from '../src/audio/region.ts'
test('timing intention moves the model only, changes meter and honours the score conductor', () => {
  const cfg = {
    text: 'Dm7 G7 Cmaj7 Am7',
    bpm: 120,
    root: 60,
    pattern: [1, 2, 0, 0, 1, 0, 2, 0],
    late: 0,
    swing: 50,
  }
  const a = groove(cfg, 440),
    b = groove({ ...cfg, late: 90, swing: 65 }, 440)
  assert.deepEqual(chord('Dm7'), [2, 5, 9, 12])
  assert.throws(() => chord('xyz'))
  assert.deepEqual(a.backing, b.backing)
  assert.ok(Math.abs(b.lyrics!.cues[0].t - a.lyrics!.cues[0].t - 0.09) < 1e-6)
  assert.ok(Math.abs(b.lyrics!.cues[1].t - a.lyrics!.cues[1].t - 0.165) < 1e-6)
  assert.deepEqual(auditionCut(1, 16, 6, 8, 120, 1, 100), [1, 25])
  assert.ok(Math.abs(auditionCut(0, 1, 4, 4, 120, 1, 100, sheet)[1] - 3) < 1e-5)
})
test('region power average and harmonic audition separate a weak second partial', () => {
  const samples = Float32Array.from(
    { length: SR },
    (_, i) => 0.45 * Math.sin((i * 440 * 2 * Math.PI) / SR) + 0.12 * Math.sin((i * 880 * 2 * Math.PI) / SR),
  )
  const t = { samples, start: 0, frames: signal(0, 69) }
  const cfg = { n: 4096, gate: -44, partial: 2, low: 800, high: 950 }
  const values = measureRegion(t, [0, 1], cfg)
  assert.ok(values.points[10].harmonics[0] - values.points[10].harmonics[1] > 9)
  const tone = (x: Float32Array, hz: number) =>
    x.reduce((sum, s, i) => sum + s * Math.sin((i * hz * 2 * Math.PI) / SR), 0) / x.length
  for (const b of [false, true]) {
    const x = isolate(t, [0, 1], cfg, b)
    assert.ok(Math.abs(tone(x, 440)) < 0.002)
    assert.ok(tone(x, 880) > 0.05)
  }
})
test('M0TET Viterbi sustains pitch across one erroneous bin peak and preserves silence', () => {
  const prob = new Float32Array(voices * 10).fill(0.9),
    logits = new Float32Array(voices * 10 * (bins + 1))
  for (let i = 0; i < 10; i++) logits[i * voices * (bins + 1) + 180] = 4
  logits[4 * voices * (bins + 1) + 300] = 6
  prob[2 * voices] = 0
  const f = contours(logits, prob)
  assert.equal(f[2], 0)
  assert.ok(Math.abs(f[4] - 261.6) < 0.1)
  const identity = Array.from({ length: voices }, (_, i) =>
    Float32Array.from({ length: voices }, (_, k) => Number(k === i)),
  )
  assert.deepEqual(link(identity, identity.slice().reverse()).order, [4, 3, 2, 1, 0])
})
test('inverse STFT unity mask restores both endpoints for a non-hop-sized recording', () => {
  const x = Float32Array.from({ length: 22147 }, (_, i) => 0.3 * Math.cos(0.25 * i))
  const len = Math.floor(x.length / hop) + 1
  const y = resynthesize(x, new Float32Array(len * frequencies * voices).fill(1))
  assert.ok(y.every((s) => s.every((v, i) => Math.abs(v - x[i]) < 1e-5)))
})

import { groups, context } from '../src/coach/chain.ts'
import { piano } from '../src/coach/piano.ts'
test('two- and three-note rehearsal never leaves a lone final note or mutates the original', () => {
  const song = piano(
    [60, 62, 64, 66, 67, 68, 71].map((note, i) => ({ note, start: i * 0.45, end: i * 0.45 + 0.4 })),
    '가창',
    440,
  )
  const a = groups(song, [0, song.duration], 440, 3, 0.5, '우', false)
  assert.equal(a.length, 3)
  assert.deepEqual(
    a[2].tones.map((x) => x.note),
    [68, 71],
  )
  assert.ok(a[0].tones[0].end > 0.88)
  assert.equal(a[0].tones[0].text, '우')
  const b = groups(song, [0, song.duration], 440, 2, 1, '아', true)
  assert.ok(b.every((g) => g.tones.length === 2 && g.tones.every((t) => t.note === 60 && t.text === '타')))
  assert.equal(song.lyrics?.cues[0].text, 'C4')
  const [left, right] = context(song, [1, 2], 125)
  assert.ok(left < 1 && right > 2 && right <= song.duration)
  assert.deepEqual(targets([{ t: 0, text: '두글자' }], 0, 1), [])
})
import { consensus } from '../src/audio/vowels.ts'
test('do not connect unsupported formant pairs across a dropout or high pitch', () => {
  const song = piano([{ start: 0, note: 57, end: 1 }], '모음', 440)
  const row = [0.1, 0.12, 0.14, 0.16].map((t) => ({ t, f1: 500, f2: 1200 }))
  const b = row.map((p, i) => ({ ...p, f1: i === 0 ? 930 : 540 }))
  const c = row.map((p) => ({ ...p, f2: 1800 }))
  const frames = song.guide!.frames.map((f) => ({ ...f, hz: f.t >= 0.15 ? 710 : f.t >= 0.13 ? 0 : 220 }))
  const out = consensus([row, b, c], frames, 0, -55)
  assert.equal(out.length, 1)
  assert.equal(out[0].t, 0.12)
  assert.equal(out[0].agreement, 2)
})
