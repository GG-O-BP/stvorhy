import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SR, step, freq, type Frame } from '../src/audio/core.ts'
import { harmony, transposeProgression } from '../src/coach/tools/music.ts'
import { voicing, chordCandidates, swapLead } from '../src/coach/next/soundstage.ts'
import {
  splitWindows,
  stemLength,
  spectralSplit,
  estimateSplit,
  fitsAvailable,
} from '../src/audio/stemSplit.ts'
import {
  alignBars,
  adjustBar,
  mappedSheet,
  probeChanges,
  residuals,
  initialAnchors,
  savedAnchors,
} from '../src/coach/next/alignment.ts'
import {
  checkScore,
  audioClock,
  linkedNotes,
  type Sheet,
  exportMidi,
  midiSheet,
  renderScore,
} from '../src/coach/score.ts'
import { deskew, detected, countBars, imageScore } from '../src/coach/next/scoreImage.ts'
import { scoreDiff } from '../src/coach/next/scoreAudit.ts'
import { Accompanist } from '../src/coach/follow.ts'
import { validMap } from '../src/coach/followMap.ts'
import { realign } from '../src/coach/tools/arrange.ts'
import { tones, song } from './next-fixtures.ts'

test('N093 triad, major seventh and inversion use distinct bass and pitch sets', () => {
  assert.deepEqual(voicing('C').classes, [0, 4, 7])
  assert.deepEqual(voicing('Cmaj7').classes, [0, 4, 7, 11])
  assert.equal(voicing('C/E').low, 40)
  assert.equal(transposeProgression('C/E F#sus2/C#', 2), 'D/F# G#sus2/D#')
  for (const name of ['C', 'Cmaj7', 'C/E']) {
    const { low, voices } = voicing(name)
    const result = chordCandidates(harmony([low, ...voices], 1), [0, 1], 0)
    assert.equal(result.options[0]?.name, name)
  }
  const thin = chordCandidates(harmony([48, 55], 1), [0, 1], 0)
  assert.ok(thin.uncertain && thin.options.length > 1 && thin.options.every((x) => !x.name.includes('7')))
})
test('N094 chunk overlap and last partial block retain every sample, optional storage is independent', async () => {
  const x = Float32Array.from({ length: stemLength + 201 }, (_, i) => 0.5 * Math.sin(i * 0.1))
  let blocks = 0
  const tracks = await splitWindows(
    x,
    async (data) => {
      blocks++
      const dst = new Float32Array(12 * stemLength)
      dst.set(data)
      return dst
    },
    () => {},
  )
  assert.equal(blocks, estimateSplit(x.length / SR).chunks)
  assert.ok(tracks.every((t) => t.length === x.length))
  assert.ok(x.every((v, i) => Math.abs(v - tracks[0][i]) < 1e-6))
  const sub = x.slice(0, SR / 4)
  const [d, b, r] = spectralSplit(sub, () => {})
  assert.ok(sub.every((v, i) => Math.abs(v - d[i] - b[i] - r[i]) < 1e-6))
  assert.equal(fitsAvailable(136428532, { quota: 10e6, usage: 9e6 }), false)
})
test('N095 undoable two-second octave swap keeps the sum of lead and bed and the rest of the score', () => {
  const s = song([69, 69])
  const original = (s.guide!.samples = harmony([69], s.duration))
  s.backingVocals = harmony([81], s.duration)
  s.backing = s.backingVocals.slice()
  const repair = swapLead(s, [0.5, 2.5], 0, 'swap')!
  const k = SR + 87
  assert.ok(Math.abs(repair.guide.samples[k] - s.backing[k]) < 1e-6)
  assert.ok(Math.abs(repair.backing![k] - original[k]) < 1e-6)
  assert.equal(repair.guide.samples[100], original[100])
  assert.equal(repair.guide.samples[k + 2 * SR], original[k + 2 * SR])
  assert.notEqual(repair.uid, s.uid)
  const omit = swapLead(s, [0.5, 2.5], 0, 'exclude')!
  assert.equal(omit.guide.samples, original)
  assert.equal(omit.guide.frames[60].hz, 0)
  assert.equal(s.guide!.frames[60].hz, 440)
  assert.equal(swapLead(s, [0.5, 2.5], 0, 'swap', null), undefined)
  assert.equal(swapLead(s, [0.5, 2.5], 0, 'swap', original.slice(0, SR * 3)), undefined)
  assert.equal(swapLead(s, [0.5, 2.5], 0, 'exclude', null)?.backingVocals, undefined)
  assert.equal(swapLead(s, [0.5, 2.5], 0.6, 'swap'), undefined)
  s.backing = s.backing.slice(0, -1)
  const almost = swapLead(s, [0, s.duration], 0, 'swap')!
  assert.equal(almost.backingVocals?.length, s.backing.length)
  assert.ok(almost.guide.samples.every(Number.isFinite))
  assert.equal(almost.guide.samples.at(-1), original.at(-1))
})
const material = (notes: number[]): Sheet =>
  checkScore({
    title: '♪',
    meter: [2, 4],
    tempo: [{ at: 0, bpm: 60 }],
    parts: [{ gain: 0.65, name: 'A', notes: notes.map((note, i) => ({ note, start: i, end: i + 0.82 })) }],
    selected: 0,
  })
