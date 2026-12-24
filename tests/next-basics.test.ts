import test from 'node:test'
import assert from 'node:assert/strict'
import {
  wordDifferences,
  correctReading,
  mergeLine,
  timing,
  lyricWindows,
  appendWindow,
  approvedLines,
} from '../src/coach/tools/words.ts'
import { relatedPhrase, recurrence, nextSupport } from '../src/coach/tools/progress.ts'
import { lessonBars, classBars, type Participation } from '../src/coach/tools/teaching.ts'
import { pitchHistory } from '../src/coach/tools/range.ts'
import { differences, standard } from '../src/coach/criteria.ts'
import { evaluate } from '../src/coach/performance.ts'
import { equalize, matchedLevel } from '../src/coach/tools/audio.ts'
import { recallDate, daysAfter, day, type LogItem } from '../src/coach/tools/log.ts'
import { passages } from '../src/coach/notes.ts'
import { type Sheet } from '../src/coach/score.ts'
import { type Cue } from '../src/audio/core.ts'
import { parseKana, fromRomaji, reading } from '../src/audio/kana.ts'
import { renderMora } from '../src/audio/japanese.ts'
import { take, conditions, tones, song, track } from './next-fixtures.ts'

test('N001 the guide, not the detected span, defines what needs checking', () => {
  const g = tones([60, 62, 64, 65, 67]),
    spec = conditions([0, 9.6])
  for (const i of [-1, 2, 4]) {
    const v =
      i === 4
        ? g.slice(0, 400)
        : g.map((f, j) => (i === Math.floor(j / 100) ? { ...f, hz: 0, level: -110, peak: -94 } : f))
    const observation = evaluate(v, g, spec.range, spec).summary
    const a = observation.assessment!
    assert.equal(a.required, 5)
    assert.equal(a.verified, i < 0 ? 5 : 4)
    assert.equal(a.passed, a.verified)
    assert.deepEqual(a.missing, i < 0 ? [] : [i + 1])
    for (const change of [true, false]) {
      const next = nextSupport({ ...take('v', spec), observation }, 1, 1, change)
      assert.deepEqual(next, { guide: i < 0 && change ? 0.85 : 1, tempo: i < 0 && !change ? 1.05 : 1 })
    }
  }
})
test('N002 rhythm and pitch criteria survive retries', () => {
  for (const mode of ['pitch', 'rhythm'] as const) {
    const cond = { ...conditions(), criteria: { ...standard, mode } },
      t = take('0', cond)
    const rows = ['1', '2', '3'].map((id) => ({ take: take(id, cond), song: song([69], [68.3]) }))
    const score = evaluate(tones([68.3]), tones([69]), cond.range, cond).summary
    const g = recurrence(t, rows, cond.range)[0]
    assert.equal(score.assessment?.pass, mode === 'rhythm' ? 100 : 0)
    assert.equal(g.counts[0], mode === 'rhythm' ? 0 : 3)
    assert.equal(score.issues?.filter((x) => x.kind === 'pitch').length ?? 0, mode === 'rhythm' ? 0 : 1)
  }
})
function sheet(meter: Sheet['meter']): Sheet {
  return {
    title: 'あ',
    meter,
    tempo: [{ at: 0, bpm: 120 }],
    parts: [{ name: 'v', notes: [{ note: 69, start: 0, end: 12 }], gain: 1 }],
    selected: 0,
  }
}
test('N003 anacrusis, time signature and tempo use the actual score clock', () => {
  for (const n of [3, 4]) assert.equal(lessonBars({ sheet: sheet([n, 4]) }, [0, 6]).length, 12 / n)
  const s = sheet([3, 4])
  s.barlines = [0, 1, 4, 7, 10, 12]
  s.tempo.push({ at: 4, bpm: 60 })
  assert.deepEqual(
    lessonBars({ sheet: s }, [0, 12]).map((x) => x.range),
    [
      [0, 0.5],
      [0.5, 2],
      [2, 5],
      [5, 8],
      [8, 10],
    ],
  )
  assert.ok(lessonBars(undefined, [0, 6]).every((x) => !x.timed))
})
test('N004 global input faults, duplicate votes and the consent threshold', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    consent: true,
    task: { id: 't' + i },
    takes: [
      { taskId: 't' + i, conditions: conditions([0, 6]), observation: { assessment: { reason: 'input' } } },
    ],
  })) as Participation[]
  const result = () => classBars(rows, [0, 6], lessonBars({ sheet: sheet([3, 4]) }, [0, 6]))
  assert.ok(result().every((r) => r.difficulty === 0))
  for (let i = 0; i < 10; i++) rows[0].takes.push({ ...take(String(i), conditions([1.5, 3])), taskId: 't0' })
  assert.deepEqual(
    result().map((x) => x.tries),
    [1, 0, 0, 0],
  )
  assert.equal(result()[0].bar, 2)
  rows[4].consent = false
  assert.deepEqual(result(), [])
})
test('N005 a linked recall resets the review interval without moving other cards', () => {
  const d = day(),
    a = { tool: 'B03', id: 'a', due: daysAfter(d, -1), values: [3] } as LogItem,
    b = { ...a, id: 'b', link: 'a', at: d }
  assert.equal(recallDate(a, [a, b]), daysAfter(d, 3))
  assert.equal(recallDate({ ...a, id: 'c' }, [a, b]), a.due)
})
test('N006 repeated D4 is summarized within sessions before aggregating sessions', () => {
  const a = [60, 62, 60, 62]
  for (const b of [
    [60, 62, 60, 61.6],
    [60, 61.6, 60, 62],
  ]) {
    const data = [{ song: song(a, b), take: take('t', conditions([0, 7.6])) }]
    const d = pitchHistory(data).find((x) => x.note === 62)!
    assert.equal(d.ct, -20)
    assert.equal(d.count, 2)
    assert.equal(d.rows.length, 1)
    assert.equal(pitchHistory(data, true).find((x) => x.note === 62)!.count, 1)
  }
})
test('N007 the ninth interval is visible, transposition fits, opposite leaps do not', () => {
  const a = [60, 62, 64, 65, 67, 69, 71, 72, 60],
    m = (xs: number[]) => passages(tones(xs), [0, 18])
  const other = relatedPhrase(m(a), m([...a.slice(0, 8), 77]))!
  assert.deepEqual(other.different, [9])
  assert.equal(other.fit, false)
  assert.equal(relatedPhrase(m(a), m(a.map((x) => x + 2)))?.fit, true)
  assert.equal(relatedPhrase(m([60, 68, 60]), m([60, 53, 60]))?.fit, false)
})
const lyric = (text: string, t = 0): Cue => ({ t, text })
test('N008 end of mora is not the next vowel, and must be marked', () => {
  for (const extra of [0, 1]) {
    const t = track([])
    t.diction = [
      { coda: 0.25, vowel: 0.12, evidence: 1, phones: 'n' },
      { vowel: 0.82 + extra, evidence: 1, phones: 'a' },
    ]
    const cues = [lyric('さん'), lyric('あ', 0.8 + extra)]
    assert.equal(timing(t, cues, 0, true)?.duration, undefined)
    const v = timing(t, cues, 0, true, 0.41)
    assert.equal(v?.duration, 160)
    assert.equal(v?.length, 570 + extra * 1000)
  }
})
test('N009 alternate readings belong to one occurrence and original spelling is retained', () => {
  const a = [{ ...lyric('は'), allowed: 'wa' }, lyric('は', 1), lyric('わ', 2)]
  const b = [lyric('わ'), lyric('わ', 1), lyric('わ', 2)]
  assert.deepEqual(
    approvedLines(a, b).map((x) => x.accepted),
    [true, false, false],
  )
  assert.deepEqual(wordDifferences(a, b), [{ t: 1, from: 'は', to: 'わ' }])
  assert.equal(a[0].text, 'は')
})
test('N010 no 420-character cutoff and half-open chunk boundaries', () => {
  for (const pos of [418, 419, 420, 421, 4500]) {
    const a = 'な'.repeat(pos),
      b = 'そ'.repeat(1100)
    for (const x of ['', 'は'])
      assert.deepEqual(wordDifferences([lyric(a + x + b)], [lyric(a + 'わ' + b)]), [
        { t: 0, from: x, to: 'わ' },
      ])
  }
  const locked = { ...lyric('い', 1), locked: true }
  const candidates = [lyric('い', 1), lyric('う', 2.02), lyric('え', 2.04)]
  const original = { ...lyric('あ', 0), marks: [0], planned: true, spoken: 'あ', breath: 'B' }
  const line = mergeLine([original, locked, lyric('お', 2)], [0, 3], candidates)
  assert.equal(line[0], original)
  assert.equal(line[1], locked)
  assert.equal(line[2].text, 'う')
  const direct = correctReading(original, 'お')
  assert.equal(direct.breath, 'B')
  assert.equal(direct.spoken, undefined)
  assert.equal(direct.marks, undefined)
  assert.equal(correctReading(locked, 'え'), locked)
  const w = lyricWindows([{ ...lyric('き', 43), locked: true }], [0, 95])
  assert.deepEqual(
    w.map((q) => q.core),
    [
      [0, 43],
      [43, 91],
      [91, 95],
    ],
  )
  const incoming = w
    .slice(0, 2)
    .reduce((a, q) => appendWindow(a, [lyric('き', 43 - q.input[0])], q), [] as Cue[])
  assert.deepEqual(incoming, [lyric('き', 43)])
})
test('N011 match over shared signal only and leave very short takes untouched', () => {
  const a = new Float32Array(4000).fill(0.2),
    b = new Float32Array(4000).fill(0.2, 0, 1000)
  const [x, y] = equalize(a, b)
  assert.ok(Math.abs(20 * Math.log10(x[0] / y[0])) < 0.5)
  assert.equal(
    matchedLevel([a, b], () => false),
    undefined,
  )
  assert.equal(equalize(a, b.subarray(0, 40))[0], a)
  assert.equal(a[0], Math.fround(0.2))
})
test('N012 named criteria order does not change meaning and unknown conditions stay separate', () => {
  const a = take(),
    b = take()
  b.conditions!.criteria = { length: 140, entry: 100, cents: 50, mode: 'both' }
  assert.deepEqual(differences(a, b), [])
  b.conditions!.backingKey = -2
  assert.deepEqual(differences(a, b), ['backingKey'])
  assert.deepEqual(differences(a, { ...b, conditions: undefined }), ['unknown'])
})
test('Japanese mora timing, multiple scripts and pronunciation candidates', () => {
  assert.equal(parseKana('キャーッンきゃきや').length, 7)
  assert.deepEqual(
    parseKana('きって').map((x) => x.kind),
    ['plain', 'stop', 'plain'],
  )
  assert.equal(parseKana('すき')[0].weak, true)
  assert.equal(fromRomaji("gakkou kin'en konnichiwa"), 'がっこう きんえん こんにちは'.replace('は', 'わ'))
  assert.equal(reading(lyric('キット')).ko, '킷토')
  assert.equal(reading(lyric('明日')).ready, false)
  const a = renderMora(
    ['kyo', 'u', 'ga', 'cl', 'ko', 'N'].map((text, i) => ({ text, t: i * 0.11 })),
    true,
  )
  assert.equal(a.map((c) => reading(c).kana).join(''), 'きょうがっこん')
  assert.ok(Math.abs(a[2].mora![1].offset - 0.11) < 1e-6)
})
