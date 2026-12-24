import { test } from 'node:test'
import assert from 'node:assert/strict'
import { barPositions, audioClock } from '../src/coach/score.ts'
import { SR } from '../src/audio/core.ts'
import { duetDemo } from '../src/coach/next/choir.ts'
import { blank, type Assignment, type Setting } from '../src/coach/book.ts'
import { lessonCut, sourceRange } from '../src/coach/next/assignment.ts'
import { isolatedTask, individualTask } from '../src/coach/tools/teaching.ts'
import { unpack, type Archive } from '../src/coach/transfer.ts'
import {
  originalRecording,
  evidenceForTask,
  listenRange,
  mergeReply,
  mergeSubmission,
  pendingVideos,
  timeline,
  calendar,
  validDay,
  incomingFile,
} from '../src/coach/next/lessonFlow.ts'
import { song, take } from './next-fixtures.ts'
import { setReply } from '../src/coach/submissions.ts'
const setting: Setting = {
  source: 'song',
  title: 'other',
  tempo: 1,
  key: 0,
  backingKey: 0,
  offset: 0.25,
  bpm: 120,
  count: 2,
  mix: { guide: 0.7, backing: 1, student: 1 },
  range: [1, 2],
}
function task(): Assignment {
  return { ...setting, id: 'work', goal: 'A', criteria: 'B', due: '2025-02-11', repeats: 1 }
}
const response = (id: string, at: number, text = id) => ({
  id,
  task: 'work',
  source: 'song',
  receipt: '2',
  at,
  reply: text,
})
test('N113 first question and latest take remain linked after three submissions, key and tempo are explicit', () => {
  let x = task()
  const records = ['1', '2', '3'].map((v) => ({ ...take(v), taskId: x.id }))
  for (const t of records) x = mergeSubmission(x, t.id, t.id, '#' + t.id, +t.id)
  records[2].conditions!.key = 1
  const result = evidenceForTask(x, records)
  assert.equal(result.first.question, '#1')
  assert.equal(result.last?.record?.id, '3')
  assert.ok(result.diff.includes('key'))
  records[2].conditions!.tempo = 2
  assert.deepEqual(listenRange(records[2], x.range, x.tempo), [0.5, 1])
})
test('N113 only the exact local source recording is eligible after a cut or duplicate', () => {
  const b = blank(),
    a = task(),
    other = take('other'),
    source = take('source')
  b.tasks = [{ ...a, id: 'follow', parent: a.id }, a]
  const entry = {
    tool: 'K01',
    id: 'k01',
    link: a.id,
    source: a.source,
    text: '',
    tag: '',
    at: 0,
    key: a.key,
    tempo: a.tempo,
    range: a.range,
    data: JSON.stringify({ original: source.id }),
  }
  b.entries = [entry]
  assert.equal(originalRecording(b, a, [other]), undefined)
  assert.equal(originalRecording(b, b.tasks[0], [other, source]), source)
  entry.data = '{}'
  assert.equal(originalRecording(b, a, [source]), undefined)
})
test('N114 question-specific completion ignores playback and deleted submissions', () => {
  const b = blank(),
    e = {
      tool: 'K07',
      tag: '▶',
      id: 'f',
      media: 'm',
      text: 'f',
      range: setting.range,
      tempo: 1,
      key: 0,
      at: 0,
    }
  b.entries = [
    e,
    ...['1', '2', '3'].map((id, i) => ({ ...e, tag: '?', id, value: i, media: undefined, link: 'f' })),
    { ...e, id: 's', tool: 'N114', tag: 'submitted', link: '2', media: undefined, take: 'r' },
  ]
  const left = pendingVideos(b, [take('r')]).filter((x) => !x.done)
  assert.deepEqual(
    left.map((x) => x.q.id),
    ['1', '3'],
  )
  assert.equal(pendingVideos(b, []).filter((x) => !x.done).length, 3)
})
test('N115 actual file has no adjacent samples, raw layer, student, alternate lyrics or note from next verse', async () => {
  const s = song([57, 60, 64])
  s.guide!.samples.fill(0.99)
  s.guide!.samples.fill(0.22, SR, SR * 2)
  s.guide!.preRoll = new Float32Array(SR).fill(1)
  s.guide!.parts = [s.student!]
  s.backing = new Float32Array(SR * 4).fill(0.85)
  s.backing.fill(0.31, 0.75 * SR, 1.75 * SR)
  s.lyrics = {
    language: 'ja',
    cues: [
      { text: 'private_before', t: 0.99 },
      { text: 'あ', t: 1.1, marks: [1.15, 2.01], direction: 'private_mark' },
      { text: 'private_after', t: 2 },
    ],
  }
  s.sheet = duetDemo()
  s.sheet.parts[0].notes[1].text = 'private_after'
  s.sheet.parts[0].name = 'private_group'
  const cut = lessonCut(s, setting, { lyrics: true, score: true, count: 4, bed: true }, 'random')
  const pupil = { key: -2, part: 'a', criteria: 'test', alias: 'private_alias' }
  const x = { ...individualTask(cut.setting, pupil, '♪', 'G'), excerpt: cut.excerpt }
  const bytes = await isolatedTask(x, cut.song)
  assert.ok(!new TextDecoder().decode(bytes).includes('private_'))
  const data = await unpack(bytes)
  const material = data.assets[0][1]
  assert.ok(!('size' in material))
  const t = material.song
  assert.equal(t.guide?.samples.length, SR)
  assert.ok(t.guide?.samples.every((v) => Math.abs(v - 0.22) < 1e-6))
  assert.ok(t.backing?.every((v) => Math.abs(v - 0.31) < 1e-6))
  assert.equal(t.guide?.parts, undefined)
  assert.equal(t.guide?.preRoll, undefined)
  assert.equal(t.student, undefined)
  assert.equal(t.lyrics?.cues.length, 1)
  assert.equal(t.lyrics?.cues[0].marks?.length, 1)
  assert.equal(t.sheet?.parts[0].notes.length, 1)
  assert.equal(data.assets.length, 1)
  assert.deepEqual(sourceRange(data.book.tasks[0]), [1, 2])
  assert.equal(data.book.tasks[0].count, 4)
  assert.equal(data.book.tasks[0].offset, 0)
})
test('N115 exported practice beats keep their source and stop before the tail', async () => {
  const s = song([57, 60, 64])
  s.lyrics = { language: 'ja', cues: [{ t: 1.1, text: 'あ', marks: [1.1], planned: true, plannedEnd: 1.68 }] }
  const cut = lessonCut(s, setting, { lyrics: true, score: false, count: 4, bed: false }, 'test')
  const task = {
    ...individualTask(cut.setting, { key: 0, part: 'a', criteria: 'test', alias: 'p' }, '♪', 'G'),
    excerpt: cut.excerpt,
  }
  const data = await unpack(await isolatedTask(task, cut.song))
  const material = data.assets[0][1]
  assert.ok(!('size' in material))
  const cue = material.song.lyrics!.cues[0]
  assert.equal(cue.planned, true)
  assert.equal(cue.marks?.[0], cue.t)
  assert.ok(Math.abs(cue.plannedEnd! - 0.68) < 1e-6)
})
test('N115 first bar and local clock stay attached when a conductor has omitted the prior bar', () => {
  const s = song([57, 60, 64])
  s.sheet = duetDemo()
  s.sheet.omitted = [0]
  s.sheet.sync = [
    { beat: 4, time: 0.2 },
    { beat: 8, time: 3.2 },
  ]
  s.sheet.parts[0].notes[0].text = 'private_before'
  const region: Setting = { ...setting, range: [0, 3.2] }
  const opts = { lyrics: false, score: true, count: 0, bed: false }
  const cut = lessonCut(s, region, opts, 'clip')
  const notation = cut.song.sheet!
  assert.deepEqual(barPositions(notation), [0, 4])
  assert.equal(cut.excerpt.bar, 2)
  assert.ok(!JSON.stringify(notation).includes('private_'))
  assert.deepEqual(
    notation.parts[0].notes.map((n) => n.note),
    [59, 60, 57],
  )
  assert.equal(audioClock(notation)(0), 0.2)
  assert.equal(audioClock(notation)(4), 3.2)
  assert.equal(lessonCut(s, region, { ...opts, score: false }, 'b').song.sheet, undefined)
})
test('N118 calendar contains only selected dates, long UTF-8 lines are folded, pending and late flags are independent', () => {
  const t = task(),
    b = blank()
  const ts = +new Date('2025-02-10T12:00:00')
  const x = mergeSubmission(t, 'a', 'r', 'first', ts)
  b.tasks = [x, { ...t, id: 'later' }]
  const list = timeline(b, [{ ...take('a'), taskId: t.id, seconds: 4 }], 'submitted', ts + 86400000 * 3)
  assert.ok(list[0].unread && !list[0].late)
  assert.ok(Math.abs(list[0].length - 0.6) < 1e-6)
  assert.ok(list[1].late && !list[1].unread)
  assert.ok(!validDay('2025-02-30'))
  const ics = calendar([{ id: x.id, date: t.due, title: '予定'.repeat(40) + ',x;\nALT' }])
  assert.match(ics, /DTSTART;VALUE=DATE:20250211/)
  assert.ok(ics.split('\r\n').every((s) => new TextEncoder().encode(s).length <= 75))
  assert.ok(!ics.includes('\nALT'))
})
test('N122 older submissions, older feedback, duplicate receipts and multiple revisions keep latest answer', () => {
  const latest = setReply(mergeSubmission(task(), 'b', '2', 'Q2', 200), 'new', 300)
  const both = mergeSubmission(latest, 'a', '1', 'Q1', 100)
  assert.equal(both.reply, 'new')
  assert.equal(both.submission, 'b')
  assert.equal(mergeSubmission(both, 'extra', '1', 'Q1', 100), both)
  const old = mergeReply(both, response('f', 250, 'old'))
  assert.equal(old.reply, 'new')
  assert.equal(old.replies?.length, 2)
  assert.equal(mergeReply(old, response('f', 250, 'old')), old)
  const third = mergeReply(old, response('f3', 350, 'newest'))
  assert.equal(third.reply, 'newest')
  const b = blank()
  b.tasks = [third]
  const file: Archive = {
    version: 1,
    mode: '피드백',
    book: blank(),
    feedback: response('f', 250, 'old'),
    entries: [],
    assets: [],
  }
  assert.ok(incomingFile(b, file).duplicate && incomingFile(b, file).older)
  const local = { ...third, revision: 3, parent: 'parent' }
  const prior = {
    ...response('earlier', 405, 'older edition on slow network'),
    revision: 2,
    parent: 'previous',
  }
  b.tasks = [local]
  const diff = incomingFile(b, { ...file, feedback: prior })
  assert.ok(diff.older && diff.conflict && !diff.duplicate)
  assert.equal(diff.parent, 'previous')
  const result = mergeReply(local, prior)
  assert.equal(result.reply, third.reply)
  assert.equal(result.replies?.at(-1)?.id, 'earlier')
  const late = mergeSubmission(result, 'late-take', 'r-early', 'archived question', 500, 1)
  assert.equal(late.submission, 'b')
  assert.equal(evidenceForTask(late, []).last?.receipt, '2')
  const current = mergeReply(late, { ...response('f4', 400, 'latest'), revision: 3 })
  assert.equal(current.reply, 'latest')
})
import { commonPassages, followupPart, followupCopies } from '../src/coach/next/followups.ts'
import { raterStats, ballots, exportSelection, portfolioItems } from '../src/coach/next/evaluations.ts'
import type { LogItem } from '../src/coach/tools/log.ts'