test('N096 skipped verse, locked pickup and final ritardando are not treated as the same stretch', () => {
  const sheet = material([60, 62, 67, 71, 65, 64, 69, 63])
  sheet.sync = [{ beat: 0, time: 0.25, locked: true }]
  const frames: Frame[] = []
  for (const [n, at, d] of [
    [60, 0.2, 0.87],
    [62, 1.2, 0.81],
    [65, 2.2, 0.8],
    [64, 3.2, 0.85],
    [69, 4.2, 1.05],
    [63, 5.6, 1.4],
  ]) {
    frames.push(...tones([n], 2, Math.floor(d / step)).map((f) => ({ ...f, t: f.t + at })))
  }
  const bars = alignBars(sheet, frames, [0, 8])
  assert.ok(bars[1].skip)
  const next = mappedSheet(sheet, bars),
    at = audioClock(next)
  assert.equal(at(0), 0.25)
  assert.equal(at(2), at(4))
  assert.ok(Math.abs(at(1) - 1.225) < 1e-7)
  assert.equal(at(3.25), at(4))
  assert.equal(at(4.5), 2.7)
  assert.equal(adjustBar(bars, 0, { time: 0.9 })[0].time, 0.25)
  assert.equal(adjustBar(bars, 1, { skip: false })[1].time, 1.225)
  const moved = adjustBar(bars, 2, { time: 2.34 })
  assert.equal(moved[1].time, 2.34)
  assert.equal(bars[1].time, 2.2)
  assert.equal(at(4), 2.2)
  assert.ok(at(8) > 6.9)
  assert.equal(sheet.sync.length, 1)
  assert.throws(() =>
    mappedSheet(
      sheet,
      bars.map((p) => ({ ...p, time: p.time + 1 })),
    ),
  )
})
test('N097 interior residual measured separately and invalid anchors rejected before rendering', async () => {
  const points = [
    { bar: 0, audio: 0 },
    { bar: 2, audio: 2.4 },
  ]
  const part = residuals(points, [1.22], [1])[0]
  assert.equal(part.values[0].before, 220)
  assert.equal(part.values[0].after, 17)
  assert.ok(part.large)
  for (const pair of [
    [points[1], points[0]],
    [points[0], { bar: 0.002, audio: 0.003 }],
  ]) {
    assert.ok(!probeChanges(pair, 3, 3))
    await assert.rejects(() => realign(new Float32Array(3 * SR), pair, 3))
  }
})
test('N098 a tilted staff has an estimated correction. Unconfirmed symbols are never silently rests', () => {
  const w = 420,
    h = 140
  const staff = (deg: number) => {
    const x = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) {
        const y = j - Math.round(i * Math.tan((Math.PI * deg) / 180))
        if ((y >= 30 && y <= 70 && !(y % 10)) || Math.hypot(i - 130, y - 70) < 6)
          x.fill(0, 4 * (i + j * w), 4 * (i + j * w) + 3)
      }
    return x
  }
  assert.ok(Math.abs(deskew(staff(5), w, h) + 5) < 0.3)
  const marks = detected(staff(0), w, h)
  assert.equal(marks[0].note, 64)
  assert.ok(countBars(marks, 4)[0].off)
  assert.ok(!imageScore('♪', marks, 1, 80, 0, true))
  marks[0].checked = true
  marks.push({ ...marks[0], x: 200, kind: 'unknown' })
  assert.ok(!imageScore('♪', marks, 1, 80, 0, true))
  marks[1].kind = 'rest'
  assert.ok(!imageScore('♪', marks, 2, 80, 0, false))
  const s = imageScore('♪', marks, 2, 80, 0, true)!
  assert.equal(s.parts[0].notes.length, 1)
})
test('N099 imported MIDI preserves note lyrics, flags off-grid timing and missing grace notes. External shift identified.', () => {
  const a = material([60, 62, 64])
  Object.assign(a.parts[0].notes[0], { text: 'あ', grace: [61] })
  const b = midiSheet(exportMidi(a), a.title)
  assert.deepEqual(
    scoreDiff(a, b).map((x) => x.what),
    ['duration', 'ornament', 'duration', 'duration'],
  )
  const grid = material([60, 62])
  for (const n of grid.parts[0].notes) n.end = n.start + 0.875
  assert.deepEqual(scoreDiff(grid, midiSheet(exportMidi(grid), grid.title)), [])
  b.parts[0].notes[1].start += 0.25
  b.parts[0].notes[0].text = ''
  b.parts[0].notes.pop()
  const what = scoreDiff(a, b).map((x) => x.what)
  for (const v of ['notes', 'text', 'start', 'duration']) assert.ok(what.includes(v as 'notes'))
})
test('N100 manual hold rejects microphone attacks. No advance on timeout. Explicit re-entry restores rate.', () => {
  const src = song([60, 62, 64])
  const plan = {
    points: [{ at: 0.5, hz: freq(60), manual: true, label: 'hold' }],
    limit: 1,
    silent: false,
    stopOnLimit: true,
    resumeCode: 'KeyF',
  }
  const follow = new Accompanist(src, [0, 5], 0, plan)
  follow.render(0.74)
  assert.equal(follow.position, 0.5)
  follow.song.student = {
    start: 0,
    samples: new Float32Array(),
    frames: tones([60], 0, 15).map((f) => ({ ...f, t: 0.64 + f.t })),
  }
  follow.render(1.22)
  assert.equal(follow.position, 0.5)
  follow.render(3)
  assert.equal(follow.position, 0.5)
  assert.ok(follow.finished)
  follow.seal(follow.song.duration)
  assert.ok(validMap(follow.song.follow!))
  assert.equal(follow.song.follow?.waits?.[0].exit, 'limit')
  assert.equal(follow.song.follow?.waits?.[0].label, 'hold')
  assert.equal(follow.song.follow?.waits?.[0].manual, true)
  const live = new Accompanist(src, [0, 5], 0, plan)
  live.render(0.8)
  live.continue()
  live.toggleTracking()
  live.render(1.25)
  assert.ok(live.position > 0.8 && live.fixed && live.follower.rate === 1)
})

