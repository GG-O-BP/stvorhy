import test from 'node:test'
import assert from 'node:assert/strict'
import { freq } from '../src/audio/core.ts'
import { conditions, tones, song, take, track } from './next-fixtures.ts'
import { meterDefault } from '../src/coach/meter.ts'
import { checkScore } from '../src/coach/score.ts'
import {
  missedPairs,
  resumePair,
  freshSight,
  melodyKey,
  dictationRhythm,
  pairTones,
  sungInterval,
  dictate,
  dictateTones,
  checkDictation,
  tapsOnGrid,
  defaults,
  sight,
  sightMetrics,
  notationLayers,
  offsetModel,
  accents,
  timeErrors,
  meterFromSheet,
  tapPattern,
  vowelTimes,
  intervals,
  tuningCents,
  chordRole,
  HummingRound,
} from '../src/coach/next/musical.ts'
test('N073 repeated pitch errors, but never a pure onset delay. Ear and production independent', () => {
  const a = take('a', conditions([0, 3.6])),
    b = take('b', conditions([0, 3.6]))
  const s = song([60, 65], [60, 64])
  assert.equal(missedPairs(a, [{ take: a, song: s }], [0, 3.6]).length, 0)
  const skips = missedPairs(
    a,
    [
      { take: a, song: s },
      { take: b, song: s },
    ],
    [0, 3.6],
  )
  assert.deepEqual(skips[0]?.notes, [60, 65])
  const late = song([60, 65])
  late.student!.frames.forEach((f) => (f.t += 0.14))
  assert.equal(
    missedPairs(
      a,
      [
        { take: a, song: late },
        { take: b, song: late },
      ],
      [0, 3.6],
    ).length,
    0,
  )
  const t = track(tones([60, 64], 0.8, 50))
  assert.equal(sungInterval(t, pairTones([60, 65]), 440), -100)
})
test('N074 ties join a single sustained note. Rearticulations remain separate', () => {
  const q = dictate({ bars: 3, scale: 1, root: 60, rest: true, tie: true, pickup: true }, 3)
  assert.ok(q.some((x) => x.kind === 'tie') && q.some((x) => x.kind === 'rest') && q[0].bar === -1)
  const first = q[0]
  assert.equal(dictateTones([first, first], 100).length, 2)
  assert.equal(dictateTones([first, { ...first, kind: 'tie' }], 100).length, 1)
  assert.deepEqual(
    checkDictation(
      q,
      q.map((x) => (x.kind === 'note' ? String(x.note) : x.kind)),
    ),
    [],
  )
  assert.deepEqual(tapsOnGrid([7, 7.5, 8.5], 0.5, 8), [0, 1, 3])
})
test('N075 equal difficulty, distinct unseen melodies with fixed distribution across meters', () => {
  for (const meter of [3, 4, 6]) {
    const d = { ...defaults, meter }
    const samples = Array.from({ length: 12 }, (_, i) => sight(d, i + 1, 90)!)
    const rhythms = new Set<string>(),
      melodies = new Set<string>()
    for (const sheet of samples) {
      checkScore(sheet)
      assert.deepEqual(sightMetrics(sheet), d)
      melodies.add(sheet.parts[0].notes.map((v) => v.note).join(','))
      rhythms.add(
        sheet.parts[0].notes
          .map((v) => v.end - v.start)
          .sort()
          .join(','),
      )
    }
    assert.equal(rhythms.size, 1)
    assert.equal(melodies.size, samples.length)
  }
  assert.equal(sight({ ...defaults, high: 62 }, 11, 90), undefined)
})
test('N076 same degree in another octave and movable do after modulation', () => {
  const a = notationLayers(60, 60, 1),
    b = notationLayers(72, 60, 2),
    c = notationLayers(62, 62, 0.5)
  assert.notEqual(a.numeric, b.numeric)
  assert.equal(a.movable, c.movable)
  assert.notEqual(a.fixed, c.fixed)
  assert.equal(c.length, '_')
  assert.equal(b.octave, 1)
})
test('N077 early constant offset vs rushing, latency unknown hides absolute origin', () => {
  const early = offsetModel([-40, -40, -40, -40], true)!
  assert.equal(early.offset, -40)
  assert.equal(early.slope, 0)
  const faster = offsetModel([-40, -50, -60, undefined, -80], false)!
  assert.equal(faster.offset, undefined)
  assert.equal(faster.slope, -10)
  assert.equal(faster.values[0].y, 0)
})
test('N078 compound beats, grouped accents, correctly timed swing and alternating omissions', () => {
  const pattern = (group: string) => accents({ ...meterDefault, group, unit: 8, bars: 1 }, 0.66, 'none')
  const strong = (g: string) =>
    pattern(g)
      .rows.filter((x) => x.kind === 'strong')
      .map((x) => x.t)
  assert.notDeepEqual(strong('2+2+3'), strong('3+2+2'))
  const times = pattern('3+3').rows.map((x) => x.t)
  assert.ok(timeErrors(times, times).every((v) => v === 0))
  assert.ok(times[1] > times[2] / 2)
  const muted = accents({ ...meterDefault, group: '4', bars: 3 }, 0.5, 'cycle').rows.filter((x) => x.muted)
  assert.deepEqual([...new Set(muted.map((x) => x.kind))], ['strong', 'weak', 'inner'])
})
test('N079 keyboard intervals independent of mic latency, missing vowel stays blank', () => {
  assert.deepEqual(tapPattern([1, 1.5, 2, 2.5], [20, 20.5, 21.01]), [0, 10, undefined])
  const s = song([60, 62])
  s.lyrics = {
    language: 'ja',
    cues: [
      { t: 0, text: 'あ' },
      { t: 2, text: 'い' },
    ],
  }
  const list = vowelTimes(s, [0, 3.6])
  assert.equal(list.length, 2)
  assert.equal(list[0].actual, undefined)
})
test('N080 5/4 and equal major third are different, octave survives either tuning', () => {
  const idx = intervals.findIndex((x) => x[0] === 4)
  assert.equal(tuningCents(idx, false), 400)
  assert.ok(Math.abs(tuningCents(idx, true) - 386.314) < 0.01)
  assert.equal(tuningCents(5, true), 1200)
})
test('N081 same C is root of C and outside G7. Alternative resolutions are retained', () => {
  assert.equal(chordRole(60, 'C').position, 0)
  const tension = chordRole(60, 'G7')
  assert.equal(tension.core, false)
  assert.ok(tension.targets.includes(59) && tension.targets.includes(62))
})
test('N082 hum holds respect bounds, silence pauses once, subsequent voice resumes', () => {
  const game = new HummingRound([58, 60], 20, 32)
  assert.ok(game.targets.every((v) => v >= 58 && v <= 60))
  const fs = tones([60]).map((f) => ({ ...f, hz: 0 }))
  game.update(fs, 440)
  assert.equal(game.index, 0)
  assert.ok(game.paused)
  assert.equal(game.rests, 1)
  fs.push(...tones([60], 2, 31).map((f) => ({ ...f, hz: freq(game.targets[0]) })))
  game.update(fs, 440)
  assert.equal(game.index, 1)
  assert.ok(!game.paused)
})

