import test from 'node:test'
import assert from 'node:assert/strict'
import { PitchDetector } from 'pitchy'
import { pluck, modes, drone } from '../src/coach/drone.ts'
import { midiSheet, exportMidi, exportXml, notation } from '../src/coach/score.ts'
import { buildSight, starter, meters, levels, minors, signatures, voices } from '../src/coach/sight.ts'
import { formatGrid, parseGrid, scaleGrid, fromLyrics, checkGrid } from '../src/coach/textgrid.ts'
import { assemble, replaceCut } from '../src/coach/comp.ts'
import { SR, step, freq, type Frame } from '../src/audio/core.ts'
import { parseKeyEvent, parseLessonCue, toPattern } from '../src/coach/keys.ts'
import { chooseSong } from '../src/coach/repertoire.ts'
import { segment, lyricPhrases } from '../src/audio/structure.ts'
test('lesson peers accept only compact bounded keyboard, request and acceptance messages', () => {
  const packet = (...data: number[]) => Uint8Array.of(...data).buffer
  for (const p of [
    undefined,
    'class',
    packet(255, 1, 84),
    packet(254, 8, 60, 90),
    packet(254, 1, 35, 90),
    packet(254, 1, 60, 221),
    packet(252, 1, 60, 84),
    packet(253, 0, 60, 72, 1),
  ])
    assert.equal(parseLessonCue(p), undefined)
  for (const k of [253, 254])
    assert.deepEqual(parseLessonCue(packet(k, 7, 84, 220)), {
      cue: { drill: 7, root: 84, bpm: 220 },
      accepted: k === 253,
    })
  assert.deepEqual(parseKeyEvent(packet(21, 0)), { note: 21, velocity: 0 })
  for (const p of [packet(20, 60), packet(60, 129), packet(60, 10, 4)])
    assert.equal(parseKeyEvent(p), undefined)
  assert.equal(
    toPattern(
      [
        { note: 40, velocity: 90, start: 0, end: 375 },
        { note: 60, velocity: 90, start: 12, end: 250 },
        { note: 62, velocity: 110, start: 500, end: 1000 },
      ],
      60,
      120,
    ),
    '0:0.5 -:0.5 !2:1',
  )
})
test('4 levels × 26 keys × 8 meters × 6 ranges end on tonic without leaving the voice range', () => {
  for (const [voice, bounds] of Object.entries(voices))
    for (const meter of meters)
      for (const [level] of levels.entries())
        for (const tonality of [...signatures, ...minors]) {
          const p = { ...starter, level, bounds, voice, meter, tonality }
          const sheet = buildSight(p),
            notes = sheet.parts[0].notes
          assert.ok(notes.every((n) => n.note >= bounds[0] && n.note <= bounds[1]))
          assert.equal(notes[0].note, notes.at(-1)!.note)
          assert.equal(notes.at(-1)!.end, (sheet.meter[0] * 16) / sheet.meter[1])
          assert.ok(notation(sheet, 0).text.includes('K:' + tonality + ' '))
        }
  const first = buildSight({ ...starter, tonality: 'Ebm' })
  assert.deepEqual(first, buildSight({ ...starter, tonality: 'Ebm' }))
  assert.notDeepEqual(first.parts, buildSight({ ...starter, tonality: 'Ebm', seed: 2 }).parts)
  assert.match(exportXml(first), /<fifths>-6<\/fifths><mode>minor/)
  const round = midiSheet(exportMidi(first), 'same')
  assert.equal(round.fifths, -6)
  assert.ok(round.minor)
})
test('four-string drone fractional delay retains fundamental under contact coloration', () => {
  const detector = PitchDetector.forFloat32Array(8192)
  for (const hz of [82.406, 110, 164.81, 220, 329.63, 440]) {
    const [actual, strength] = detector.findPitch(pluck(hz, 0.5, 93).subarray(15000, 23192), SR)
    assert.ok(strength > 0.9 && Math.abs(1200 * Math.log2(actual / hz)) < 1)
  }
  for (const [mode, m] of modes.entries()) {
    const o = {
      mode,
      root: 57,
      fine: 4,
      bpm: 108,
      cycles: 1,
      fifth: true,
      path: 0,
      pulse: true,
      amount: 0.52,
    }
    const bed = drone(o, 440)
    assert.ok(!bed.guide)
    assert.equal(bed.duration, (m.beats * 60) / 108)
    const pattern = drone({ ...o, path: 1 }, 440)
    assert.ok(pattern.guide!.frames.some((f) => f.hz > 0))
    assert.ok(pattern.backing!.every((x) => Number.isFinite(x) && Math.abs(x) < 0.98))
  }
})
test('TextGrid point and interval tiers preserve UTF, comments and escaped quotes under tempo changes', () => {
  const enc = new TextEncoder()
  const g = fromLyrics(
    [
      { t: 0, text: '하 "늘"!', consonant: 0, vowel: 0.041, coda: 0.32 },
      { t: 0.65, text: '아' },
    ],
    1.8,
  )
  const s = formatGrid(g)
  assert.deepEqual(parseGrid(enc.encode(s)), g)
  assert.deepEqual(scaleGrid(scaleGrid(g, 0.5), 2), g)
  const short =
    '"ooTextFile short"\n"TextGrid"\n0 9 <exists>\n1\n"TextTier" "말" 0 9 1\n1.5 ! 80 \n"앞 ""단어""\n끝"\n'
  assert.equal(parseGrid(enc.encode(short)).tiers[0].items[0].text, '앞 "단어"\n끝')
  assert.throws(() => parseGrid(enc.encode(short + '2')))
  g.tiers[0].items[1].a = 0.1
  assert.throws(() => checkGrid(g))
})
test('comp punches in, keeps original alignment and avoids gain bumps on correlated takes', async () => {
  const cuts = replaceCut([{ take: 'original', range: [0.1, 1.2] }], [0.6, 0.8], 'other')
  assert.deepEqual(
    cuts.map((c) => c.range),
    [
      [0.1, 0.6],
      [0.6, 0.8],
      [0.8, 1.2],
    ],
  )
  assert.deepEqual(replaceCut(cuts, [0.6, 0.8], 'original'), [{ take: 'original', range: [0.1, 1.2] }])
  const tr = { samples: new Float32Array(2 * SR).fill(0.5), frames: [], start: 0.1 }
  const rendered = await assemble(cuts, async () => tr, 18)
  assert.ok(rendered.samples.slice(500, -500).every((x) => Math.abs(x - 0.5) < 1e-5))
  assert.ok(tr.samples.every((x) => x === 0.5))
  const punch = await assemble(
    cuts,
    async (id) =>
      id === 'other' ? { start: 0.6, frames: [], samples: new Float32Array(0.2 * SR).fill(0.22) } : tr,
    8,
  )
  assert.equal(punch.samples.length, (1.1 * SR) | 0)
  assert.ok(Math.abs(punch.samples[0.6 * SR] - 0.22) < 0.001)
  assert.throws(() => formatGrid({ domain: [1, 0], tiers: [] }))
})
test('range search uses target-relative intervals and never recommends silent frames', () => {
  const frames = Array.from({ length: 180 }, (_, i) => ({ t: step * i, hz: freq(i < 90 ? 60 : 67) }) as Frame)
  const choice = chooseSong(frames, 3, 0, [57, 64], 440, 2)
  assert.equal(choice?.key, -3)
  assert.equal(choice?.snippet?.why, '7반음 상행')
  assert.equal(
    chooseSong(
      frames.map((f) => ({ ...f, hz: 0 })),
      3,
      0,
      [57, 64],
      440,
      2,
    ),
    undefined,
  )
  const phrases = lyricPhrases(
    [
      { t: 0.28, text: '가', breath: '쉼과 호흡' },
      { t: 1.4, text: '요' },
    ],
    frames,
    3,
  )
  assert.equal(phrases.length, 2)
  const grid = [0, 1, 2, 3, 4, 5, 6, 7]
  const label = Float32Array.from({ length: 56 }, (_, i) => (i % 7 === (i < 28 ? 1 : 2) ? 5 : -5))
  const result = segment(
    { grid, label, bpm: 60, beats: grid, bars: [0, 4], bound: new Float32Array([-1, -1, -1, 4, -2, -2, -3]) },
    8,
    1,
    true,
  )
  assert.deepEqual(result, [
    { name: '벌스', range: [0, 3.5] },
    { name: '후렴', range: [3.5, 8] },
  ])
})
import { Conductor } from '../src/coach/follow.ts'
import { meterDefault, beatMap, pulseSong } from '../src/coach/meter.ts'
test('shared-grain conductor freezes, resumes and leaves three offset tracks sample-aligned', () => {
  const ref = Float32Array.from(
    { length: SR * 6 },
    (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / SR) + 0.21 * Math.cos((2 * Math.PI * 375 * i) / SR),
  )
  const offset = 0.2
  const d = new Conductor(
    {
      duration: 6,
      name: 'study',
      kind: 'study',
      guide: { samples: ref, start: 0, frames: [] },
      student: { samples: ref.slice(SR * offset), start: offset, frames: [] },
      backing: ref.slice(SR * offset),
    },
    offset,
    [0.5, 4.5],
  )
  for (const [i, f] of [1, 0.62, 0.83, 1.22, 1.4].entries()) {
    d.rate = f
    d.paused = i === 2
    const a = d.passage
    d.render(0.48 * (i + 1))
    const [g, b, v] = d.channels
    assert.deepEqual(g.output, b.output)
    assert.deepEqual(b.output, v.output)
    if (d.paused) assert.equal(a, d.passage)
    else assert.ok(Math.abs(d.passage - a - 0.48 * f) < 0.04)
  }
  assert.ok(d.at(0) === 0.5)
  assert.ok(d.path.every((t, i) => !i || t >= d.path[i - 1]))
})
test('compound grouping, silent bars and programmed quarter-note speed', () => {
  const p = { ...meterDefault, bpm: 60, group: '2+3 3+2', unit: 8, bars: 3, divide: 3, change: 15, quiet: 1 }
  const { events, time } = beatMap(p)
  assert.equal(events.length, 45)
  assert.deepEqual(
    events.filter((v) => v.strong).map((v) => v.beat),
    [0, 2, 0, 3, 0, 2],
  )
  assert.ok(Math.abs(time - (2.5 + 2 + 5 / 3)) < 0.001)
  const track = pulseSong(p).backing!
  assert.ok(track.slice(3 * SR, 4 * SR).every((v) => !v))
  assert.throws(() => beatMap({ ...p, group: '-2 5' }))
})

