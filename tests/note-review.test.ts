import test from 'node:test'
import { excerpt, moments, pitchTrace, listenRange } from '../src/coach/listening.ts'
import assert from 'node:assert/strict'
import { freq, step, SR, type Frame } from '../src/audio/core.ts'
import { corrected, comparison, modulation } from '../src/coach/analysis.ts'
import { evaluate, evaluateForHistory, matchNotes, passages } from '../src/coach/performance.ts'
import { notePositions, type Passage } from '../src/coach/notes.ts'
import { guideNotes } from '../src/phrase.ts'

const tone = (k: number, n: number): Frame => ({
  t: k * step,
  hz: freq(n),
  level: -20,
  center: 900,
  peak: -7,
  ring: 0.2,
  air: 0.1,
  clarity: 0.9,
  confidence: 0.91,
})
const line = (count: number, pitch: (t: number, i: number) => number) =>
  Array.from({ length: count }, (_, i) => tone(i, pitch(step * i, i)))

test('short semitone runs, repeated note after a rest, and manual splits and joins', () => {
  const melody = line(60, (_, i) => 60 + (Math.floor(i / 6) % 2))
  assert.equal(passages(melody, [0, 2]).length, 10)
  const joined = corrected(melody, [{ range: [0, 1], action: '목표 음표', value: 0 }], true, 440)
  assert.equal(passages(joined, [0, 2]).length, 1)
  assert.equal(guideNotes(joined, 440).length, 1)
  const same = line(60, () => 64)
  const split = corrected(same, [{ range: [0, step * 20], action: '내 음표', value: 0 }], false, 440)
  assert.deepEqual(
    passages(split, [0, 2]).map((n) => n.start),
    [0, step * 20],
  )
  same[30] = { ...same[30], hz: 0, level: -115 }
  assert.deepEqual(
    passages(same, [0, 2]).map((n) => n.start),
    [0, 31 * step],
  )
  assert.ok(!same.some((x) => x.boundary))
})

test('navigation preserves pitch and time across close steps, rests and manual joins', () => {
  const melody = line(250, (t, i) => 60 + Math.floor(i / 28) + 0.27 * Math.sin(2 * Math.PI * 5 * t))
  melody[70].hz = 0
  melody[145].boundary = 'start'
  for (let i = 146; i < 185; i++) melody[i].boundary = 'join'
  const positions = notePositions(melody, [0.07, 3.8])
  assert.deepEqual(
    positions,
    passages(melody, [0.07, 3.8], true).map(({ start, last, end, pitch }) => ({ start, last, end, pitch })),
  )
  assert.ok(positions.some((p) => p.start === melody[145].t && p.last >= melody[184].t))
  for (const p of positions) {
    const values = melody
      .filter((f) => f.t >= p.start && f.t <= p.last)
      .map((f) => 69 + 12 * Math.log2(f.hz / 440))
    values.sort((a, b) => a - b)
    assert.equal(p.pitch, values[Math.floor(values.length / 2)])
  }
})

test('vibrato rate, width and drift stay independent and raw frames survive', () => {
  for (const width of [20, 50, 70, 90, 110, 140, 180]) {
    const data = line(155, (t) => 69 + (width / 200) * Math.sin(2 * Math.PI * 5.75 * t + 0.4) + 0.11 * t)
    const initial = structuredClone(data)
    const notes = passages(data, [0, 3])
    assert.equal(notes.length, 1)
    assert.ok(Math.abs(notes[0].pitch - 69.135) < 0.05)
    if (width >= 50) assert.ok(Math.abs(notes[0].drift! - 22) < 1)
    assert.deepEqual(
      guideNotes(data, 440).map((x) => x.text),
      ['A4'],
    )
    const vib = modulation(data)
    if (width >= 50) {
      assert.ok(vib && Math.abs(vib.rate - 5.75) < 0.07)
      assert.ok(Math.abs(vib.slope - 11) < 0.1)
      assert.ok(Math.abs(vib.width - width) < 0.1)
    } else assert.equal(vib, undefined)
    assert.deepEqual(data, initial)
  }
  assert.equal(modulation(line(80, (t) => 62 + 2 * t)), undefined)
  assert.equal(modulation(line(55, (t) => 62 + Math.sin(35 * t)).filter((_, i) => i !== 23)), undefined)
  assert.equal(
    modulation(line(55, (t) => 62 + 0.6 * Math.sin(35 * t)).map((f) => ({ ...f, peak: 0 }))),
    undefined,
  )
})

test('withhold sparse, slightly below threshold even if rounded, too short and peak-limited comparisons', () => {
  const guide = line(200, () => 63)
  assert.equal(comparison(guide.slice(0, 109), guide).reason, '비교 부족')
  assert.equal(comparison(guide.slice(0, 109), guide).match, null)
  assert.equal(comparison(guide.slice(0, 110), guide).match, 100)
  assert.equal(comparison(guide, guide, 440, [0, 4 * step]).error, null)
  assert.equal(comparison(guide).reason, '목표 없음')
  const tooLoud = guide.map((f, i) => (i < 4 ? { ...f, peak: -0.2 } : f))
  const e = evaluate(tooLoud, guide, [0, 4])
  assert.equal(e.stats.reason, '입력 과다')
  assert.equal(e.stats.match, null)
  assert.equal(e.summary.centers, undefined)
  assert.equal(e.stable, false)
})

