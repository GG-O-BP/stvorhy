import test from 'node:test'
import assert from 'node:assert/strict'
import { day, daysAfter, type LogItem } from '../src/coach/tools/log.ts'
import {
  calendar,
  compactPlan,
  readiness,
  assistance,
  correctionDelta,
  cueSeries,
  rotate,
  settings,
  reviewQueue,
  vote,
  checkpoint,
  methodResults,
} from '../src/coach/next/progress.ts'
import { type Summary } from '../src/history.ts'
import { conditions, song, take } from './next-fixtures.ts'
const now = +new Date(2026, 11, 21, 10)
const sample = song([60, 62])
sample.lyrics = {
  language: 'ja',
  cues: [
    { t: 0, text: 'A' },
    { t: 2, text: 'B' },
  ],
}
const t = (id: string, created = now, guide = 0, pass = 90): Summary => ({
  ...take(id, { ...conditions([2, 3.6]), guide }),
  title: 'B',
  seconds: 1.6,
  created,
  observation: {
    clip: 0,
    matched: 1,
    covered: 100,
    uncertain: 0,
    targets: 1,
    assessment: { total: 1, high: 0, low: 1, signed: -70, verified: 1, required: 1, basis: 'both', pass },
  },
})
const log = (id: string): LogItem => ({
  id,
  at: now - 300,
  tag: '',
  text: id,
  tool: 'B03',
  take: 'v',
  key: 0,
  tempo: 1,
  due: day(now),
  range: [2, 3.6],
})
test('N013 14-day window with 3 weekdays yields 6 sessions and a full rehearsal', () => {
  const plan = calendar(sample, daysAfter(now, 13), [1, 3, 5], 7, now)
  assert.equal(plan.list.length, 6)
  assert.equal(plan.list.at(-1)?.phase, 'show')
  assert.deepEqual(plan.list.at(-1)?.lines[0].r, [0, sample.duration])
  assert.equal(plan.remaining.length, 0)
  const long = { ...sample, duration: 160 }
  assert.ok(calendar(long, daysAfter(now, 13), [1, 3, 5], 1, now).remaining.length > 0)
})
test('N014 only unfinished tasks are replanned after reducing a ten minute session to four', () => {
  const p = compactPlan(10)
  assert.equal(
    p.included.reduce((s, q) => s + q.seconds, 0),
    600,
  )
  const next = compactPlan(4, ['warm'])
  assert.ok(next.included.every((n) => n.task !== 'warm'))
  assert.equal(
    next.included.reduce((s, q) => s + q.seconds, 0),
    240,
  )
  assert.ok(compactPlan(1, [], 55).deferred.includes('warm'))
})
test('N015 isolated successes do not certify other verses or arrangements', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ song: sample, take: t(String(i)) }))
  const result = () => readiness(sample, rows, 0, 1).map((q) => q.state)
  assert.deepEqual(result(), ['new', 'solo'])
  rows.push({ song: sample, take: t('x', daysAfter(now, 2)) })
  assert.deepEqual(result(), ['new', 'repeat'])
  const g = { ...sample, guide: song([60, 63]).guide }
  assert.equal(readiness(g, rows, 0, 1)[1].state, 'changed')
})
test('N016 a 70 to 20 cent miss is a 50 cent improvement only when comparable', () => {
  const a = t('a'),
    b = t('b')
  assert.equal(correctionDelta(a, b, -70, -20).gain, 50)
  b.conditions!.key = 1
  assert.equal(correctionDelta(a, b, -70, -20).gain, undefined)
})
test('N017 guide-only performance is separate, first attempt next day is explicit', () => {
  const a = t('a', now, 1),
    b = t('b', daysAfter(now, 1))
  const first = t('first')
  first.conditions!.aid = '첫 음만'
  assert.equal(assistance(first), 'first')
  assert.equal(cueSeries([b, a], [2, 3.6]).next?.id, 'b')
  assert.equal(readiness(sample, [{ song: sample, take: a }], 0, 1)[1].state, 'help')
})
test('N018 alternate projects, restore entire original mix and tempo and end once', () => {
  const a = {
    source: 'a',
    title: 'a',
    key: -2,
    tempo: 0.85,
    offset: 0.2,
    backingKey: -3,
    range: [1, 2],
    count: 2,
    bpm: 120,
    mix: { guide: 1, student: 1, backing: 0.3 },
  }
  const b = { ...a, source: 'b', key: 4, tempo: 1 }
  const rows = [settings(JSON.stringify(a)), b]
  assert.deepEqual(rotate(rows, 2), { item: a, returning: true })
  assert.equal(rotate(rows, 3), undefined)
  assert.equal(settings(JSON.stringify({ ...a, mix: { guide: 500 } })), undefined)
})
test('N019 3 of 15 due, the others stay due and can be pinned', () => {
  const items = Array.from({ length: 15 }, (_, i) => log(String(i)))
  const pin = { ...log('x'), tool: 'N019', tag: '★', link: '14' }
  const result = reviewQueue([...items, pin], [t('v')], 7, 3, now)
  assert.equal(result[0].e.id, '14')
  assert.equal(result.filter((q) => q.reason === 'count').length, 12)
  assert.ok(items.every((e) => !e.done))
})
test('N020 no inference for in-tolerance, unverified, unsure or preference', () => {
  const x = t('x')
  assert.equal(vote(x, 1), false)
  assert.equal(vote(x, 0), undefined)
  assert.equal(vote(x, 2), undefined)
  x.observation!.assessment!.signed = 30
  assert.equal(vote(x, 1), undefined)
  x.observation!.assessment!.reason = 'samples'
  x.observation!.assessment!.signed = -70
  assert.equal(vote(x, -1), undefined)
})
test('N021 a paused rehearsal keeps source, range and pending rounds as data only', () => {
  const marker = checkpoint(t('take'), 2, 5, 'N017')
  assert.deepEqual(marker.range, [2, 3.6])
  assert.deepEqual(marker.values, [2, 5, 3])
  assert.equal(marker.take, 'take')
  assert.equal(marker.tag, 'N017')
})
test('N022 same-day effects do not count as retention. Other keys cannot count', () => {
  const items = [t('before', now - 100, 1, 35), t('after', now + 200)]
  const x = { ...log('x'), tool: 'N022', tag: 'drill', link: 'before', at: now }
  const measure = () => methodResults([x], items)[0]
  assert.equal(measure().now, 55)
  assert.equal(measure().longTerm, undefined)
  const next = t('next', daysAfter(now, 1), 0, 70)
  items.push(next)
  assert.equal(measure().longTerm, 35)
  next.conditions!.key = 4
  assert.equal(measure().longTerm, undefined)
})

