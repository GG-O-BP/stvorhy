import test from 'node:test'
import assert from 'node:assert/strict'
import { SR, freq } from '../src/audio/core.ts'
import { blank } from '../src/coach/book.ts'
import { validTools } from '../src/coach/tools/validate.ts'
import { savedTools } from '../src/coach/next/backupScope.ts'
import type { LogItem } from '../src/coach/tools/log.ts'
import { direction, palette, presets } from '../src/coach/next/voicePalette.ts'
import { discover } from '../src/coach/next/finder.ts'
import {
  analyzeSample,
  describeVoice,
  edgeWindow,
  listenFor,
  retryNote,
} from '../src/coach/next/voiceEvidence.ts'
import {
  assignments,
  exerciseId,
  focusScore,
  newTarget,
  passageId,
  stages,
  targets,
  units,
  validSample,
  validTarget,
} from '../src/coach/next/voiceFocus.ts'
import { attemptOptions, characterTakes, resumeLesson } from '../src/coach/next/characterScore.ts'
import { conditions, take, tones } from './next-fixtures.ts'

const x = { ...newTarget(), line: '내/가/갈/게', name: 'A | B', next: '내일 봐' }
const entry: LogItem = {
  tool: 'CV',
  id: 'a',
  at: 1,
  range: [0, 0],
  tempo: 1,
  key: 0,
  tag: 'target',
  text: x.name,
  data: JSON.stringify(x),
}
const audio = Float32Array.from({ length: SR }, (_, i) => 0.3 * Math.sin((i * 2 * Math.PI * 220) / SR))

test('CV targets allow custom words and attack groups, reject broken data and isolate the original course', () => {
  for (const query of ['캬라보가창', '캐릭터 목소리', '声真似', 'character focus'])
    assert.equal(discover(query)[0].id, 'CV')
  assert.deepEqual(units('한밤에, きみを! Hi there.'), ['한', '밤', '에', 'き', 'み', 'を', 'Hi', 'there'])
  assert.deepEqual(units('별빛 / 아 래 / to / ge / ther'), ['별빛', '아 래', 'to', 'ge', 'ther'])
  for (const patch of [
    { line: '///' },
    { next: '한' },
    { line: '긴'.repeat(21) },
    { name: ' ' },
    { axis: 0.1 },
    { style: [5] },
    { style: x.style.map(() => -1) },
  ]) {
    assert.equal(validTarget({ ...x, ...patch }), false)
  }
  assert.deepEqual(
    targets([entry, { ...entry, data: 'bad' }, { ...entry, data: '{}' }, { ...entry, tool: 'JP' }]),
    [{ entry, target: x }],
  )
  const basic = { ...entry, tag: 'review', data: 'baseline', values: [48, 72], done: true }
  assert.deepEqual(
    resumeLesson([entry, { ...entry, tag: 'review', link: 'a', data: 'focus/speak' }, basic]),
    resumeLesson([basic]),
  )
})

test('CV every voice can isolate any one cue and bring it into timed speech, a tune, a leap and unaided singing', () => {
  const languages = (v: string) => assert.ok(v.split('|').length === 3 && v.split('|').every((s) => s.trim()))
  assert.equal(palette.length, 7)
  assert.equal(new Set(presets.map(([, v]) => v.join(''))).size, presets.length)
  for (const [name, style, axis] of presets) {
    languages(name)
    assert.ok(validTarget({ ...x, style, axis }))
  }
  const ids = new Set()
  for (const [axis, a] of palette.entries()) {
    languages(a.title)
    languages(a.syllables)
    assert.equal(new Set(a.syllables.split('|').map((part) => units(part).length)).size, 1)
    languages(a.check)
    assert.equal(a.choices.length, 3)
    for (const choice of a.choices) choice.forEach(languages)
    assert.ok(direction(x.style, axis).carry)
    ids.add(exerciseId('isolate', axis))
    for (const [stage, text] of stages) {
      languages(text)
      const task = assignments(stage, x, axis)
      assert.ok(task.attempts.every((a) => a.title && a.cue))
      assert.ok(task.check && task.retry)
      const [one, two] = task.attempts.map((a) => attemptOptions(a.mode))
      if (stage === 'speak' || (stage === 'isolate' && a.speech))
        assert.ok(one.silentGuide && two.silentGuide && two.role === '낭독')
      if (stage === 'pulse') assert.ok(one.role === '낭독' && !one.silentGuide && two.role === '수강생')
      if (stage === 'bridge') assert.ok(one.role === '낭독' && one.silentGuide && !two.silentGuide)
      if (stage === 'recall') assert.ok(!one.silentGuide && two.silentGuide && two.role === '수강생')
    }
  }
  assert.equal(ids.size, 7)
  assert.ok(focusScore('a', x, 'speak', 0, 52, 80, 442, 12).song.duration >= 12.8)
  for (const [key] of stages) {
    if (key === 'song') continue
    const { song, tones } = focusScore('a', x, key, 0, 52, 80, 442)
    assert.equal(song.student, undefined)
    assert.deepEqual(
      song.lyrics?.cues.map((c) => c.t),
      tones.map((n) => n.start),
    )
    assert.ok(tones.every((t) => t.start < t.end && t.end < song.duration))
    if (key === 'pulse') assert.ok(tones.every((t) => t.note === 52))
    if (key === 'leap') assert.equal(tones[1].note, 59)
    if (key === 'recall')
      assert.deepEqual(
        tones.map((t) => t.text),
        units(x.next),
      )
    if (key === 'bridge')
      assert.deepEqual(
        tones.map((t) => t.text),
        units(x.line),
      )
  }
})

