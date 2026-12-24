import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { SR } from '../src/audio/core.ts'
import { lessons, phases } from '../src/coach/next/characterLessons.ts'
import {
  attemptOptions,
  characterScore,
  characterTakes,
  resumeLesson,
} from '../src/coach/next/characterScore.ts'
import { discover } from '../src/coach/next/finder.ts'
import { contextWindow } from '../src/coach/next/jpReview.ts'
import type { LogItem } from '../src/coach/tools/log.ts'
import { conditions, take } from './next-fixtures.ts'

test('CV names, aliases, localized lessons and Japanese sources agree with the course guide', () => {
  const guide = readFileSync('docs/character-voice.ko.md', 'utf8')
  for (const word of [
    'CV',
    '캬라보 가창',
    '캐릭터송',
    'キャラボ歌唱',
    'キャラソン',
    'Character voice singing',
    '1인 2역',
  ])
    assert.equal(discover(word)[0]?.id, 'CV', word)
  assert.equal(new Set(lessons.map((l) => l.id)).size, 9)
  const sources = [...guide.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((m) => m[1])
  assert.equal(new Set(sources).size, 13)
  const translated = (text: string) => {
    const parts = text.split('|')
    assert.equal(parts.length, 3)
    assert.ok(parts.every((s) => s.trim().length))
  }
  assert.equal(phases.length * 3, lessons.length)
  phases.forEach(translated)
  for (const [index, l] of lessons.entries()) {
    assert.ok(guide.includes(index + 1 + '. ' + l.title.split('|')[0]), l.id)
    if (l.recall) assert.ok(lessons.slice(0, index).some((earlier) => earlier.id === l.recall))
    for (const text of [l.title, l.goal, l.check, l.retry, ...l.attempts.flatMap((a) => [a.title, a.cue])])
      translated(text)
    assert.notEqual(l.attempts[0].cue, l.attempts[1].cue)
  }
})

const plan = (index: number, root = 60, bpm = 84, a4 = 440) => characterScore(lessons[index], root, bpm, a4)
const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-6, x + ' vs ' + y)

test('CV gives every mora its authored time, with no pitch or sound during っ or between roles', () => {
  const ids = new Set<string>()
  for (const i of lessons.keys()) {
    const { uid, slots, song, tones, range } = plan(i)
    ids.add(uid)
    const guide = song.guide!
    assert.equal(song.student, undefined)
    assert.ok(slots.length > 0 && slots.every((q) => q.origin === 'plan' && q.m.kind !== 'unknown'))
    const quiet = (start: number, end: number) => {
      assert.ok(end > start)
      assert.ok(
        guide.samples.subarray(Math.ceil(start * SR) + 1, Math.floor(end * SR) - 1).every((x) => x === 0),
      )
      assert.ok(!guide.frames.some((f) => f.t >= start && f.t < end && f.hz))
    }
    for (const {
      m,
      range: [start, end],
    } of slots) {
      const tone = tones.find((t) => t.start === start)
      if (m.kind === 'stop') {
        assert.equal(tone, undefined)
        near(end - start, 30 / 84)
        quiet(start, end)
      } else {
        assert.equal(tone?.text, m.kana)
        assert.equal(tone?.end, end)
      }
    }
    if (i === 7) {
      assert.equal(slots.map((q) => q.m.kana).join(''), 'さきにいっててここでまってるよ')
      const end = slots[6].range[1],
        start = slots[7].range[0]
      near(start - end, 60 / 84)
      quiet(end, start)
    }
    if (i === 3) {
      assert.ok(tones.every((t) => t.note === 60))
      assert.deepEqual(contextWindow(slots, slots[4], range, 0), [slots[3].range[0], slots[5].range[1]])
    }
  }
  assert.equal(ids.size, 9)
  assert.equal(plan(2).tones.length, 1)
  assert.equal(
    plan(8)
      .slots.map((q) => q.m.kana)
      .join(''),
    'またあしたここでね',
  )
})

test('CV pitch, speed and tuning have separate identities and never turn speech or solo into scored imitation', () => {
  const base = plan(0),
    lower = plan(0, 55),
    faster = plan(0, 60, 126),
    retuned = plan(0, 60, 84, 442)
  assert.equal(new Set([base, lower, faster, retuned].map((s) => s.uid)).size, 4)
  for (const [i, t] of base.tones.entries()) {
    assert.equal(lower.tones[i].note, t.note - 5)
    near(faster.tones[i].end - faster.tones[i].start, ((t.end - t.start) * 84) / 126)
  }
  assert.deepEqual(
    lessons[0].attempts.map((a) => attemptOptions(a.mode)),
    [
      { role: '낭독', intent: '낭독 재현', silentGuide: true },
      { role: '수강생', intent: '가창 표현', silentGuide: false },
    ],
  )
  assert.deepEqual(attemptOptions('rhythm'), { ...attemptOptions('speak'), silentGuide: false })
  assert.deepEqual(attemptOptions('solo'), { ...attemptOptions('sing'), silentGuide: true })
  assert.equal(lessons.at(-1)?.attempts[1].mode, 'solo')
})

const entry = (patch: Partial<LogItem>): LogItem => ({
  id: 'a',
  tool: 'CV',
  at: 1,
  source: 'here',
  range: [0, 4],
  key: 0,
  tempo: 1,
  tag: 'A',
  text: '',
  data: lessons[0].id,
  values: [53, 66],
  ...patch,
})
test('CV pairs only tagged recordings available in this profile with matching conditions, newest first', () => {
  const records = ['1', '2', '3', '4', '5', '6', '7', '8'].map((id, i) => ({
    ...take(id),
    source: 'here',
    created: i,
  }))
  records[3].source = 'elsewhere'
  records[4].conditions = { ...conditions(), tempo: 0.8 }
  records[5].conditions = { ...conditions(), key: -1 }
  const entries = [
    entry({ take: '1' }),
    entry({ take: '2', tag: 'B' }),
    entry({ take: '3', tool: 'JP' }),
    entry({ take: '4' }),
    entry({ take: '5' }),
    entry({ take: '6' }),
    entry({ take: '7', source: 'other' }),
    entry({ take: '8' }),
    entry({ take: 'missing' }),
  ]
  assert.deepEqual(
    characterTakes(entries, records, 'here', 'A').map((t) => t.id),
    ['8', '1'],
  )
  assert.deepEqual(
    characterTakes(entries, records, 'here', 'B').map((t) => t.id),
    ['2'],
  )
  assert.deepEqual(characterTakes(entries, [], 'here', 'B'), [])
  assert.deepEqual(characterTakes(entries, records, 'other', 'B'), [])
})

test('CV resumes explicit reviews only, with a safe fallback for missing or obsolete entries', () => {
  const finished = entry({ tag: 'review', done: true })
  assert.equal(resumeLesson([finished]).index, 1)
  const active = resumeLesson([
    entry({ data: lessons[4].id, take: 'a', done: true, tag: 'A', tool: 'JP' }),
    entry({ data: lessons[2].id, take: 'b' }),
    finished,
  ])
  assert.equal(active.index, 2)
  assert.equal(active.root, 53)
  assert.equal(active.bpm, 66)
  assert.equal(active.reviews.filter(Boolean).length, 1)
  assert.equal(resumeLesson([entry({ tag: 'review', done: false }), finished]).index, 0)
  const fallback = resumeLesson([entry({ data: 'obsolete', values: [-1, Infinity] })])
  assert.deepEqual([fallback.index, fallback.root, fallback.bpm], [0, 60, 84])
  assert.equal(resumeLesson(lessons.map((l) => entry({ ...finished, data: l.id })).reverse()).index, 8)
})
