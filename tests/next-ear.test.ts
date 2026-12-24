import test from 'node:test'
import assert from 'node:assert/strict'
import type { Summary } from '../src/history.ts'
import { advanceNote, heardPhrase, heardNotes, hearRange, outline } from '../src/coach/next/earReview.ts'
import { tempoHistory, tempoTarget, trial, samePhrase } from '../src/coach/next/tempoHistory.ts'
import { moraReview } from '../src/coach/next/jpReview.ts'
import { makePhrase, examples } from '../src/coach/next/mora.ts'
import { conditions, take, song, track, tones } from './next-fixtures.ts'

test('N131 browse only audible errors, skip uncertain matches and retain pitch when timing is unknown', () => {
  const m = song([60, 62, 64, 69], [60, 61.2, 64, 69.6])
  const t = take('v', conditions([0, 7.6]))
  const rows = heardNotes(m, t, [0, 7.6])
  assert.equal(rows.length, 4)
  assert.deepEqual(
    rows.map((x) => x.fault),
    [false, true, false, true],
  )
  assert.equal(rows[1].delta, -80)
  assert.equal(advanceNote(rows, 0, 1, true), 1)
  assert.equal(advanceNote(rows, 0, -1, true), 3)
  assert.equal(advanceNote(rows, 3, 1), 0)
  assert.deepEqual(hearRange([-1, 3], [0, 2]), [0, 2])
  t.conditions!.checked = false
  t.edits = [{ action: '보류', value: 0, range: [6, 7.6] }]
  const pending = heardNotes(m, t, [0, 7.6])
  assert.equal(pending[1].delta, -80)
  assert.equal(pending[1].entry, undefined)
  assert.equal(pending[3].fault, false)
  assert.equal(pending[3].missing, true)
  assert.equal(advanceNote(pending, 1, 1, true), 1)
  assert.equal(
    heardNotes({ ...m, guide: undefined }, t, [0, 7.6]).every((x) => !x.fault && x.unchecked),
    true,
  )
  t.conditions!.mixed = true
  assert.deepEqual(heardNotes(m, t, [0, 7.6]), [])
})

test('JP N001 N131 failed timing calibration cannot produce a rhythm pass, but explicit pitch is still heard', () => {
  const m = song([60, 62, 64, 69])
  const settings = conditions([0, 7.6])
  const check = (mode: 'rhythm' | 'pitch' | 'both', checked: boolean, freeTime = false) => {
    const t = take('s', { ...settings, checked, freeTime, criteria: { ...settings.criteria!, mode } })
    const { complete, held, partial, rhythm, pitch } = moraReview([], heardNotes(m, t, [0, 7.6]))
    return [complete, held, partial, rhythm, pitch]
  }
  assert.deepEqual(check('both', false), [0, 0, 4, 0, 4])
  assert.deepEqual(check('pitch', false), [4, 0, 0, 0, 4])
  assert.deepEqual(check('rhythm', false), [0, 4, 0, 0, 0])
  assert.deepEqual(check('rhythm', true, true), [0, 4, 0, 0, 0])
  assert.deepEqual(check('both', true), [4, 0, 0, 4, 4])
})

test('JP N131 hold counts follow edits and the selected time, clipping takes priority', () => {
  const m = song([60, 62], [65, 67])
  const t = take('review', conditions([0, 3.6]))
  const first = () => heardPhrase(m, t, [0, 1.6])
  // Coverage counts usable pairs even when the notes differ by five semitones.
  assert.equal(first().hold, undefined)
  assert.ok(first().notes[0].fault)
  const frames = m.student!.frames
  for (const frame of frames.slice(52, 100)) frame.confidence = 0.1
  assert.deepEqual(first().hold, { kind: 'coverage', targets: 100, paired: 52, required: 55 })
  assert.equal(heardPhrase(m, t, [2, 3.6]).hold, undefined)
  assert.equal(heardPhrase(m, t, [0, 3.6]).hold, undefined)
  assert.deepEqual(
    heardPhrase(m, t, [0, 1.6]).notes.map((x) => x.fault),
    [false],
  )
  const guide = m.guide!.frames
  for (const frame of guide.slice(85, 100)) frame.confidence = 0.1
  assert.equal(first().hold, undefined)
  t.edits = [{ range: [0, 1.6], action: '목표음', value: 60 }]
  assert.deepEqual(first().hold, { kind: 'coverage', targets: 100, paired: 52, required: 55 })
  assert.equal(guide[99].confidence, 0.1)
  t.edits = []
  for (const frame of guide.slice(85, 100)) frame.confidence = 1
  const original = frames.map((p) => ({ ...p }))
  frames[0].peak = frames[1].peak = 0
  assert.deepEqual(first().hold, { kind: 'clipped' })
  m.student = track(original)
  for (const f of m.student.frames.slice(0, 100)) f.hz = 0
  assert.deepEqual(first().hold, { kind: 'coverage', targets: 100, paired: 0, required: 55 })
  assert.equal(heardPhrase({ ...m, guide: undefined }, t, [0, 1.6]).hold, undefined)
  t.conditions!.mixed = true
  assert.deepEqual(first(), { notes: [] })
})