const log = (id: string, tool: string, tag: string, props: Partial<LogItem> = {}): LogItem => ({
  id,
  tool,
  at: 5,
  tempo: 1,
  key: 0,
  range: [0, 1],
  tag,
  text: '',
  ...props,
})
test('N117 per-criterion pairwise disagreement drops abstentions, duplicates and other versions', () => {
  const s = log('s', 'N117', 'sample', { take: 't', done: true, link: 'v1' })
  const votes = [
    log('a', 'N117', 'vote', { take: 't', link: 's', author: 'Alice', values: [1, 0] }),
    log('b', 'N117', 'vote', { take: 't', link: 's', author: 'Bob', values: [4, 3] }),
    log('c', 'N117', 'vote', { take: 't', link: 's', author: 'Z', values: [4, 0] }),
    log('d', 'N117', 'vote', { take: 't', link: 's', at: 2, author: ' bob ', values: [1, 1] }),
    log('e', 'N117', 'vote', { take: 't', link: 'another', author: 'New', values: [1, 1] }),
  ]
  const [first, second] = raterStats(['onsets', 'vowels'], ballots(s, votes))
  assert.equal(first.rate, 2 / 3)
  assert.equal(first.wide, 2)
  assert.equal(first.max, 3)
  assert.equal(second.rate, undefined)
  assert.equal(second.unknown, 2)
  assert.equal(ballots({ ...s, done: false }, votes).length, 0)
  assert.equal(ballots({ ...s, link: 'v2', id: 'x' }, votes).length, 0)
})
test('N119 five unique, consenting task-linked singers, two repeated observations and isolated transposed short tasks', async () => {
  const b = blank(),
    s = song([56, 60, 63])
  b.teacher = true
  b.tasks = Array.from({ length: 5 }, (_, i) => ({
    ...task(),
    id: 'a' + i,
    origin: 'group',
    key: i + 1,
    initialKey: 1,
    range: [0, 3],
    excerpt: { start: 7, end: 10, tempo: 1 },
    reply: 'private_reply',
    submission: 'private_take',
    rubric: [{ goal: 'private_goal', criteria: 'private' }],
  }))
  b.entries = b.tasks.map((t, i) =>
    log('alias' + i, 'K01', 'group', { done: i < 4, link: t.id, text: 'private_student' + i }),
  )
  const takes = b.tasks.map((t, i) => ({ ...take('private_take' + i), taskId: t.id }))
  const get = () => commonPassages(b, takes, b.tasks[0], s)
  for (const t of takes)
    t.observation = { issues: [{ kind: 'pitch', start: 0.2, end: 0.5 }] } as typeof t.observation
  assert.deepEqual(get(), [])
  b.entries[4].done = true
  assert.equal(get().length, 1)
  const focus = get()[0]
  assert.equal(focus.pitch, 5)
  b.entries[4].text = ' Private_student0 '
  assert.deepEqual(get(), [])
  const cut = followupPart(s, b.tasks[0], focus.range, true)
  const copies = followupCopies(cut, b.tasks, 'rhythm', 'pulse')
  for (const [i, x] of copies.entries()) {
    assert.equal(x.initialKey, 1)
    assert.equal(x.key, i + 1)
    assert.deepEqual(sourceRange(x), [7, 9])
    assert.equal(x.parent, 'a' + i)
    const data = await isolatedTask(x, cut.song)
    assert.ok(!new TextDecoder().decode(data).replace('"privateNote":""', '').includes('private'))
    const packed = await unpack(data)
    assert.deepEqual(packed.entries, [])
    assert.equal(packed.book.tasks.length, 1)
  }
})
test('N121 export rechecks student consent, the task and the referenced recording including stale previews', () => {
  const b = blank(),
    t = { ...take('own'), taskId: 'work' }
  b.tasks = [task()]
  b.entries = [
    log('g', 'N121', 'goal'),
    log('a', 'N121', 'first', { link: 'g', take: t.id, data: t.taskId, done: true }),
    log('x', 'N121', 'unattempted', { link: 'g', done: true }),
  ]
  const check = () => exportSelection('g', b, [t], ['a', 'x'])
  assert.deepEqual(
    check().map((x) => x.e.id),
    ['a'],
  )
  assert.equal(portfolioItems('g', b, [t])[1].unattempted, true)
  assert.equal(exportSelection('g', b, [], ['a']).length, 0)
  b.entries[1].source = 'wrong'
  assert.equal(check().length, 0)
  b.entries[1].source = t.source
  b.entries[1].done = false
  assert.equal(check().length, 0)
  b.entries[1].done = true
  b.tasks = []
  assert.equal(check().length, 0)
  assert.equal(exportSelection('g', b, [take('own')], ['a']).length, 0)
})