import {
  contour,
  gestures,
  source,
  spectrum,
  synth,
  speechStats,
  startingSpeech,
  leakage,
} from '../src/coach/acoustics.ts'
import { corrected } from '../src/coach/analysis.ts'
import { evaluate, passages } from '../src/coach/performance.ts'
import { patternDefault, sequence } from '../src/coach/piano.ts'
import { schedule, validCourse } from '../src/coach/course.ts'
import { blank } from '../src/coach/book.ts'
const line = (n: number, f: (i: number) => number): Frame[] =>
  Array.from({ length: n }, (_, i) => ({
    t: i * step,
    hz: f(i),
    clarity: 1,
    confidence: 1,
    level: -30,
    peak: -26,
    center: 500,
    air: 0,
    ring: 0,
  }))
test('split and merge repeated notes never retune the signal or fill a gap', () => {
  const frames = line(130, (i) => (i < 60 ? 220 : 246.94))
  const joined = corrected(frames, [{ action: '목표 음표', value: 0, range: [0, 2.08] }], true, 440)
  assert.equal(passages(frames, [0, 3]).length, 2)
  assert.equal(passages(joined, [0, 3]).length, 1)
  assert.equal(evaluate(frames, joined, [0, 3]).summary.targets, 1)
  assert.deepEqual(
    joined.map((f) => f.hz),
    frames.map((f) => f.hz),
  )
  assert.equal(
    passages(
      joined.filter((_, i) => i < 28 || i > 40),
      [0, 3],
    ).length,
    2,
  )
  const split = corrected(frames, [{ action: '내 음표', value: 0, range: [0, 0.32] }], false, 440)
  assert.equal(passages(split, [0, 3]).length, 3)
  assert(!frames.some((f) => f.boundary))
})
test('course time, progress and reversing keyboard pattern', () => {
  for (const minutes of [3, 5, 6, 7, 20, 120])
    for (let day = 1; day <= 30; day++) {
      const b = { ...blank(), minutes }
      const steps = schedule(b, day)
      assert.equal(
        steps.reduce((n, v) => n + v.minutes, 0),
        minutes,
      )
      assert.ok(validCourse({ ...b, course: { day, days: [{ day, steps, done: [1], at: 1 }] } }))
    }
  assert.deepEqual(
    sequence({ ...patternDefault, score: '0', shift: 2, turn: 3, rounds: 5 }).map((n) => n.note),
    [60, 62, 64, 62, 60],
  )
})
test('source-filter contrast keeps fundamental fixed at 160 Hz when shifting F1', () => {
  const d = PitchDetector.forFloat32Array(8192)
  for (const f1 of [300, 700, 1000]) {
    const p = { ...source, width: 0, f1 }
    const sound = synth(p)
    assert.ok(sound.every((n) => Math.abs(n) <= 0.821))
    const f = d.findPitch(sound.slice(12000, 20192), SR)[0]
    assert.ok(Math.abs(f - p.pitch) < 1, String(f))
  }
  assert.notDeepEqual(spectrum({ ...source, f1: 400 }), spectrum(source))
})
test('speech excludes dropouts, distinguish smooth contours from jumps and vibrato', () => {
  const smooth = line(13, (i) => 220 * 2 ** (-0.15 * (1 - i / 12) ** 2))
  assert.equal(contour(smooth)?.name, '올려 붙임')
  assert.equal(contour(line(13, (i) => (i < 5 ? 185 : 220))), undefined)
  assert.equal(
    contour(line(13, (i) => 220 * 2 ** (-0.1 * Math.sin((Math.PI * i) / 12))))?.name,
    '아래로 굴림',
  )
  const wave = line(124, (i) => 220 * 2 ** (0.04 * Math.sin(2 * Math.PI * 5 * i * step)))
  assert.deepEqual(
    gestures(wave, [0, 2]).map((e) => e.name),
    ['주기 진동'],
  )
  assert.equal(
    gestures(
      line(120, () => 220),
      [0, 2],
    ).length,
    0,
  )
  const f = speechStats(
    line(120, (i) => (i < 40 ? 0 : i < 80 ? 164 : 220)),
    [0, 2],
    startingSpeech,
  )
  assert.equal(f[0].count, 80)
  assert.equal(f[0].fraction, 0.5)
  assert.equal(f[0].mean, 192)
  assert.equal(f[1].fraction, 1)
})
test('repeated delayed copies trigger leakage caution, steady tone and unrelated noise do not', () => {
  let seed = 123
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.08
  const ref = Float32Array.from(
    { length: 2 * SR },
    (_, i) => noise() + 0.18 * Math.sin(0.03 * i + 0.000004 * i * i),
  )
  const tone = Float32Array.from(ref, (_, i) => 0.13 * Math.sin(i * 0.03))
  const mic = (samples: Float32Array) => ({ start: 0, samples, frames: [] })
  assert.equal(leakage(mic(tone), tone, 0), undefined)
  assert.equal(leakage(mic(Float32Array.from(ref, noise)), ref, 0), undefined)
  const copy = ref.map((_, i) => 0.45 * (ref[i - 1320] ?? 0) + noise() * 0.04)
  assert.equal(leakage(mic(copy), ref, 0)?.ms, 30)
})