import {
  layout,
  stageVersion,
  stageScore,
  stageFiles,
  migrated,
  versionSlots,
  transfers,
  rangeIn,
  noteSettings,
  parsePieces,
  type Version,
} from '../src/coach/next/versions.ts'
test('N101 triple chorus all ordered exports and shifted lyrics references preserve input', () => {
  const a = song([64, 67, 69])
  a.lyrics = { language: 'ja', cues: [{ t: 2.5, text: 'あ', marks: [2.5], vowel: 2.6, locked: true }] }
  a.backing = harmony([48], a.duration)
  a.guide!.samples = harmony([64], a.duration)
  const parts = [{ range: [2, 3.25] as [number, number], label: 'B' }]
  const order = layout([...parts, ...parts, ...parts], a.duration)
  const v = stageVersion(a, order, 0)
  assert.deepEqual(
    v.lyrics?.cues.map((x) => x.t),
    [0.5, 1.75, 3],
  )
  assert.deepEqual(
    v.lyrics?.cues.map((x) => x.marks),
    [[0.5], [1.75], [3]],
  )
  assert.equal(a.lyrics.cues[0].t, 2.5)
  assert.notEqual(v.uid, a.uid)
  const out = stageFiles(v, order, 440, { samples: a.backing, offset: 0 })
  assert.equal(Object.keys(out).length, 6)
  for (const key of Object.keys(out).filter((x) => x.endsWith('wav'))) {
    const x = out[key],
      info = new DataView(x.buffer, x.byteOffset, x.byteLength)
    assert.equal(info.getUint32(40, true) / info.getUint16(32, true), Math.round(3.75 * SR))
  }
  assert.equal(new TextDecoder().decode(out['05-lyrics.lrc']).split('\n').length, 3)
  assert.equal(parsePieces('[{"range":[0,-1],"label":"x"}]', 8), undefined)
})
test('N102 a longer intro shifts locked cues, sections and holds in the copy only; gaps require a decision', () => {
  const a: Version = {
    song: song([60, 62, 64]),
    setting: {
      key: 0,
      tempo: 1,
      bpm: 120,
      count: 1,
      range: [0, 5.6],
      source: 'song',
      title: 'A',
      mix: { guide: 1, backing: 1, student: 0 },
      offset: 0,
    },
  }
  a.song.lyrics = {
    language: 'ja',
    cues: [
      { t: 0.5, text: 'あ', locked: true, marks: [0.5] },
      { t: 2.5, text: 'い' },
    ],
  }
  const b: Version = {
    song: {
      uid: 'new',
      duration: 7.6,
      name: 'B',
      kind: 'MR',
      backing: new Float32Array(7.6 * SR),
      lyrics: { language: 'ja', cues: [{ t: 2.5, text: 'え' }] },
    },
    setting: { ...a.setting, title: 'B', source: 'new' },
  }
  const slots = versionSlots(a, b, { shift: 2, speed: 1 })
  assert.equal(transfers(a, b, slots)[0].conflict!.text, 'え')
  assert.equal(migrated(a, b, slots, new Set([])).lyrics?.cues[0].text, 'え')
  const out = migrated(a, b, slots, new Set([0, 1]))
  assert.deepEqual(out.lyrics!.cues[0].marks, [2.5])
  assert.equal(out.guide!.start, 2)
  assert.equal(a.song.lyrics.cues[0].t, 0.5)
  const task = {
    ...a.setting,
    range: [0.5, 1.25] as [number, number],
    goal: 'A',
    criteria: 'B',
    id: 'old',
    repeats: 1,
    due: '',
    submission: 'original',
  }
  const newNote = noteSettings([task], a, slots, b.setting)[0]
  assert.deepEqual(newNote.copy?.range, [2.5, 3.25])
  assert.equal(task.submission, 'original')
  slots[1].dest = undefined
  assert.equal(rangeIn(slots, [0.5, 2.5]), undefined)
  assert.equal(transfers(a, b, slots)[1].moved, undefined)
})

