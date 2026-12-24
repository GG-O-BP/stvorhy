import test from 'node:test'
import assert from 'node:assert/strict'
import { type Segment, SR, freq } from '../src/audio/core.ts'
import { tones, song, track } from './next-fixtures.ts'
import { boundary, restorePiece, assemble, type Cut } from '../src/coach/comp.ts'
import {
  matched,
  sameClip,
  abxCounts,
  shuffleIndices,
  votes,
  phraseSequence,
} from '../src/coach/next/blind.ts'
import {
  safePunch,
  perNote,
  alignMap,
  correspondences,
  elastic,
  noiseRanges,
  reduceNoise,
  mixAudit,
  loopRange,
  barLoop,
  repeatBar,
} from '../src/coach/next/production.ts'
const sine = (hz: number, n = 2 * SR) =>
  Float32Array.from({ length: n }, (_, i) => 0.17 * Math.sin((i * 2 * Math.PI * hz) / SR))
test('N083 ABX discrimination ignores abstentions, same PCM never evidence of improvement', () => {
  const x = sine(440),
    a = matched([x, x.map((v) => v * 0.5)])!
  assert.ok(sameClip(a[0], a[1]))
  const score = abxCounts([
    { id: 0, choice: 0 },
    { id: 1, choice: -1 },
    { id: 1, choice: 0 },
  ])
  assert.deepEqual(score, { correct: 1, tried: 2, unknown: 1, empty: false })
  assert.ok(shuffleIndices(2, false, () => 0)[0] === 1)
})
test('N084 repeated clips count once and unheard samples are unrated', () => {
  const list = shuffleIndices(3, true)
  assert.equal(list.length, 4)
  assert.equal(new Set(list).size, 3)
  assert.deepEqual(votes([1, 2, 0, 2], [2, 4, undefined, 5]), [
    { id: 1, score: 2, consistency: undefined },
    { id: 2, score: 4.5, consistency: 1 },
    { id: 0, score: undefined, consistency: undefined },
  ])
})
test('N085 one beat of padding at the song edges with explicit missing clips', () => {
  const a = track(tones([60]))
  a.samples = sine(220, SR)
  const q = phraseSequence([a, undefined, a], [0, 0.5], 0.5, [1, 0, 2], 0.25)!
  assert.deepEqual(q.present, [false, true, true])
  assert.equal(q.samples.length, 5 * SR)
  assert.equal(q.clips[1].subarray(0, 0.5 * SR).some(Boolean), false)
  assert.ok(q.clips[2].subarray(0.5 * SR).some(Boolean))
  const after = phraseSequence([a], [0.5, 1], 0.5, [0], 0)!
  assert.ok(!after.samples.subarray(SR).some(Boolean))
  const silent = { ...a, samples: a.samples.slice() }
  silent.samples.fill(0, SR / 4, (SR * 3) / 4)
  const result = phraseSequence([silent, a], [0.25, 0.75], 0.25, [1, 0], 0)!
  assert.deepEqual(result.present, [true, false])
  assert.ok(!result.clips[1].some(Boolean))
  assert.equal(phraseSequence([a], [1, 0.9], 0.2, [0], 0), undefined)
})
test('N086 restore just one piece and move only shared boundaries. Preserve clock across unequal fades', async () => {
  const xs: Cut[] = [
    { take: 'A', range: [0, 1] },
    { take: 'B', range: [1, 1.5] },
    { take: 'C', range: [1.5, 2] },
  ]
  const prior: Cut[] = [{ take: 'A', range: [0, 2] }]
  const result = restorePiece(xs, prior, [1, 1.5])
  assert.deepEqual(result, [{ take: 'A', range: [0, 1.5] }, xs[2]])
  const edge = boundary(xs, 1, 0.78, [0, 1.1], [0.89, 2])!
  assert.equal(edge.value, 0.89)
  assert.equal(edge.next[1].range[0], 0.89)
  const samples = sine(330)
  const a = await assemble(edge.next, async () => ({ samples, frames: [], start: 0 }), 30, 0.2)
  assert.equal(a.samples.length, 2 * SR)
  assert.equal(xs[1].range[0], 1)
  assert.ok(Math.abs(a.samples[SR] - samples[SR]) < 0.0001)
})
test('N087 include or omit a consonant 120 ms before the beat from one take only', () => {
  const x = track(tones([60]))
  x.diction = [{ consonant: 0.88, vowel: 1, evidence: 0.8, phones: 's' }]
  const y = safePunch(x, [{ t: 1, text: 'さ' }], 1, [0, 1.5])
  assert.ok(y.earlier < 0.88 && y.later > 1)
  assert.equal(y.hit[0].kind, 'consonant')
})
test('N088 per-note PSOLA with protected starts, ornament and exact untouched next note', () => {
  const x = track(tones([57, 59], 1, 60))
  x.samples = sine(freq(57))
  x.samples.set(sine(freq(59), SR), SR)
  const r: Segment = [0, 2],
    protect: Segment[] = [[0.53, 0.62]]
  const preview = perNote(x, r, [0, 1], 58, 440, 0.5, protect)!
  assert.equal(preview.amount, 0.5)
  assert.ok(preview.changed)
  assert.deepEqual(preview.x.slice(SR), preview.y.slice(SR))
  assert.deepEqual(preview.x.slice(0, 0.125 * SR), preview.y.slice(0, 0.125 * SR))
  assert.deepEqual(preview.x.slice(0.53 * SR, 0.62 * SR), preview.y.slice(0.53 * SR, 0.62 * SR))
  const original = perNote(x, r, [0, 1], 58, 440, 0, protect)!
  assert.equal(original.x, original.y)
})
test('N089 keep the intentional delay, align only the terminal anchor', () => {
  const marks = [
    { id: 'first', word: 'a', source: 0.3, target: 0.22, kind: 'start' as const },
    { id: 'last', word: 'b', source: 0.83, target: 0.74, kind: 'end' as const },
  ]
  const map = alignMap(marks, 0.25, ['last'], ['first'], [0, 1])!
  assert.deepEqual(map, [
    [0, 0],
    [0.3, 0.3],
    [0.83, 0.74],
    [1, 1],
  ])
  const x = new Float32Array(SR)
  x[Math.round(0.3 * SR)] = 1
  x[Math.round(0.83 * SR)] = 1
  const y = elastic(x, 0, map)
  assert.ok(y.slice(0.29 * SR, 0.31 * SR).some((v) => v > 0.25))
  assert.ok(y.slice(0.73 * SR, 0.75 * SR).some((v) => v > 0.25))
  assert.equal(x[Math.round(0.83 * SR)], 1)
  assert.equal(y.length, x.length)
  assert.equal(
    alignMap(
      marks.map((m, i) => ({ ...m, target: 1 - i * 0.8 })),
      1,
      [],
      [],
      [0, 1],
    ),
    undefined,
  )
})
test('N090 sibilant deletion residual is reversible. Protect さ to keep all original samples', () => {
  const x = track(tones([60]).map((f) => ({ ...f, hz: 0 })))
  x.samples = sine(7300)
  const rows = noiseRanges(x, [{ t: 0, text: 'さ' }], [0, 1], -60)
  assert.equal(rows[0].kind, 'ess')
  const a = reduceNoise(x.samples, 0, rows, [0], 9),
    b = reduceNoise(x.samples, 0, rows, [], 9)
  assert.deepEqual(a.y, x.samples)
  assert.ok(b.delta.some(Boolean))
  assert.ok(b.y.every((v, i) => Math.abs(v + b.delta[i] - x.samples[i]) < 1e-6))
})
test('N091 only mix contrast changes with bed gain, source pitch and PCM unchanged', () => {
  const s = song([60])
  s.backing = sine(100)
  s.student!.samples = sine(250)
  const a = mixAudit(s, { student: 0.4, guide: 0, backing: 0.2 }, 0)!,
    b = mixAudit(s, { student: 0.4, guide: 0, backing: 0.8 }, 0)!
  assert.ok(Math.abs(a.buried.contrast! - b.buried.contrast! - 12.04) < 0.02)
  assert.equal(s.student?.frames[0].hz, freq(60))
  assert.deepEqual(s.student!.samples, sine(250))
})
test('N092 integer sample loop remains exact after 20 bars and preserves offsets', () => {
  const range = loopRange(0.25, 4, 137)
  const input = sine(175)
  input[0] = 0.7
  const bar = barLoop([{ samples: input, start: 0.25, gain: 1 }], range).samples
  const full = repeatBar(bar, 20)
  assert.equal(full.length, 20 * Math.round((SR * 240) / 137))
  for (let k = 0; k < 20; k++) assert.equal(full[k * bar.length], input[0])
})