test('CV sources differ across roles, voices, practice material and tuning. Song takes keep the actual key and speed', () => {
  const uid = (target = x, id = 'a', axis = 0, root = 55, bpm = 80, a4 = 440) =>
    focusScore(id, target, 'bridge', axis, root, bpm, a4).uid
  assert.equal(
    new Set([
      uid(),
      uid(x, 'b'),
      uid(x, 'a', 1),
      uid({ ...x, line: '새 말' }),
      uid({ ...x, style: presets[1][1] }),
      uid(x, 'a', 0, 56),
      uid(x, 'a', 0, 55, 84),
      uid(x, 'a', 0, 55, 80, 442),
    ]).size,
    8,
  )
  assert.notEqual(passageId('a', x, 0, [0, 2], 440, 0), passageId('a', x, 0, [1, 3], 440, 0))
  const set = { key: 2, tempo: 0.85, a4: 442 }
  const rows = [
    take('1', { ...conditions(), ...set }),
    take('2', { ...conditions(), ...set, a4: 440 }),
    take('3'),
  ]
  const logs = rows.map((t) => ({ ...entry, source: 'song', tag: 'B', take: t.id, link: entry.id }))
  assert.deepEqual(characterTakes(logs, rows, 'song', 'B', set), [rows[0]])
})

test('CV clip analysis respects time bounds, voice detection, clipping and relative levels', () => {
  const goal = analyzeSample(audio).evidence
  assert.ok(!goal.issue && Math.abs(goal.pitch - 220) < 1)
  const frames = tones([55, 58, 63])
  for (const f of frames) {
    if (f.t < 2) f.peak = 0
    if (f.t > 3.3) f.level -= 9
  }
  assert.equal(describeVoice(frames, [0, 5]).issue, 'clip')
  const features = describeVoice(frames, [2, 4])
  assert.ok(!features.issue)
  assert.equal(features.end, -9)
  assert.equal(features.pitch, freq(58))
  assert.equal(features.span, 0)
  const contour = describeVoice(tones([48, 55, 58, 60]), [2, 8])
  assert.ok(!contour.issue)
  assert.equal(contour.contour[0].t, 0)
  assert.equal(contour.contour[100].t, 2)
  assert.deepEqual(
    [0, 100, 200].map((i) => Math.round(contour.contour[i].y)),
    [-3, 0, 2],
  )
  assert.equal(edgeWindow(features, [2, 4], false)[0], 2)
  assert.ok(edgeWindow(features, [2, 4], true)[0] > 3)
  for (const patch of [{ leak: true }, { harmonic: true }, { confidence: 0.1 }, { level: -95 }, { hz: 0 }]) {
    assert.equal(
      describeVoice(
        tones([55]).map((f) => ({ ...f, ...patch })),
        [0, 1],
      ).issue,
      'short',
    )
  }
  assert.equal(analyzeSample(new Float32Array(SR)).evidence.issue, 'short')
  assert.equal(listenFor(goal, goal), undefined)
  assert.equal(listenFor({ ...goal, span: 5 }, goal)?.axis, 3)
  assert.equal(listenFor({ ...goal, center: goal.center! * 2, pitch: goal.pitch * 2 }, goal), undefined)
  assert.equal(listenFor({ ...goal, center: goal.center! * 2 }, goal)?.axis, 0)
  assert.equal(listenFor({ ...goal, end: -10 }, { ...goal, end: 0 })?.change, -10)
  const plan = [{ start: 0, end: 1.5, note: 57 }]
  assert.equal(retryNote(plan, tones([57]), 440), undefined)
  assert.equal(retryNote(plan, tones([59]), 440)?.delta, 200)
  assert.equal(
    retryNote(
      plan,
      tones([59]).map((f) => ({ ...f, leak: true })),
      440,
    ),
    undefined,
  )
})

test('CV private voice excerpts are bounded and only accompany private audio in protected backups', () => {
  assert.equal(validSample(new Float32Array(SR * 12 + 1)), false)
  assert.equal(validSample(audio.subarray(0, 200)), false)
  const book = blank()
  const media = crypto.randomUUID()
  const ref = { ...entry, id: 'ref', tag: 'reference', media, link: entry.id, data: undefined }
  book.entries = [entry, ref]
  const sel = { takes: [], audio: true, video: false, privateNotes: true, lessons: true }
  assert.deepEqual(savedTools(book, sel, true), book.entries)
  assert.deepEqual(savedTools(book, { ...sel, audio: false }, true), [entry])
  assert.deepEqual(savedTools(book, sel, false), [entry])
  assert.equal(savedTools(book, { ...sel, privateNotes: false }, true), undefined)
  const valid = (data: unknown) =>
    validTools(
      book,
      () => true,
      new Set(),
      true,
      [[media, data]],
      () => true,
    )
  assert.equal(valid(audio), true)
  assert.equal(valid({}), false)
  assert.equal(valid(audio.slice().fill(NaN, 4, 5)), false)
})
