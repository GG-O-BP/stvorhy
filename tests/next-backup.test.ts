import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../src/coach/book.ts'
import { inventory } from '../src/coach/next/backupScope.ts'
import {
  MiB,
  inspectParts,
  makePart,
  openParts,
  planParts,
  checked,
  type Bundle,
} from '../src/coach/next/parts.ts'
import { song, take } from './next-fixtures.ts'
import type { LogItem } from '../src/coach/tools/log.ts'
function source(bytes = 0) {
  const b = blank()
  const entry = {
    id: 'x',
    tag: '',
    tool: 'K07',
    media: crypto.randomUUID(),
    range: [0, 1],
    text: 'teacher-filename',
    key: 0,
    tempo: 1,
    at: 3,
  } satisfies LogItem
  b.entries = [entry]
  const x = song([60])
  const library = {
    info: {
      name: x.name,
      kind: x.kind,
      id: 'song-id',
      uid: x.uid,
      profile: '',
      updated: 0,
      hasGuide: true,
      hasBacking: false,
      mix: { guide: 1, backing: 0 },
      duration: x.duration,
      key: 0,
      offset: 0,
      tempo: 1,
    },
    song: { ...x, student: undefined },
    original: { guide: x.guide!.samples },
  }
  const blob = new Blob([new Uint8Array(bytes), new Uint8Array([88, 22, 69])], { type: 'video/webm' })
  const bundle: Bundle = {
    library: [library],
    archive: { version: 1, mode: '백업', entries: [], book: b, assets: [], media: [[entry.media, blob]] },
  }
  return bundle
}
test('N129 preview follows actual protected media limits and selected takes and lesson files', () => {
  const b = source().archive.book
  const opts = { privateNotes: true, lessons: true, video: true, audio: true, takes: ['y'] }
  const rows = [take('y'), take('z')]
  assert.equal(inventory(b, rows, opts, true).files.length, 1)
  assert.equal(inventory(b, rows, opts, false).files.length, 0)
  assert.equal(inventory(b, rows, { ...opts, video: false }, true).files.length, 0)
  assert.equal(inventory(b, rows, { ...opts, privateNotes: false }, true).files.length, 0)
  assert.equal(inventory(b, rows, opts, true).items.length, 1)
  b.entries![0].take = 'z'
  assert.equal(inventory(b, rows, opts, true).files.length, 0)
})
test('N130 parts have no dependency on file names or order. Repeated and mixed groups are rejected', async () => {
  const plan = planParts(source(MiB * 2), false, 1)
  const volumes = await Promise.all([0, 1, 2].map(async (n) => new Blob([await makePart(plan, n)])))
  assert.equal(plan.count, 3)
  assert.equal(volumes[0].size, MiB)
  assert.deepEqual((await inspectParts([volumes[2], volumes[0]])).missing, [2])
  await assert.rejects(openParts([volumes[2], volumes[0]]))
  await assert.rejects(openParts([volumes[1], ...volumes]))
  const different = planParts(source(MiB * 2), false, 1)
  await assert.rejects(inspectParts([volumes[0], new Blob([await makePart(different, 1)])]))
  const data = await openParts(volumes.reverse())
  const blob = data.archive.media![0][1] as Blob
  assert.equal(blob.size, MiB * 2 + 3)
  assert.equal(blob.type, 'video/webm')
  assert.deepEqual(new Uint8Array(await blob.slice(-3).arrayBuffer()), new Uint8Array([88, 22, 69]))
  assert.equal(data.library[0].song.guide!.samples, data.library[0].original!.guide)
  assert.equal(data.library[0].info.uid, 'song')
  const b = source()
  b.library[0].song.student = song([62]).student
  assert.throws(() => checked(b))
  b.library = []
  b.archive.media = []
  assert.throws(() => checked(b))
})
test('N130 protected split requires explicit password and returns correct content after validation', async () => {
  const plan = planParts(source(), true, 1)
  await assert.rejects(makePart(plan, 0))
  const key = 'sample-only-test-phrase'
  const part = await makePart(plan, 0, key)
  const file = new Blob([part])
  assert.equal((await inspectParts([file])).encrypted, true)
  await assert.rejects(openParts([file]))
  const y = await openParts([file], key)
  assert.equal(y.library[0].info.uid, 'song')
  assert.equal(y.archive.book.entries![0].text, 'teacher-filename')
})

test('N129 excludes nested lesson links, treats score files as scores and excludes video replies without their prompt', () => {
  const b = source().archive.book
  const film = b.entries![0]
  const entry = { ...film, media: undefined }
  b.entries = [
    film,
    { ...entry, id: 'ask', link: film.id, tag: '?' },
    { ...entry, id: 'answer', link: 'ask', tag: '✓' },
    { ...entry, id: 'take', link: 'ask', tag: 'practice', tool: 'N114' },
    { ...entry, id: 'cycle', link: 'cycle' },
    { ...entry, id: 'cut', media: 'sheet', tool: 'N103' },
    { ...entry, id: 'part', media: 'part', tool: 'N139' },
    { ...entry, id: 'question', tool: 'K04' },
    { ...entry, id: 'room', media: 'sample', tool: 'N126' },
  ]
  const all = { privateNotes: true, lessons: true, video: true, audio: true, notes: true, takes: [] }
  const ids = (opts: Partial<typeof all>, secure = true) =>
    inventory(b, [], { ...all, ...opts }, secure).tools.map((e) => e.id)
  assert.deepEqual(ids({}), ['x', 'ask', 'answer', 'take', 'cut', 'part', 'question', 'room'])
  assert.deepEqual(ids({ lessons: false }), ['room'])
  assert.deepEqual(ids({ audio: false, video: false }), ['cut', 'part', 'question'])
  assert.deepEqual(ids({ video: false, notes: false }), ['cut', 'part', 'room'])
  assert.deepEqual(ids({ privateNotes: false }), [])
  assert.deepEqual(ids({}, false), ['question'])
})
