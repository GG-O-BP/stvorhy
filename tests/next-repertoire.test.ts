import test from 'node:test'
import assert from 'node:assert/strict'
import { type LogItem, daysAfter } from '../src/coach/tools/log.ts'
import {
  findSong,
  noteWords,
  loadProfile,
  transpositions,
  unknownVowels,
  actualPitch,
  venueShift,
  venueTuning,
  trialPoint,
  trialPlans,
  type TrialPlan,
  crossings,
  sharedKeys,
  statusFor,
  arrangement,
  technique,
  actualLength,
  shortlist,
  keyOrder,
  firstBias,
} from '../src/coach/next/repertoire.ts'
import { blank } from '../src/coach/book.ts'
import { savedTools } from '../src/coach/next/backupScope.ts'
import { examples, makePhrase, phrasePlan } from '../src/coach/next/mora.ts'
import { song, tones } from './next-fixtures.ts'
import { type Frame } from '../src/audio/core.ts'
const now = Date.now()
const row = (id = 'x'): LogItem => ({
  tool: 'N023',
  at: now,
  id,
  text: '12800',
  tag: 'Room 1',
  key: 0,
  tempo: 1,
  range: [0, 1],
  source: 's',
})
test('N023 Korean initials and pronunciation, multi-cue search times, alias, provider and profile boundaries', () => {
  const s = { ...makePhrase(examples[0], 60, 440), id: '1', uid: 's', profile: 'p', name: '소리' }
  const alias = { ...row('2'), tag: 'alias', text: '별칭' }
  for (const q of ['ㅅㄹ', '12800', 'Room 1 12800', '별칭', 'モット', 'motto'])
    assert.ok(findSong(s, 'p', q, [row(), alias])?.ok, q)
  const imported = { ...row('3'), tag: 'KY', text: '44321' }
  assert.ok(findSong(s, 'p', '금영 44321', [imported])?.ok)
  const original = s.lyrics!.cues.map((v) => v.original).join('')
  assert.equal(findSong(s, 'p', original, [row()])?.r?.[0], 0.32)
  assert.equal(findSong(s, 'other', original, [row()]), undefined)
})
test('N024 same high pitch can be brief or long, insufficient observations withhold vowel estimates', () => {
  const profile = (n: number) => loadProfile(tones([74], 7, n), [0, 7], [56, 72])!
  assert.equal(profile(31).top, profile(375).top)
  assert.ok(profile(31).high < 0.51 && profile(375).longest > 5.99)
  assert.equal(unknownVowels(noteWords(tones([60]), 1, []), 0, []), undefined)
})
test('N025 warn about the low verse as well as sustained highs. Comparing leaves guide unchanged', () => {
  const g = tones([55, 74], 4, 180)
  const copy = structuredClone(g)
  const k = transpositions(g, 8, [54, 72], 0).find((q) => q.key === -2)!
  assert.ok(k.low > 2.8 && k.over === 0 && k.longest > 2.8)
  assert.deepEqual(copy, g)
})
test('N026 absolute start pitch converts back to one relative shift for each arrangement', () => {
  const target = actualPitch(60, 3, 15)
  assert.equal(venueShift(target, 64, 15), -1)
  assert.equal(actualPitch(64, -1, 15), target)
})
test('N027 a crossing is distinct from remaining within the band', () => {
  const data = noteWords(tones([60, 68, 65, 64, 58], 0.4, 20), 2, [])
  assert.deepEqual(
    crossings(data, [64, 66]).map((q) => q.kind),
    ['up', 'inside', 'inside', 'down'],
  )
})
test('N028 duet range intersection requires only two ranges and their parts', () => {
  assert.deepEqual(sharedKeys([50, 65], [58, 70], [51, 65], [56, 68]).both, [])
  assert.deepEqual(sharedKeys([50, 65], [58, 70], [51, 65], [58, 68]).both, [0])
})
test('N029 new key keeps backing confirmation, replaced backing leaves the approved version intact', () => {
  const s = song([60])
  s.backing = new Float32Array([1, 2])
  const full = arrangement(s, 0, 1, 0, 0)
  const history = [{ ...row(), link: full.version, data: full.full, tag: 'ready' }]
  assert.equal(statusFor(history, arrangement(s, -1, 1, -1, 0)), 'backing')
  s.backing = new Float32Array([3, 4])
  assert.equal(statusFor(history, arrangement(s, 0, 1, 0, 0)), 'practice')
  assert.equal(statusFor(history, full), 'ready')
})
test('N030 combinations are independent of contour. Missing vowels are explicit', () => {
  for (const pattern of [
    [57, 58, 62, 61, 66],
    [64, 67, 57, 60, 65],
  ]) {
    const fs: Frame[] = tones(pattern, 0.25, 12).map((f) => ({ ...f, t: f.t + 0.6 }))
    const opts = { run: 5, rest: true, bpm: 120, leap: 4, min: 64, vowel: 'い' }
    const data = noteWords(
      fs,
      2,
      pattern.map((_, i) => ({ text: 'い', t: 0.6 + i * 0.25 })),
    )
    assert.equal(technique(data, opts).found.length, 1)
    assert.equal(technique(noteWords(fs, 2, []), opts).missing, true)
  }
})
test('N031 seven minute budget accounts for pauses and rate and folds recent choices', () => {
  const a = { ...row('1'), value: actualLength(400, 0.8, 80, false) }
  const b = { ...row('2'), value: actualLength(400, 0.8, 80, true) }
  const list = shortlist([a, b, { ...row(), tag: 'used', link: a.id }], 420, now)
  assert.equal(list.length, 1)
  assert.ok(list[0].recent)
})
test('N032 rotate key order on different days. Flag repeated first-choice wins', () => {
  const t = daysAfter(now, 1)
  const a = { ...row(), tag: 'key', values: [0, 5, 80] }
  const b = { ...row(), tag: 'key', values: [1, 3, 100], key: 1 }
  assert.deepEqual(keyOrder(0, 1, t, [a, b]), [1, 0])
  assert.equal(firstBias([a, b]), false)
  assert.equal(firstBias([a, b, { ...a, at: t, key: 1 }, { ...b, at: t, key: 0 }]), true)
})
test('N023 indexed phrases retain exact starts, rests and planned lyrics without prebuilt PCM', () => {
  for (const ex of examples) {
    const plan = phrasePlan(ex, 60, 440)
    const full = makePhrase(ex, 60, 440)
    assert.equal(plan.duration, full.duration)
    assert.equal(plan.uid, full.uid)
    assert.deepEqual(plan.frames, full.guide?.frames)
    assert.deepEqual(plan.lyrics, full.lyrics)
    assert.ok(!('samples' in plan))
    for (const q of ['스토푸리', 'STPR', 'すとぷり', 'ㅅㅌㅍㄹ']) {
      assert.equal(findSong({ ...plan, id: plan.uid, profile: 'p' }, 'p', q, [])?.ok, true)
    }
  }
})
test('N026 venue tuning keeps the saved detune and subtracts the tuning already present in a recalled take', () => {
  const x = venueTuning(63.15, 64, 15)
  assert.deepEqual([x.key, x.cents, x.relative], [-1, 15, 15])
  assert.equal(venueTuning(63.15, 64, 15, 15).relative, 0)
  assert.equal(venueTuning(63.15, 64, 15, 15, 442, 440).relative, 8)
})
test('N029 rendered tempo changes preserve normalized alignment and require review for a new fine tuning', () => {
  const x = song([57])
  const raw = { source: 'a', cents: 15, rate: 1 }
  const old = arrangement(x, 0, 1, 0, 0.5, raw)
  const rows = [{ ...row(), tag: 'ready', link: old.version, data: old.full }]
  const atRate = arrangement({ ...x, backing: new Float32Array(1600) }, 1, 0.8, 1, 0.625, raw)
  assert.equal(statusFor(rows, atRate), 'backing')
  assert.equal(statusFor(rows, arrangement(x, 0, 1, 0, 0.5, { ...raw, cents: 12 })), 'practice')
  assert.equal(statusFor(rows, arrangement(x, 0, 1, 0, 0.6, raw)), 'practice')
})
test('N030 some missing readings cannot be ruled out by a different vowel elsewhere', () => {
  const notes = noteWords(tones([57, 63], 0.25, 12), 1, [
    { text: 'あ', t: 0 },
    { text: '', t: 0.25 },
  ])
  assert.ok(technique(notes, { vowel: 'い', leap: 5, bpm: 90 }).missing)
  assert.equal(technique(notes, { vowel: 'い', leap: 12, bpm: 90 }).missing, false)
})
test('N032 restore the identical pair, rejecting malformed or unrelated history. Comfort stays out of shares', () => {
  const x: TrialPlan = {
    base: -1,
    choice: 1,
    band: [54, 67],
    ranges: [
      [0.25, 1.75],
      [2.33, 4.5],
    ],
    session: 'p',
  }
  const e = { ...row(), tool: 'N032', data: trialPoint(x), tag: 'key', text: 'local' }
  const saved = [{ ...e, data: '{"bad":1}' }, e, e]
  assert.deepEqual(trialPlans(saved, 'p', 1, 5), [x])
  assert.deepEqual(trialPlans(saved, 'p', 1, 3), [])
  assert.deepEqual(trialPlans(saved, 'p', 0.9, 5), [])
  assert.deepEqual(trialPlans(saved, 'q', 1, 5), [])
  const b = blank()
  b.entries = [e]
  const all = { privateNotes: true, audio: true, video: true, lessons: true, takes: [] }
  assert.deepEqual(savedTools(b, all, false), [])
  assert.deepEqual(savedTools(b, all, true), [e])
})