test('late and missing target, extra voice, last of 2,200 notes and no duplicate assignments', () => {
  const data = Array.from({ length: 2200 }, (_, i) =>
    Array.from({ length: 9 }, (_, j) => tone(12 * i + j, 60 + 2 * (i % 6))),
  ).flat()
  const e = evaluate(data, data, [0, 500])
  assert.equal(e.summary.matched, 2200)
  assert.equal(e.notes.at(-1)?.row?.t, data.at(-9)?.t)
  assert.equal(e.unpaired.length, 0)
  const verse = (offset: number) => Array.from({ length: 15 }, (_, i) => tone(offset + i, 67))
  const q = evaluate(
    [...verse(0), ...verse(88), ...verse(250)],
    [...verse(0), ...verse(40), ...verse(80)],
    [0, 5],
  )
  assert.deepEqual(
    q.notes.map((n) => n.row?.heard),
    [0, undefined, 88 * step],
  )
  assert.equal(q.unpaired[0].start, 250 * step)
  assert.equal(q.notes[2].row?.onset, undefined)
})

test('sparse alignment matches dense optimal costs for variable tempo, omissions and insertions', () => {
  let seed = 0x1246
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const sequence = () => {
    let t = 0
    return Array.from({ length: Math.floor(rand() * 35) }, () => {
      t += 0.12 + 0.39 * rand()
      return { start: t, end: t + 0.08 + 0.23 * rand(), pitch: 55 + rand() * 17 } as Passage
    })
  }
  for (let k = 0; k < 250; k++) {
    const g = sequence(),
      v = sequence(),
      elastic = k % 2 === 0
    const cost = (a: Passage, b: Passage) =>
      Math.min(1.35, Math.abs(a.pitch - b.pitch) * 0.38) +
      Math.abs(a.start - b.start) / (elastic ? 0.8 : 0.26) +
      0.16 * Math.abs(Math.log((a.end - a.start) / (b.end - b.start)))
    const matrix = Array.from({ length: g.length + 1 }, (_, i) =>
      Array.from({ length: v.length + 1 }, (_, j) => (i + j) * 1.2),
    )
    for (let i = 1; i <= g.length; i++)
      for (let j = 1; j <= v.length; j++)
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1.2,
          matrix[i][j - 1] + 1.2,
          matrix[i - 1][j - 1] + cost(g[i - 1], v[j - 1]),
        )
    const pairs = matchNotes(g, v, elastic)
    for (let i = 1; i < pairs.length; i++)
      assert.ok(
        pairs[i - 1].goal.start < pairs[i].goal.start && pairs[i - 1].sung.start < pairs[i].sung.start,
      )
    const total = pairs.reduce(
      (s, p) => s + cost(p.goal, p.sung),
      1.2 * (g.length + v.length - 2 * pairs.length),
    )
    assert.ok(Math.abs(total - matrix[g.length][v.length]) < 1e-8)
  }
})

test('time-aligned excerpts pad partial recordings and leave the waveform untouched', () => {
  const samples = new Float32Array(SR * 2).fill(0.3)
  const track = { samples, start: 2, frames: [] }
  const clip = excerpt(track, [1.5, 4.5])!
  assert.equal(clip.length, 3 * SR)
  assert.equal(clip[SR / 2 - 1], 0)
  assert.equal(clip[SR / 2], 0)
  assert.equal(clip[SR / 2 + 500], samples[0])
  assert.equal(clip[SR * 2.5 + 1], 0)
  assert.equal(samples[0], Math.fround(0.3))
  assert.equal(excerpt(track, [0, 2]), undefined)
  assert.equal(excerpt(track, [4, 5]), undefined)
})
test('missing estimates break the trace, optional timing and pitch do not leak into flags', () => {
  const data = line(40, () => 62)
  data[17].harmonic = true
  const path = pitchTrace(
    data,
    (t) => t,
    (x) => x,
  )
  assert.equal(path.match(/M/g)?.length, 2)
  const e = evaluate(
    data,
    line(40, () => 60),
    [0, 1],
  )
  assert.equal(moments(e, [], [], false, false)[0].status, '대응')
  assert.equal(moments(e, [], [], true, false)[0].status, '차이')
  const item = moments(
    e,
    [{ t: 0, text: '너' }],
    [{ range: [0, 0.62], action: '보류', value: 0 }],
    true,
    false,
  )[0]
  assert.equal(item.mark, '보류')
  assert.equal(item.syllable, '너')
  assert.deepEqual(listenRange(item, [0, 0.75], 1), [0, 0.75])
})

test('local overload cannot enter the feedback list even when global coverage is excellent', () => {
  const guide = Array.from({ length: 20 }, (_, n) =>
    Array.from({ length: 30 }, (_, i) => tone(n * 38 + i, 63 + (n % 4))),
  ).flat()
  const sung = guide.map((f, i) => (i < 30 ? { ...f, peak: i < 3 ? 0 : -6, hz: f.hz * 1.35 } : f))
  const result = evaluate(sung, guide, [0, 18])
  assert.equal(result.stable, true)
  assert.equal(result.summary.matched, 20)
  const item = moments(result, [], [], true, false)[0]
  assert.equal(item.status, '검토')
  assert.equal(item.row?.over, true)
})

test('saving long free and guided takes yields the same summary as detailed review', () => {
  const voice = line(4000, (t) => 60 + (Math.floor(t * 2) % 5))
  voice[32].harmonic = true
  voice[230].confidence = 0.2
  for (const guide of [[], line(4000, (t) => 60 + (Math.floor(t * 2) % 5))]) {
    const { stats, summary, unpaired } = evaluate(voice, guide, [0.1, 61])
    assert.deepEqual(evaluateForHistory(voice, guide, [0.1, 61]), { stats, summary })
    if (!guide.length) assert.ok(unpaired.length > 50)
  }
})