import { fileInfo, canTrim, trimMedia } from '../src/coach/next/mediaCut.ts'
import { wave } from '../src/audio/mix.ts'

test('N116 the WAV contains only fully enclosed samples, not the adjacent conversation or the source name', async () => {
  const first = 10023,
    last = 35911
  const raw = new Float32Array(SR).fill(0.9)
  raw.fill(-0.25, first, last)
  const source = new File([wave(raw)], 'private-names.wav', { type: 'audio/wav' })
  const description = await fileInfo(source)
  assert.equal(description.duration, 1)
  const speech = { video: false, audio: 0 }
  const options = { ...speech, range: [(first - 0.2) / SR, (last + 0.4) / SR] as [number, number] }
  assert.equal(canTrim(description, options), true)
  assert.equal(canTrim(description, { ...speech, range: [0.7, 0.75] }), true)
  const controller = new AbortController()
  const crop = await trimMedia(source, options, controller.signal, () => {})
  assert.equal(crop.name, 'Stvorhy-clip.wav')
  assert.equal(crop.type, 'audio/wav')
  const frames = new DataView(await crop.arrayBuffer(), 44)
  assert.equal(frames.byteLength, (last - first) * 2)
  for (let i = 0; i < frames.byteLength; i += 2) assert.ok(Math.abs(frames.getInt16(i, true) + 8192) <= 1)
  assert.ok(Math.abs((await fileInfo(crop)).duration - (last - first) / SR) < 1e-6)
  for (const input of [
    { ...options, video: true },
    { ...options, audio: -1 },
    { ...options, audio: 1 },
    ...(
      [
        [-0.1, 1],
        [0.1, 1.02],
        [0.7, 0.71],
        [0.32, 0.1],
        [0, NaN],
      ] as [number, number][]
    ).map((range) => ({ ...options, range })),
  ]) {
    assert.equal(canTrim(description, input), false)
    await assert.rejects(
      trimMedia(source, input, controller.signal, () => {}),
      RangeError,
    )
  }
  controller.abort()
  await assert.rejects(
    trimMedia(source, options, controller.signal, () => {}),
    { name: 'AbortError' },
  )
})