import { remainingSeconds } from '../src/coach/next/progress.ts'
test('N014 remaining seconds survive pauses and expiry. A running take is outside the planner', () => {
  const x = { due: now + 600_000, value: 10 }
  assert.equal(remainingSeconds(x, now + 500), 600)
  assert.equal(remainingSeconds(x, now + 360_000), 240)
  assert.equal(remainingSeconds({ ...x, due: undefined, values: [240] }, now + 30_000), 240)
  assert.equal(remainingSeconds(x, now + 600_000), 0)
  assert.equal(compactPlan(0, ['warm']).included.length, 0)
  assert.deepEqual(compactPlan(1, ['warm', 'fix', 'close']).included, [{ task: 'return', seconds: 60 }])
})
test('N015 changed accompaniment invalidates prior same-pitch evidence', () => {
  const s = { ...sample, backing: new Float32Array(1000) }
  const row = t('first')
  row.conditions!.bed = '1000-1'
  assert.equal(readiness(s, [{ take: row, song: sample }], 0, 1)[1].state, 'changed')
})
test('N016 compare just the selected note, never infer from an uncovered note or a changed key', () => {
  const a = t('a'),
    b = t('b')
  a.conditions!.range = [0, 4]
  assert.equal(correctionDelta(a, b, -70, -20, [2, 3]).gain, 50)
  assert.equal(correctionDelta(a, b, -70, -20, [0, 1]).gain, undefined)
  b.conditions!.key = -2
  assert.equal(correctionDelta(a, b, -70, -20, [2, 3]).gain, undefined)
})
test('N022 drill audio is not the next independent attempt, and a second intervention closes the first window', () => {
  const seed = t('base', now - 2000, 1, 50)
  const a = { ...log('x'), tool: 'N022', tag: 'drill', link: 'base', take: 'practice', at: now }
  const b = { ...a, id: 'y', at: now + 1000, take: 'next-drill' }
  const items = [
    seed,
    t('practice', now + 5),
    t('first', now + 890, 0, 65),
    t('next-drill', now + 1100),
    t('later', daysAfter(now, 1), 0, 80),
  ]
  const results = methodResults([a, b], items)
  assert.equal(results[0].now, 15)
  assert.equal(results[0].longTerm, undefined)
  assert.equal(results[1].longTerm, 30)
  assert.equal(results[0].attempts, 1)
})