test('N096 locked positions constrain matching even when two verses repeat the same pitches', () => {
  const sheet = material([60, 62, 60, 62, 64, 65])
  sheet.sync = [{ beat: 2, time: 2.12, locked: true }]
  const frames = tones([60, 62, 64, 65], 1, 49).map((x) => ({ ...x, t: x.t + 0.12 }))
  const result = alignBars(sheet, frames, [0, 4.2])
  assert.ok(!result[0].skip)
  assert.equal(result[1].time, 2.12)
  assert.equal(result[2].time, 2.12)
  assert.throws(() => mappedSheet(sheet, result))
  const unlocked = adjustBar(result, 1, { skip: true })
  assert.equal(unlocked[1].locked, true)
  assert.ok(!unlocked[1].skip)
})
test('N097 store the song and backing clocks separately including both signs of offset', async () => {
  const a = initialAnchors(2, 3, 0.25)
  assert.deepEqual(a, [
    { bar: 0.25, audio: 0 },
    { bar: 2.25, audio: 2 },
  ])
  const b = initialAnchors(3, 2, -0.25)
  assert.deepEqual(b, [
    { bar: 0, audio: 0.25 },
    { bar: 2, audio: 2.25 },
  ])
  assert.deepEqual(savedAnchors(JSON.stringify(b)), b)
  for (const bad of ['[]', 'bad', '[null,{}]', JSON.stringify([...a, ...b])])
    assert.equal(savedAnchors(bad), undefined)
  const x = new Float32Array(SR * 2)
  x[0] = 0.5
  x[SR] = 0.25
  const aligned = await realign(x, a, 3)
  assert.equal(aligned[SR / 4], 0.5)
  assert.equal(aligned[(SR * 5) / 4], 0.25)
  assert.ok(
    probeChanges(
      [
        { bar: 1, audio: 1 },
        { bar: 1.025, audio: 1.025 },
      ],
      2,
      2,
    ),
  )
})

