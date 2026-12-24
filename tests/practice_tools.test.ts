import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { exercise } from '../src/audio/exercises.ts'
import { SR, step, freq, type Frame } from '../src/audio/core.ts'
import { standard } from '../src/coach/criteria.ts'
import { adapt, evaluate, passages, matchNotes } from '../src/coach/performance.ts'
import { blank, sameTake } from '../src/coach/book.ts'
import { type Summary } from '../src/history.ts'
import { changes, secondPitch } from '../src/coach/tools/pitch.ts'
import { nextSupport, relatedPhrase, recurrence } from '../src/coach/tools/progress.ts'
import { catalog, findTools } from '../src/coach/tools/catalog.ts'
const x: NonNullable<Summary['conditions']> = {
  key: 0,
  tempo: 1,
  gate: -65,
  latency: 0,
  device: 'mic',
  a4: 440,
  bpm: 80,
  checked: true,
  range: [0, 1.6],
  guide: 1,
  backing: 1,
  backingKey: 0,
  freeTime: false,
  intent: '따라 부르기',
}
const take = {
  id: '1',
  source: 'exercise-1-x',
  created: 1,
  profile: 'p',
  conditions: x,
  role: '수강생',
  coverage: 95,
  match: 96,
} as Summary
const tone = (n = 69, start = 0, len = 100): Frame[] =>
  Array.from({ length: len }, (_, i) => ({
    hz: freq(n),
    t: start + i * step,
    level: -25,
    peak: -12,
    clarity: 1,
    ring: 0,
    center: 440,
    air: 0,
  }))
const g = tone()
test('A01 C03 compare only audible backing, keep legacy unknowns separate', () => {
  const b = { ...take, conditions: { ...x, backingKey: -2 } }
  assert.ok(!sameTake(take, b))
  assert.ok(
    sameTake(
      { ...take, conditions: { ...x, backing: 0 } },
      { ...b, conditions: { ...b.conditions, backing: 0 } },
    ),
  )
  assert.ok(!sameTake(take, { ...take, conditions: { ...x, backingKey: undefined } }))
})
test('A02 A04 guard unknown timing and retain signed bias', () => {
  for (const n of [-35, 35])
    assert.equal(evaluate(tone(69 + n / 100), g, x.range, x).summary.assessment?.signed, n)
  for (const checked of [true, false]) {
    const conditions = { ...x, checked }
    const observation = evaluate(g.slice(10), g, x.range, conditions).summary
    const a = { ...take, observation, conditions }
    assert.ok(adapt(blank(), [a, { ...a, id: '2' }], 80).bpm <= 80)
  }
})
test('A03 distinguish flat level, matched swell, sustain, leap and vibrato', () => {
  for (const drill of [2, 3, 4, 5]) {
    const song = exercise(drill, 60, 80, 1)
    const data = song.guide!.frames
    const measure = (frames: Frame[]) =>
      evaluate(frames, data, [0, song.duration], { ...x, criteria: { ...standard, drill } }).summary
        .assessment
    assert.equal(measure(data)?.pass, 100, JSON.stringify(measure(data)))
    if (drill === 4) assert.equal(measure(data.map((f) => ({ ...f, level: -24 })))?.pass, 0)
  }
})
test('A05 A06 mask only expression and separate silence from pitch', () => {
  const voice = tone(68.65)
  voice.slice(0, 12).forEach((f) => (f.hz = freq(68.35)))
  const res = evaluate(voice, g, x.range, {
    ...x,
    criteria: { ...standard, expression: [{ type: 'rise', range: [0, 0.2] }] },
  })
  assert.equal(res.rows[0].center, -35)
  assert.ok(
    evaluate(
      g.map((f) => ({ ...f, hz: 0, level: -110 })),
      g,
      x.range,
      x,
    ).notes[0].reasons.includes('silence'),
  )
  assert.ok(!res.notes[0].reasons.length)
})
test('A07 A08 detect disputed octaves, independent waveform period', () => {
  assert.equal(changes([g, tone(57)], x.range)[0].kind, 'octave')
  assert.ok(
    Math.abs(
      secondPitch(
        Float32Array.from({ length: SR }, (_, i) => Math.sin((i * 2 * Math.PI * 220) / SR)),
        12000,
        -60,
      ) - 220,
    ) < 1,
  )
})
test('B01 B02 B04 B05 B08 preserve note positions, omit held data and hold tempo on overload', () => {
  const a = exercise(1, 60, 80, 1)
  a.student = { ...a.guide!, frames: a.guide!.frames.map((f) => ({ ...f, hz: f.hz * 2 ** (-0.65 / 12) })) }
  const rows = recurrence(
    take,
    [
      take,
      take,
      { ...take, edits: [{ action: '보류' as const, range: [0, 1.6] as [number, number], value: 0 }] },
    ].map((take) => ({ song: a, take })),
    [0, 1.6],
  )
  assert.equal(rows[0].counts[0], 2)
  const notes = passages(a.guide!.frames, [0, 3.2])
  assert.equal(relatedPhrase(notes, notes)?.distance, 0)
  const pairs = matchNotes(
    notes,
    notes.filter((_, i) => i !== 1),
    false,
  )
  assert.equal(pairs.at(-1)?.goal, notes.at(-1))
  assert.equal(
    nextSupport({ ...take, observation: { ...evaluate(g, g, x.range, x).summary, clip: 1 } }, 1, 0.8, false)
      .tempo,
    1,
  )
})
test('All 96 IDs searchable in order, localized labels present', () => {
  const guide = readFileSync(new URL('../docs/practice-tools.ko.md', import.meta.url), 'utf8')
  assert.equal(catalog.length, 96)
  for (const r of catalog) {
    assert.equal(findTools(r.id)[0], r)
    assert.ok(guide.includes('| ' + r.id + ' | ' + r.text.split('|')[0] + ' |'), r.id)
    assert.ok(r.text.split('|').slice(0, 3).every(Boolean))
  }
})