test('N086 a one-sample late start never reads the tail as a crossfade', async () => {
  const pcm = sine(440)
  const result = await assemble(
    [
      { take: 'a', range: [0, 1] },
      { take: 'b', range: [1, 2] },
    ],
    async (id) => ({ start: id === 'a' ? 0 : 1 + 1 / SR, samples: pcm, frames: [] }),
    20,
  )
  assert.ok(result.samples.every(Number.isFinite))
  assert.equal(result.samples.length, 2 * SR)
})
test('N087 the first and later consonant inside one Japanese cue have separate cut guards', () => {
  const s = track(tones([62]))
  s.diction = [
    {
      phones: 's',
      evidence: 0.8,
      parts: [
        { phones: 's', consonant: 0.2, vowel: 0.31, evidence: 0.8 },
        { phones: 'k', consonant: 1.05, vowel: 1.18, evidence: 0.7 },
      ],
    },
  ]
  const edge = safePunch(s, [{ t: 0.2, text: 'さか' }], 1.12, [0, 1.6])
  assert.equal(edge.hit.length, 1)
  assert.equal(edge.hit[0].range[0], 1.05)
  assert.ok(edge.earlier < 1.05 && edge.later > 1.18)
})

test('N089 pair only the same lyric cue, keep morae distinct and merge co-located vowel edges', () => {
  const a = track(tones([62])),
    b = track(tones([62]))
  const syllable = (t: number) => ({ phones: 'a', consonant: t, vowel: t, coda: t + 0.3, evidence: 0.8 })
  a.diction = [{ ...syllable(0.1), parts: [syllable(0.1), syllable(0.8)] }]
  b.diction = [{ ...syllable(0.17), parts: [syllable(0.17), syllable(0.87)] }]
  const q: Segment = [0, 1.6],
    text = [{ t: 0.1, text: 'あい' }]
  const points = correspondences(a, b, text, q, text)
  assert.equal(points.length, 4)
  assert.equal(alignMap([...points, points[0]], 0.5, [], [], q)?.length, 6)
  assert.ok(points[2].word.endsWith('2'))
  assert.deepEqual(correspondences(a, b, text, q, [{ ...text[0], text: 'あ' }]), [])
  assert.deepEqual(correspondences(a, b, text, q, [...text, { t: 0.7, text: 'い' }]), [])
  assert.deepEqual(correspondences(a, b, text, q, []), [])
})
test('N090 subtraction reconstructs original sample for sample within float precision', () => {
  const x = sine(8000, SR),
    q: Segment = [0.08, 0.26]
  const { delta, y } = reduceNoise(
    x,
    0,
    [
      { range: q, word: 0, kind: 'ess' },
      { range: [0.4, 0.8], word: 1, kind: 'breath' },
    ],
    [1],
    9,
  )
  assert.ok(delta.some((v) => v > 0.03))
  assert.ok(delta.every((v, i) => Math.abs(y[i] + v - x[i]) < 1e-7))
  assert.ok(delta.slice(0.26 * SR).every((v) => v === 0))
  assert.deepEqual(y.slice(0.26 * SR), x.slice(0.26 * SR))
})
