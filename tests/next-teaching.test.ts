import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sampleLesson,
  lessonGoal,
  openLesson,
  packageLesson,
  recommended,
  renderStep,
  validLesson,
} from '../src/coach/next/shortLesson.ts'
import { count, redraw, renderSketch, options, trace, scaffold, lead } from '../src/coach/next/sketch.ts'
import { freq, SR, midi } from '../src/audio/core.ts'
import { song } from './next-fixtures.ts'
import { savedTools } from '../src/coach/next/backupScope.ts'
import { originals } from '../src/coach/next/originals.ts'
import { examples } from '../src/coach/next/stpr.ts'
import { phraseNotes } from '../src/coach/next/mora.ts'
import { blank } from '../src/coach/book.ts'
import type { LogItem } from '../src/coach/tools/log.ts'

test('N143 comfort range covers only played notes in all twelve applications, including repeated text and rests', () => {
  for (const [i, [, , id]] of originals.entries()) {
    const x = { ...sampleLesson(), song: id, score: '0', simpleScore: '0' }
    for (const simple of [true, false]) {
      const g = lessonGoal(x, simple)
      const melody = examples[i].melody.map((n) => (simple ? Math.round(n * 0.5) : n))
      const notes = phraseNotes({ ...examples[i], melody }, g.root, g.bpm).tones.map((t) => t.note)
      assert.deepEqual(g.range, [Math.min(...notes, g.root), Math.max(...notes, g.root)])
    }
  }
})
test('N143 only approved shapes are interpreted, unknown fields and foreign content rejected', async () => {
  const x = { ...sampleLesson(), title: '課題', question: 'How?', instruction: '하나씩 듣기' }
  assert.ok(validLesson(x))
  assert.equal(recommended(x, [54, 67]), 'full')
  assert.equal(recommended(x, [54, 60]), 'simple')
  assert.equal(recommended(x, [61, 64]), 'listen')
  assert.ok(!validLesson({ ...x, song: 123 }))
  assert.ok(!validLesson({ ...x, simpleBpm: 160 }))
  assert.ok(!validLesson({ ...x, score: '0 2 3:9000' }))
  const f = new Blob([new Uint8Array([26, 69, 223, 163, 0, 0, 0, 0])], { type: 'video/webm' })
  const pack = packageLesson(x, f)
  assert.deepEqual((await openLesson(pack)).spec, x)
  assert.throws(() => packageLesson(Object.assign({}, x, { student: [1] }), f))
  await assert.rejects(openLesson(pack.slice(0, pack.size - 1)))
  await assert.rejects(openLesson(new Blob([pack, 'anything'])))
  assert.equal(renderStep(x, true, true, 440, 'a').lyrics?.language, 'ja')
  assert.ok(!renderStep(x, false, false, 440, 'a').student)
  assert.notEqual(renderStep(x, false, true, 440, 'b').uid, renderStep(x, false, true, 440, 'a').uid)
  const b = blank()
  b.entries = [
    { tool: 'N143', id: '1', media: 'vid' },
    { tool: 'N143', id: '2', link: '1' },
    { tool: 'N139', id: '3' },
  ] as LogItem[]
  const selection = { privateNotes: true, video: true, audio: true, lessons: true, takes: [] }
  assert.equal(savedTools(b, selection, false)?.length, 0)
  assert.equal(savedTools(b, selection, true)?.length, 3)
  assert.deepEqual(
    savedTools(b, { ...selection, video: false }, true)?.map((e) => e.id),
    ['3'],
  )
  assert.equal(savedTools(b, { ...selection, lessons: false }, true)?.length, 0)
})
test('N144 reverse and partial strokes respect remaining notes, exact guide and synthetic audio agree', () => {
  const m = song([60, 62, 64])
  const original = structuredClone(m)
  const rows = options(m.guide!.frames, [0, 5.6], 440)
  assert.equal(rows.length, 3)
  const q = rows[1].range
  const line = scaffold(trace(m.guide, q, 440), 62)
  assert.equal(line.length, count)
  const points = redraw(line, { i: 48, note: 65 }, { i: 16, note: 63 })
  assert.equal(points[32], 64)
  assert.ok(points.slice(0, 16).every((n, i) => n === line[i]))
  assert.deepEqual(points.slice(49), line.slice(49))
  const demo = renderSketch({ range: q, points }, 440, 'synthetic')
  assert.notEqual(demo.uid, m.uid)
  assert.ok(!demo.student)
  const target = demo.guide!.frames.find((f) => f.t >= lead + 0.8)!
  assert.ok(Math.abs(midi(target.hz) - 64) < 0.04)
  const samples = demo.guide!.samples
  let zero = 0
  for (let i = Math.floor((lead + 0.75) * SR); i < (lead + 0.85) * SR; i++)
    if (samples[i - 1] <= 0 && samples[i] > 0) zero++
  assert.ok(Math.abs(zero * 10 - freq(64)) < 11)
  assert.ok(samples.slice(0, Math.floor(SR * lead)).every((x) => !x))
  assert.throws(() => renderSketch({ range: q, points: points.map(() => NaN) }, 440, 'bad'))
  assert.deepEqual(m, original)
})