test('N073 keep the original pair for a short lyrics retry. Never report a leaked interval', () => {
  const answer = {
    author: 'answer',
    id: 'e',
    tool: 'N073',
    range: [0.2, 3.8] as [number, number],
    at: 0,
    tempo: 1,
    key: 0,
    tag: '✓',
    values: [2, 60, 62, -80, 2],
    text: 'あ い',
  }
  assert.deepEqual(resumePair(answer, [0, 11])?.notes, [60, 62])
  assert.equal(resumePair(answer, [0, 1]), undefined)
  const t = track(tones([60, 62], 0.8, 50))
  t.frames.slice(50).forEach((f) => (f.leak = true))
  assert.equal(sungInterval(t, pairTones([60, 62]), 440), undefined)
})
test('N074 score new attacks separately from the typed pitches, skip missing rhythm', () => {
  const slots = dictate({ bars: 3, scale: 2, rest: true, tie: true, root: 60, pickup: true }, 44)
  const taps = slots.flatMap((v, i) => (v.kind === 'note' ? [i] : []))
  assert.equal(dictationRhythm(slots, []), undefined)
  assert.ok(dictationRhythm(slots, taps)?.every((x) => x.matched))
  const plusTie = [...taps, slots.findIndex((x) => x.kind === 'tie')]
  assert.equal(dictationRhythm(slots, plusTie)?.filter((x) => !x.matched).length, 1)
})
test('N075 never recycle a melody after changing duration or if no other pitches fit', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 12; i++) {
    const id = freshSight(defaults, 2, 90, seen)!
    assert.notEqual(id, undefined)
    const notes = sight(defaults, id, 90)!.parts[0].notes
    const key = melodyKey(notes.map((n) => [n.note, n.start + 1, n.end + 1].join(',')).join('/'))
    assert.ok(!seen.has(key))
    seen.add(key)
  }
  const d = { ...defaults, high: 62, leap: 2, accidentals: 0 }
  const only = sight(d, 12, 90)!
    .parts[0].notes.map((n) => n.note)
    .join('/')
  assert.equal(freshSight(d, 19, 80, new Set([only])), undefined)
})

test('N078 missing swung subdivision cannot consume a neighboring onset. Read changes as a common unit', () => {
  assert.deepEqual(timeErrors([0, 0.096, 0.18], [0, 0.08, 0.1, 0.18]), [0, undefined, -4, 0])
  const s = sight(defaults, 28, 120)!
  s.meter = [3, 4]
  s.changes = [{ at: 3, meter: [6, 8] }]
  assert.deepEqual(meterFromSheet(s, [0, 4.5], 1), { group: '2+2+2 3+3 3+3', bars: 3, unit: 8, bpm: 120 })
  assert.deepEqual(meterFromSheet(s, [3, 6], 0.5), { group: '3+3', bars: 1, unit: 8, bpm: 60 })
  s.barlines = [0, 0.5, 3]
  assert.equal(meterFromSheet(s, [0, 0.2], 1)?.group, '1')
})

test('N082 short gaps do not complete a sustained target or count as long rests', () => {
  const game = new HummingRound([60, 62], 12, 501)
  assert.ok(game.targets.every((v, i) => !i || game.targets[i - 1] !== v))
  const frame = tones([game.targets[0]], 2, 16)
  const gap = tones([60], 2, 7).map((f) => ({ ...f, hz: 0 }))
  const combined = [...frame, ...gap, ...frame]
  game.update(combined, 440)
  assert.equal(game.index, 0)
  assert.equal(game.rests, 0)
  game.update([...combined, ...frame.slice(0, 13)], 440)
  assert.equal(game.index, 1)
  assert.equal(game.cents, undefined)
})
