import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultPlan,
  firstWord,
  turnSlide,
  slide,
  partitionTurns,
  phraseRows,
  validPlan,
} from '../src/coach/next/classroom.ts'
import { type Drone, drone, previousSwara, swaraDegrees, validSwara, modes } from '../src/coach/drone.ts'
import {
  practiceBars,
  partMusic,
  practiceCopy,
  materials,
  practiceIndex,
  ownAttendance,
} from '../src/coach/next/attendance.ts'
import type { LogItem } from '../src/coach/tools/log.ts'
import { song } from './next-fixtures.ts'
import { duetDemo } from '../src/coach/next/choir.ts'
import { renderScore } from '../src/coach/score.ts'

test('N137 public slides are constructed only from visible text and a single explicitly enabled goal', () => {
  const m = song([60, 62])
  m.lyrics = {
    language: 'ja',
    cues: [
      { t: 0.3, text: 'あ', meaning: 'PRIVATE', diction: 'PRIVATE', direction: 'PRIVATE' },
      { t: 1, text: 'い' },
    ],
  }
  const x = phraseRows(m, [0, 1.5])
  assert.equal(x.length, 2)
  assert.doesNotMatch(JSON.stringify(x), /PRIVATE/)
  assert.deepEqual(slide(x[0].line, 'PRIVATE', false), { line: 'あ', target: '' })
  assert.deepEqual(slide(x[0].line, '公開', true), { line: 'あ', target: '公開' })
  assert.equal(phraseRows(m, [1.2, 2])[0].start, 1.2)
})
test('N138 contained, reordered and adjacent overlaps all stay out of private turns', () => {
  const m = song([60, 62])
  const plan = defaultPlan(m, [0, 3], 1)
  assert.ok(validPlan(plan, 3))
  const row = { line: 'あ い', role: 'A', start: 0, end: 10 }
  assert.deepEqual(turnSlide(row), { line: 'あ', target: 'A' })
  assert.equal(firstWord('あ  い'), 'あ')
  assert.equal(firstWord('「あ い」'), 'あ')
  assert.equal(firstWord('「アイス い'), 'アイス')
  assert.equal(firstWord('練習する'), '練習')
  const plain = defaultPlan(
    {
      ...m,
      lyrics: { language: 'ja', cues: [{ t: 0, text: 'あ い', meaning: 'PRIVATE', direction: 'PRIVATE' }] },
    },
    [0, 2],
    1,
  )
  assert.deepEqual(
    plain.turns.map((x) => turnSlide(x).line),
    ['あ', 'い'],
  )
  assert.doesNotMatch(JSON.stringify(plain), /PRIVATE/)
  const slots = [
    { ...row, start: 6, end: 10 },
    row,
    { ...row, start: 2, end: 3 },
    { ...row, start: 2.5, end: 5 },
  ]
  assert.deepEqual(partitionTurns(slots, 1), {
    own: [
      [0, 2],
      [5, 6],
    ],
    shared: [
      [2, 5],
      [6, 10],
    ],
  })
  assert.deepEqual(partitionTurns(slots, 3).own, [])
})
test('N139 single part synthesis and individual attendance never include other members or other dates', () => {
  const sheet = duetDemo()
  const m = renderScore(sheet, 440)
  const bars = [
    { bar: 1, timed: true, range: [0.24, 2] as [number, number] },
    { bar: 2, timed: true, range: [2, 3.75] as [number, number] },
  ]
  assert.deepEqual(practiceBars(bars, 1, 2), [0.24, 3.75])
  assert.equal(practiceBars(bars, 1, 3), undefined)
  assert.equal(practiceBars(bars, 2, 1), undefined)
  assert.equal(practiceBars([{ ...bars[0], timed: false }], 1, 1), undefined)
  const only = partMusic(m, practiceBars(bars, 2, 2)!, 1, 1, 0, 440, 120)!
  assert.deepEqual(
    only.tones.map((n) => n.note),
    [55, 57, 57],
  )
  assert.ok(only.tones.every((n) => n.end <= 1.75 && n.start >= 0))
  m.student = m.guide
  const x = partMusic(m, [0, 4], 1, 1, 0, 440, 120)!
  assert.deepEqual(
    x.tones.map((x) => x.note),
    sheet.parts[1].notes.map((v) => v.note),
  )
  const e = {
    tool: 'N139',
    tag: 'music',
    link: '1',
    author: 'A',
    text: 'FIRST',
    values: [1, 2],
    data: 'listen',
  } as LogItem
  const rows = [
    e,
    { ...e, author: 'B', text: 'PRIVATE' },
    { ...e, link: '2', text: 'PRIVATE' },
    { ...e, tag: 'member', text: 'PRIVATE' },
  ]
  assert.deepEqual(materials(rows, '1', 'A'), [e])
  assert.doesNotMatch(practiceIndex(rows, '1', 'A'), /PRIVATE/)
  const file = practiceCopy(e, x)!
  assert.ok(!file.song.student && !file.song.backing && !file.song.sheet)
  assert.equal(ownAttendance('2026-02-05', e, 'no'), undefined)
  assert.match(ownAttendance('2026-02-05', rows[3], 'no')!, /PRIVATE/)
})
test('N140 relative frequencies and labels survive a moving Sa, with independent drone and rhythm', () => {
  const o: Drone = {
    root: 50,
    fine: 11,
    mode: 0,
    cycles: 1,
    bpm: 168,
    amount: 0.5,
    pulse: true,
    path: 1,
    fifth: true,
    pulseGain: 1,
    droneGain: 0,
    swara: {
      names: modes[0].notes.map((n, i) => (i === 1 ? 'R2' : n)),
      movements: modes[0].notes.map((_, i) => (i === 1 ? 'slide' : 'free')),
      display: 'both',
    },
  }
  assert.ok(validSwara(o))
  const first = swaraDegrees(o, 440),
    next = swaraDegrees({ ...o, root: 62 }, 440)
  first.forEach((x, i) => {
    assert.ok(Math.abs(x.hz * 2 - next[i].hz) < 0.00001)
    assert.equal(x.degree, next[i].degree)
  })
  const clicks = drone(o, 440),
    strings = drone({ ...o, droneGain: 1, pulseGain: 0 }, 440),
    muted = drone({ ...o, pulseGain: 0 }, 440)
  assert.equal(clicks.lyrics!.cues[1].allowed, 'slide')
  assert.equal(clicks.lyrics!.cues[1].text, 'R2 · 2')
  assert.deepEqual(previousSwara(clicks.uid), o)
  assert.ok(muted.backing!.every((v) => v === 0))
  assert.ok(clicks.backing!.subarray(6500, 10500).every((v) => v === 0))
  assert.ok(strings.backing!.subarray(6500, 10500).some((v) => v !== 0))
  assert.ok(clicks.backing!.some((v) => v !== 0))
  assert.equal(previousSwara('drone-{"mode":12}/440'), undefined)
  assert.throws(() => drone({ ...o, pulseGain: 2 }, 440))
})