test('N122 a locally written answer can be received once; identical words can be a later revision or a new attachment', () => {
  const local = setReply(mergeSubmission(task(), 'b', '2', 'Q2', 100), 'A', 300)
  const f = response('first', 300, 'A')
  const file: Archive = { version: 1, mode: '피드백', book: blank(), feedback: f, entries: [], assets: [] }
  const b = blank()
  b.tasks = [local]
  assert.ok(!incomingFile(b, file).duplicate)
  const received = mergeReply(local, f)
  assert.deepEqual(received.replies, [{ id: 'first', receipt: '2', reply: 'A', at: 300 }])
  assert.equal(mergeReply(received, f), received)
  const reissued = { ...f, id: 'copy' }
  assert.equal(mergeReply(received, reissued), received)
  b.tasks = [received]
  assert.ok(incomingFile(b, { ...file, feedback: reissued }).duplicate)
  const attachment = mergeReply(received, reissued, true)
  assert.equal(attachment.replies?.length, 2)
  assert.equal(mergeReply(attachment, reissued, true), attachment)
  const bAnswer = mergeReply(received, response('middle', 400, 'B'))
  const final = mergeReply(bAnswer, response('third', 500, 'A'))
  assert.deepEqual(
    final.replies?.map((r) => r.reply),
    ['A', 'B', 'A'],
  )
  assert.equal(final.answeredAt, 500)
  assert.equal(final.reply, 'A')
  assert.equal(mergeReply(final, f), final)
})
