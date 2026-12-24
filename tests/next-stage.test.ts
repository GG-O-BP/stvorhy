import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkScore, barPositions, type Sheet } from '../src/coach/score.ts'
import {
  auditionTime,
  scoreCut,
  barRange,
  checkFile,
  continuity,
  cutLimits,
  type Rules,
} from '../src/coach/next/audition.ts'
import type { FileInfo } from '../src/coach/next/mediaCut.ts'
const sheet: Sheet = checkScore({
  title: 'A',
  meter: [4, 4],
  changes: [{ at: 9, meter: [3, 4] }],
  tempo: [
    { at: 0, bpm: 60 },
    { at: 9, bpm: 120 },
  ],
  barlines: [0, 1, 5, 9],
  selected: 0,
  parts: [
    {
      name: 'S',
      gain: 0.5,
      notes: [
        { start: 0, end: 1, note: 60 },
        { start: 3, end: 16, note: 62 },
        { start: 17, end: 108, note: 65 },
      ],
    },
  ],
})
test('N103 16 and 32 real bars with pickup, changing time and a hold', () => {
  const pick = barRange(sheet, 0, 16, 1)!
  assert.equal(pick.last, 16)
  assert.deepEqual(pick.beats, [0, 48])
  assert.deepEqual(pick.range, [0, 28.5])
  assert.equal(pick.pickup, true)
  const skip = barRange(sheet, 0, 32, 1, false)!
  assert.equal(skip.last, 33)
  assert.equal(skip.count, 32)
  const excerpt = scoreCut(sheet, barRange(sheet, 1, 16, 1)!.beats, 3)
  assert.equal(barPositions(excerpt).length, 17)
  assert.deepEqual(excerpt.changes, [{ at: 8, meter: [3, 4] }])
  assert.equal(excerpt.parts[0].notes[0].note, 65)
  assert.equal(sheet.parts[0].notes[1].note, 62)
  assert.equal(auditionTime([8, 58], 6, true, 3, 2, 60).total, 61)
  assert.equal(auditionTime([8, 58], 6, false, 3, 2, 60).over, false)
  assert.deepEqual(cutLimits('["a",90,5,true]', 'a'), { limit: 90, inc: true, intro: 5 })
  assert.equal(cutLimits('["a",90,5,true]', 'b').limit, 60)
})
test('N103 omitted measures disappear from score, key, pace and beat count match the retained bars', () => {
  const edited = structuredClone(sheet)
  edited.parts[0].notes[0].chord = 'C/E'
  edited.parts[0].notes[0].grace = [59]
  edited.parts[0].notes[1].end = 5
  edited.parts[0].notes.splice(2, 0, { note: 67, start: 9, end: 12 })
  edited.omitted = [1, 3]
  const selection = barRange(edited, 0, 4, 0.8)!
  assert.equal(selection.last, 6)
  assert.equal(barRange(edited, 1, 3, 1)!.first, 3)
  assert.deepEqual(selection.range, [0, 10])
  const part = scoreCut(edited, selection.beats, 2, 0.8)
  assert.deepEqual(part.barlines, [0, 1, 5, 8, 11])
  assert.deepEqual(
    part.parts[0].notes.map((n) => n.note),
    [62, 67],
  )
  assert.deepEqual(part.parts[0].notes[0].grace, [61])
  assert.match(part.parts[0].notes[0].chord!, /^D\/(F[#♯]|G[b♭])$/)
  assert.deepEqual(part.tempo, [
    { at: 0, bpm: 48 },
    { at: 5, bpm: 96 },
  ])
  assert.deepEqual(part.changes, [{ at: 5, meter: [3, 4] }])
  assert.deepEqual(barRange(part, 0, 4, 1)!.range, selection.range)
  edited.sync = [
    { beat: 0, time: 1 },
    { beat: 9, time: 11 },
    { beat: 18, time: 14 },
  ]
  const aligned = scoreCut(edited, selection.beats)
  assert.deepEqual(aligned.tempo, [
    { at: 0, bpm: 30 },
    { at: 5, bpm: 120 },
  ])
  assert.deepEqual(barRange(edited, 0, 4, 1)!.range, [1, 14])
})
test('N104 duration, orientation, codec, name, separate intro and unobserved continuity all checked', () => {
  const file: FileInfo = {
    start: 0,
    format: 'WebM',
    mime: 'video/webm',
    duration: 91,
    video: { width: 640, height: 360, codec: 'vp8', ok: true },
    audio: [{ codec: 'opus', channels: 1, ok: true }],
  }
  const rules: Rules = {
    limit: 90,
    intro: 'all',
    format: 'webm',
    layout: 'wide',
    codec: 'vp8',
    name: 'a.webm',
    continuous: true,
  }
  assert.deepEqual(checkFile(file, 'a.webm', rules, 3, true).issues, ['time'])
  assert.deepEqual(checkFile(file, 'a.webm', { ...rules, intro: 'omit' }, 3, true).issues, [])
  assert.deepEqual(checkFile(file, 'a.webm', { ...rules, intro: 'omit' }, undefined, undefined).issues, [
    'intro?',
    'time',
    'continuous',
  ])
  assert.deepEqual(
    checkFile(
      file,
      'b.mp4',
      { ...rules, intro: 'separate', format: 'mp4', layout: 'tall', codec: 'avc' },
      2,
      false,
    ).issues,
    ['intro', 'time', 'layout', 'name', 'format', 'codec', 'continuous'],
  )
  assert.deepEqual(checkFile(file, 'a.webm', { ...rules, intro: 'omit' }, 91, true).issues, [
    'intro?',
    'time',
  ])
  assert.equal(continuity('{"capture":1,"uninterrupted":true}'), undefined)
  assert.equal(continuity('{"capture":1,"uninterrupted":false,"marked":true}')?.continuous, false)
})

import { tones, track } from './next-fixtures.ts'
import {
  partNotes,
  choralPractice,
  isChoirScore,
  duetDemo,
  choralDrift,
  cuePair,
  entranceCue,
} from '../src/coach/next/choir.ts'
test('N105 no unison error and no automatic fade on bleed, unreliable input or drifting bar', () => {
  const demo = duetDemo(),
    other = track(tones([60, 62])),
    guide = track(tones([60, 64]))
  const good = choralDrift(demo, other, guide, guide, [0, 3.6], 1, 0, true)
  assert.deepEqual(good.bars, [])
  assert.equal(good.next, 1)
  const drift = choralDrift(demo, other, other, guide, [0, 3.6], 1, 0, true)
  assert.deepEqual(drift.bars, [{ bar: 2, range: [2, 4] }])
  assert.equal(drift.next, 0)
  assert.equal(choralDrift(demo, other, guide, guide, [0, 3.6], 1, 1, false).next, 1)
  guide.frames[1].leak = true
  const leak = choralDrift(demo, other, guide, guide, [0, 3.6], 1, 1, true)
  assert.ok(leak.leak)
  assert.equal(leak.next, 1)
})
test('N105–N106 rebuild just the choir voices in the selected part, tempo, key and pickup', () => {
  const s = duetDemo()
  s.sync = [
    { beat: 0, time: 0.25 },
    { beat: 8, time: 4.25 },
  ]
  const a = choralPractice(s, 0.5, 3, 440)
  assert.equal(isChoirScore(a), true)
  assert.equal(isChoirScore({ ...a, bedName: 'other.wav' }), false)
  assert.ok(a.backing?.slice(24000, 50000).some((x) => Math.abs(x) > 0.02))
  assert.ok(a.guide?.samples.slice(0, 100000).every((x) => x === 0))
  const b = choralPractice({ ...s, selected: 1 }, 0.5, 3, 440)
  assert.ok(b.backing?.slice(0, 100000).every((x) => x === 0))
  assert.ok(b.guide!.samples.slice(24000, 50000).some((x) => Math.abs(x) > 0.02))
  assert.equal(b.lyrics?.cues[0].t, 0.5)
  assert.deepEqual(b.guide!.frames.find((f) => f.hz > 0)?.hz, 440 * 2 ** ((58 - 69) / 12))
  assert.equal(s.selected, 0)
  s.omitted = [0]
  s.sync = undefined
  const n = partNotes(s, 1, 1, 0)
  assert.equal(n[0].i, 3)
  assert.equal(n[0].start, 0)
  assert.equal(choralPractice(s, 1, 0, 440).duration, 2.32)
})
test('N106 cue uses the chosen word, actual rest and pitch in the current key, with a neutral alternate', () => {
  const demo = duetDemo()
  const v = cuePair(demo, 0, 1, 0, 0, 1, 2)!
  assert.equal(v.rest, 0.5)
  assert.equal(v.delay, 1)
  assert.equal(v.target.note, 59)
  assert.equal(entranceCue(v, 440, false)?.before, 1)
  const recorded = { samples: new Float32Array(44100).fill(0.3), frames: [], start: 0 }
  assert.equal(entranceCue(v, 440, false, recorded)?.samples.length, 22050)
  assert.equal(entranceCue(v, 440, false, { ...recorded, start: 0.15 }), undefined)
  assert.equal(entranceCue(v, 440, true)?.before, 0.6)
  demo.parts[0].notes[0].start = 3
  const later = cuePair(demo, 0, 1, 0, 0, 1, 2)!
  assert.equal(later.delay, 1.5)
  assert.equal(later.prompt.label, v.prompt.label)
  assert.equal(later.target.note, v.target.note)
  assert.equal(cuePair(demo, 0, 1, 4, 0, 1, 2), undefined)
})

import {
  anchorPair,
  relativeTempo,
  encodeDuet,
  decodeDuet,
  compatible,
  mixParts,
  lineUp,
  type Ticket,
  type Parcel,
} from '../src/coach/next/exchange.ts'
test('N107 exchange sends no local context, refuses mismatched replies and checks every active part', async () => {
  const x: Ticket = {
    id: crypto.randomUUID(),
    range: [12, 13],
    key: 1,
    rev: '2',
    part: 'A',
    beat: 0.2,
    bpm: 120,
    tempo: 1,
  }
  const pcm = new Float32Array(44100)
  pcm[4200] = 1
  const part: Parcel = { ticket: x, kind: 'answer', mix: false, pcm }
  await assert.rejects(encodeDuet(part, false))
  assert.deepEqual(anchorPair(x), [0.2, 1])
  assert.deepEqual(anchorPair({ ...x, beat: 0.9 }), [0, 0.9])
  assert.equal(relativeTempo([0.1, 0.9], [0.2, 0.95], 1), 0.9375)
  assert.equal(relativeTempo([0.1, 0.9], [0.2, 0.21], 1), undefined)
  const withPrivateFields = { ...x, secret: 'privateName' }
  const data = await encodeDuet({ ...part, ticket: withPrivateFields }, true)
  assert.equal(new TextDecoder().decode(data).includes('privateName'), false)
  const other = await decodeDuet(data)
  assert.equal(other.mix, false)
  assert.equal(compatible(x, other.ticket), true)
  assert.equal(compatible({ ...x, rev: '3' }, other.ticket), false)
  await assert.rejects(lineUp(other, { ...x, key: -1 }, [0, 1], [0, 1]))
  const y = await lineUp(other, x, [0.1, 0.9], [0.15, 0.95])
  assert.ok(y[4200 - 2205] > 0.9)
  const a = { samples: pcm, consent: true },
    b = { samples: y, consent: false }
  assert.equal(mixParts([a, b], true), undefined)
  assert.ok(mixParts([a, b])![1995] > 0.6)
  assert.equal(mixParts([a], true)?.[4200], 1)
  await assert.rejects(decodeDuet(data.slice(0, 30)))
})

import {
  annotatedPart,
  shapeKey,
  unpackPart,
  localVersion,
  type Revision,
} from '../src/coach/next/revisions.ts'
test('N108 conductor patch is scoped to one part, note and revision; a second score cannot inherit it', async () => {
  const s = duetDemo(),
    score = await shapeKey(s)
  const a: Revision = {
    format: 'part/1',
    score,
    id: crypto.randomUUID(),
    part: 0,
    bar: 0,
    index: 0,
    field: 'lyric',
    value: 'あ',
    rev: 1,
  }
  const b = { ...a, id: crypto.randomUUID(), rev: 2, value: 'い' }
  const alt = { ...a, part: 1, id: crypto.randomUUID(), value: 'え' }
  assert.deepEqual(unpackPart(JSON.stringify({ ...a, secret: 'note' }), s, score), a)
  assert.equal(unpackPart(JSON.stringify({ ...a, bar: 1 }), s, score), undefined)
  assert.equal(unpackPart(JSON.stringify(a), s, await shapeKey(sheet)), undefined)
  assert.deepEqual(localVersion(a, [a, b, alt]), [b, a])
  const copy = annotatedPart(s, 0, [a, b, alt], 440)
  assert.equal(copy.lyrics?.cues[0].text, b.value)
  assert.equal(s.parts[0].notes[0].text, undefined)
  assert.equal(copy.sheet?.parts[1].notes[0].text, undefined)
  const one = { ...a, field: 'reading' as const, value: 'earlier' }
  const two = { ...one, value: 'current', rev: 2 }
  const three = { ...a, field: 'mark' as const, value: 'legato', rev: 5 }
  const hold = { ...a, field: 'breath' as const, value: 'hold', rev: 3 }
  const revised = annotatedPart(s, 0, [two, one, three, hold, a], 440)
  assert.equal(revised.lyrics?.cues[0].diction, 'current')
  assert.equal(revised.lyrics?.cues[0].direction, 'legato · current')
  assert.equal(revised.lyrics?.cues[0].breath, 'hold')
  s.omitted = [0]
  s.sync = [
    { beat: 4, time: 0.25 },
    { beat: 8, time: 3 },
  ]
  const later = annotatedPart(s, 0, [one, { ...two, index: 1, bar: 1 }], 440, 0.5, 1)
  assert.equal(later.lyrics?.cues[0].t, 0.5)
  assert.equal(later.lyrics?.cues[0].direction, 'current')
  assert.deepEqual(later.sheet?.omitted, [0])
})

import {
  barGrid,
  barPlan,
  barJump,
  chordPro,
  stagePlan,
  stageCopy,
  lyricVersion,
  checkStage,
  stageLines,
  validStage,
  type SetEntry,
} from '../src/coach/next/stage.ts'
import { privateOutputs } from '../src/audio/stageSound.ts'
import { song as fakeSong, take as fakeTake } from './next-fixtures.ts'
const show: SetEntry = { id: 'a', name: 'A', cue: '', range: [0, 8], take: 'v' }
test('N109 preflight reopens both edges, detects missing media or short backing, keeps mic and private notes out', () => {
  const song = fakeSong([57, 59, 58, 60])
  song.backing = new Float32Array(44100 * 8).fill(0.3)
  song.lyrics = { language: 'ja', cues: [{ text: 'あ', t: 0.1, kana: 'あ', diction: 'hidden' }] }
  const x = stageCopy(song)
  assert.ok(!x.guide && !x.student && !x.lyrics?.cues[0].diction)
  assert.equal(lyricVersion(song), lyricVersion(x))
  song.lyrics.cues[0].kana = 'い'
  assert.notEqual(lyricVersion(song), lyricVersion(x))
  const status = checkStage(song, fakeTake(), [0, 7])
  assert.ok(status.ok)
  assert.equal(status.last?.length, 3 * 44100)
  assert.equal(checkStage(undefined, fakeTake(), [0, 1]).ok, false)
  assert.equal(checkStage({ ...song, backing: undefined }, fakeTake(), [0, 1]).ok, false)
  assert.equal(checkStage(song, fakeTake(), [0, 8]).ok, false)
  const shifted = checkStage(song, { ...fakeTake(), offset: 0.1 }, [0, 7])
  assert.equal(shifted.first?.length, 3 * 44100)
  assert.equal(shifted.first?.[4409], 0)
  assert.ok(shifted.first?.[4410])
  song.backing.fill(0, 44100, 6 * 44100)
  assert.equal(checkStage(song, fakeTake(), [1, 6]).reason, 'silent')
  song.backing[Math.round(3.5 * 44100)] = NaN
  assert.equal(checkStage(song, fakeTake(), [0, 7]).ok, false)
})
test('N110 output identity rejects default aliases and inaccessible devices', () => {
  const item = (id: string, group: string) => ({
    deviceId: id,
    groupId: group,
    label: 'A',
    kind: 'audiooutput' as const,
  })
  assert.deepEqual(
    privateOutputs([
      item('default', 'A'),
      item('duplicate', 'A'),
      item('mono', ''),
      item('monitor', 'B'),
    ]).options.map((x) => x.deviceId),
    ['monitor'],
  )
  assert.deepEqual(privateOutputs([item('', ''), item('monitor', 'B')]).options, [])
})
test('N110 a synthetic default must be resolved before the private sound check', () => {
  const sink = (deviceId: string, groupId = deviceId, label = deviceId) => ({
    kind: 'audiooutput' as const,
    deviceId,
    groupId,
    label,
  })
  const outputs = [
    sink('default'),
    sink('communications'),
    sink('room'),
    sink('room-alias', 'room'),
    sink('ear'),
  ]
  assert.equal(privateOutputs(outputs).identify, true)
  assert.deepEqual(privateOutputs(outputs).options, [])
  assert.deepEqual(privateOutputs(outputs, 'missing').options, [])
  assert.deepEqual(
    privateOutputs(outputs, 'room').options.map((x) => x.deviceId),
    ['ear'],
  )
  assert.deepEqual(privateOutputs(outputs.slice(0, -1), 'room').options, [])
  assert.deepEqual(
    privateOutputs([sink('default'), sink('room'), sink('ear', 'ear', '')], 'room').options,
    [],
  )
  assert.deepEqual(
    privateOutputs([sink('room'), sink('ear')]).options.map((x) => x.deviceId),
    ['ear'],
  )
})
test('N111 bar changes: advance on the next actual downbeat and wait on the last boundary', () => {
  const plan = stagePlan(show)
  const bars = barGrid({ ...fakeSong([57]), sheet }, show.range, plan)
  assert.deepEqual(bars, [0, 1, 5, 8])
  assert.equal(barPlan({ ...plan, bridge: 3.2 }, bars).bridge, 5)
  const skipped = barGrid({ ...fakeSong([57]), sheet: { ...sheet, omitted: [1] } }, show.range, plan)
  assert.deepEqual(skipped, [0, 1, 5, 6.5, 8])
  assert.equal(barJump(bars, plan, 'chorus', 1.3)?.at, 5)
  assert.equal(barJump(bars, plan, 'wait', 5)?.at, 8)
  assert.equal(barJump(bars, plan, 'bridge', 8.1), undefined)
  assert.ok(!validStage({ ...plan, beats: 0 }))
})
test('N112 ChordPro transposes only chord symbols, including slash bass; English and comments unchanged', () => {
  const sample = '{comment: A B}\n[C/E] ABC [Dm] DEF\n{time: 2}\n[G7]'
  const parsed = chordPro(sample, 2, [0, 3], [0, 8])
  assert.deepEqual(parsed[0], { time: 0, words: ' ABC  DEF', chords: ['D/F#', 'Em'], note: 'A B' })
  assert.equal(parsed[1].time, 2)
  const ext = chordPro(
    '{time: 0:02.50}\n{comment: Dm}\n[B♭maj13/F] ABC [Bridge] [F#m7(♭5)] [G7(#11)] [N.C.]',
    2,
  )
  assert.deepEqual(ext[0].chords, ['Cmaj13/G', 'G#m7(♭5)', 'A7(#11)', 'N.C.'])
  assert.equal(ext[0].note, 'Dm')
  assert.equal(ext[0].time, 2.5)
  assert.ok(ext[0].words.includes('ABC [Bridge]'))
  assert.deepEqual(
    stageLines({ ...stagePlan(show), key: 1, chords: sample }, fakeSong([57]), show.range, 3),
    parsed,
  )
})