function attempt(id: number, tempo = 1, pass = 100) {
  const t = take(String(id), { ...conditions([0.24 / tempo, 4 / tempo]), tempo })
  t.created = id
  t.observation = {
    assessment: {
      basis: 'both',
      required: 4,
      verified: 4,
      high: 0,
      low: 0,
      assessed: 4,
      total: 4,
      missing: [],
      pass,
    },
    covered: 100,
    targets: 4,
    matched: 4,
    clip: 0,
    uncertain: 0,
  }
  return t
}
test('N133 success streak needs two distinct complete takes under matching conditions, speed-normalized selection', () => {
  const t = attempt(2),
    focus = tempoTarget(t)!
  const missing = attempt(5, 1.1)
  missing.observation!.assessment!.verified = 3
  const invalid = attempt(6, 1.2)
  invalid.conditions!.checked = false
  const other = attempt(7, 1.1)
  other.conditions!.input = { path: 'another mic' }
  const stale = attempt(8, 1)
  stale.conditions!.range = [1, 3]
  const rows = [
    attempt(1),
    t,
    t,
    attempt(3, 1.1),
    attempt(4, 1.1),
    missing,
    invalid,
    other,
    stale,
    attempt(9, 1.3, 50),
  ]
  const found = tempoHistory(rows, focus, t.id, [72, 80, 88, 96, 104])
  assert.equal(found.best, 80)
  assert.equal(found.excluded, 1)
  assert.deepEqual(
    found.rows.map((z) => z.state),
    ['new', 'consistent', 'occasional', 'pending', 'retry'],
  )
  assert.deepEqual(
    found.rows.map((z) => z.pending),
    [0, 0, 1, 1, 0],
  )
  assert.equal(tempoHistory([t, t], focus).best, undefined)
  assert.equal(tempoHistory([...rows, attempt(10, 1, 70)], focus, t.id).best, undefined)
  const changed = attempt(11, 1.1)
  changed.conditions!.guide = 0.1
  assert.equal(tempoHistory([...rows, changed], focus, t.id).best, 80)
  for (const values of [
    { mixed: true },
    { checked: false },
    { freeTime: true },
    { criteria: { ...t.conditions!.criteria!, mode: 'pitch' as const } },
  ]) {
    assert.equal(trial({ ...t, conditions: { ...t.conditions!, ...values } }), 'timing')
  }
  for (const values of [{ clip: 0.1 }, { matched: 3 }, { covered: 68 }, { assessment: undefined }])
    assert.equal(trial({ ...t, observation: { ...t.observation!, ...values } }), 'missing')
})
test('N133 grouped originals and generated drills normalize BPM, but never other keys, roots, texts or songs', () => {
  const rendered = (index: number, bpm: number, root = 60): Summary => {
    const m = makePhrase(examples[index], root, 440, bpm)
    return {
      ...attempt(bpm),
      source: m.uid,
      conditions: { ...conditions([0, m.duration]), span: m.duration, bpm },
    }
  }
  const a = rendered(0, 80),
    b = rendered(0, 96),
    c = rendered(1, 96),
    d = rendered(0, 80, 62)
  const match = (x: Summary, y: Summary) => samePhrase(tempoTarget(x)!, tempoTarget(y)!)
  assert.ok(match(a, b))
  assert.ok(!match(a, c) && !match(b, d))
  b.conditions!.range = [0.32, 1.57]
  a.conditions!.range = [0.32, 1.82]
  assert.ok(match(a, b))
  a.conditions!.key = 1
  assert.ok(!match(a, b))
  const k = attempt(1)
  assert.ok(match({ ...k, source: 'exercise-0-60-80-1-440' }, { ...k, source: 'exercise-0-60-80-1-440' }))
  assert.ok(!match({ ...k, source: 'exercise-0-60-80-1-440' }, { ...k, source: 'exercise-1-60-80-1-440' }))
  assert.ok(!match({ ...k, source: 'pattern-invalid' }, { ...k, source: 'pattern-invalid2' }))
})
test('N134 merge and undo adjacent parts without rebasing any original markers', () => {
  const voice = track(tones([60, 64, 69], 3))
  const marks = [0.51, 3.45, 7.29, 9.4].map((at, i) => ({ at, id: String(i), role: 'demo', note: '' }))
  const group = outline(voice, [0, 7.6], -60, 0.4, marks, [])
  assert.equal(group.length, 3)
  const merged = outline(voice, [0, 7.6], -60, 0.4, marks, [[0, group[1].range[1]]])
  assert.equal(merged.length, 2)
  assert.deepEqual(merged[1], group[2])
  assert.deepEqual(
    merged.flatMap((x) => x.markers.map((m) => m.at)),
    [0.51, 3.45, 7.29],
  )
  assert.deepEqual(group, outline(voice, [0, 7.6], -60, 0.4, marks, []))
})