test('N098 trailing rests must be confirmed even when an entire measure is absent in one part', () => {
  const x = { x: 1, y: 1, part: 0, bar: 0, beats: 4, kind: 'note' as const, checked: true, note: 60 }
  const rows = [x, { ...x, part: 1 }, { ...x, part: 1, bar: 1 }]
  assert.equal(countBars(rows, 4)[1].off, true)
  assert.equal(imageScore('♪', rows, 4, 90, 0, true), undefined)
  const score = imageScore('♪', [...rows, { ...x, bar: 1, kind: 'rest' }], 4, 90, 0, true)!
  assert.deepEqual(score.barlines, [0, 4, 8])
  assert.deepEqual(
    score.parts.map((p) => p.notes.length),
    [1, 2],
  )
})
test('N099 consecutive omissions, same-size sync edits and unchanged following notes', () => {
  const s = material([60, 62, 63, 64, 65])
  const b = structuredClone(s)
  b.parts[0].notes.splice(1, 2)
  s.sync = [{ beat: 0, time: 0.1 }]
  b.sync = [{ beat: 0, time: 0.2 }]
  for (const diff of [scoreDiff(s, b), scoreDiff(b, s)]) {
    assert.deepEqual(
      diff.map((x) => x.what),
      ['sync', 'notes', 'notes', 'notes'],
    )
    assert.deepEqual(
      diff.slice(-2).map((x) => x.index),
      [1, 2],
    )
  }
})

test('N101 changing focus in a two-part score excludes that part even when the old backing contains it', () => {
  const sheet = material([60, 60])
  sheet.parts.push({
    ...sheet.parts[0],
    name: 'second',
    notes: sheet.parts[0].notes.map((n) => ({ ...n, note: 69, text: 'あ' })),
  })
  const src = renderScore(sheet, 440)
  const order = layout([{ label: 'first', range: [0, 1.82] }], src.duration)
  const next = stageScore(src, order, 0, 1, 1, 0, 440)
  const first = stageVersion({ ...src, backing: undefined }, order, 0).guide!
  assert.deepEqual(
    next.lyrics?.cues.map((x) => x.text),
    ['あ', 'あ'],
  )
  assert.equal(next.guide?.frames[3].hz, 440)
  assert.deepEqual(
    next.backing,
    first.samples.map((v) => v * sheet.parts[0].gain),
  )
  assert.notDeepEqual(stageScore(src, order, 0, 1, 1, 0, 440, true).backing, next.backing)
  const boundary = 0.123456
  const pinned = song([60])
  pinned.lyrics = { language: 'ja', cues: [{ t: boundary, text: 'あ' }] }
  pinned.guide!.frames[0].t = boundary
  const exact = stageVersion(pinned, layout([{ label: 'X', range: [boundary, 0.65] }], pinned.duration), 0)
  assert.ok(exact.lyrics!.cues[0].t < 1 / SR)
  assert.ok(exact.guide!.frames[0].t < 1 / SR)
})

test('N124 attached score uses the recording clock, key, pickup, grace notes and omitted bars', () => {
  const sheet = material([60, 62, 64, 65, 67, 69])
  sheet.omitted = [1]
  sheet.sync = [{ beat: 0, time: 0.5 }]
  sheet.parts[0].notes[4].grace = [66]
  const notes = linkedNotes(sheet, 0.5, 2)()
  assert.deepEqual(
    notes.map((x) => x.note),
    [62, 64, 68, 69, 71],
  )
  assert.deepEqual(
    notes.map((x) => x.start),
    [1, 3, 5, 5.15, 7],
  )
  assert.equal(notes[2].end, notes[3].start)
  assert.deepEqual(
    sheet.parts[0].notes.map((x) => x.note),
    [60, 62, 64, 65, 67, 69],
  )
})
