import test from 'node:test'
import assert from 'node:assert/strict'
import { freq, type Frame, type Segment } from '../src/audio/core.ts'
import { deviationScale } from '../src/charts/deviation.ts'
import { pitchPath, plotSize, showsDeviation } from '../src/charts/pitch.ts'
import {
  adjustRange,
  fixedRange,
  LivePitchRange,
  openRange,
  practiceRange,
  songRange,
} from '../src/charts/pitchRange.ts'
import { pitchDelta, pitchReading } from '../src/phrase.ts'
import type { Studio } from '../src/studio.ts'

function point(t: number, note: number, confidence = 1): Frame {
  return {
    t,
    hz: note ? freq(note) : 0,
    confidence,
    level: -12,
    peak: -8,
    center: 0,
    clarity: 1,
    air: 0,
    ring: 0,
  }
}

function run(start: number, note: number, count = 26) {
  return Array.from({ length: count }, (_, i) => point(start + i * 0.016, note))
}

test('pitch strokes skip only subpixel detail and keep isolated notes and breaks', () => {
  const data = Array.from({ length: 1500 }, (_, i) => 64 + Math.sin(i * 0.055) + (i === 219 ? 1.3 : 0))
  const frames = data.map((note, i) => point(i * 0.016, note))
  const t = frames.at(-1)!.t
  frames.push(point(t + 0.016, 0), point(t + 0.032, 64), point(t + 0.048, 72), point(t + 0.2, 72))
  const runs: number[][][] = []
  const pen = {
    moveTo(x: number, y: number) {
      runs.push([[x, y]])
    },
    lineTo(x: number, y: number) {
      runs.at(-1)!.push([x, y])
    },
  }
  pitchPath(
    pen,
    frames,
    (t) => t * 10,
    (note) => note * 16,
    440,
    0,
    frames.length,
  )
  assert.equal(runs.length, 4)
  for (const [start, end] of runs.slice(1)) assert.deepEqual(start, end)
  const path = runs[0]
  assert.ok(path.length < data.length / 2)
  let j = 1
  for (const [i, note] of data.entries()) {
    const x = frames[i].t * 10
    while (path[j][0] < x) j++
    const [x0, y0] = path[j - 1],
      [x1, y1] = path[j]
    const y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    assert.ok(Math.abs(y - note * 16) <= 0.18001)
  }
})

test('zoom anchors a note under the fingers and pan preserves the selected interval', () => {
  assert.deepEqual(adjustRange([48, 72], 12), [54, 66])
  assert.deepEqual(adjustRange([48, 72], 12, 0.25), [57, 69])
  assert.deepEqual(adjustRange([48, 72], 24, 0.3, 0.5), [53, 77])
  assert.deepEqual(adjustRange([21, 33], 12, 0.5, 0.1), [21, 33])
  assert.deepEqual(adjustRange([84, 108], 24, 0.2, 0.9), [84, 108])
  assert.deepEqual(adjustRange([58, 63], 0), [58, 63])
  assert.deepEqual(adjustRange([48, 72], 120), [21, 108])
})

test('volume and deviation can independently release space for the melody', () => {
  for (const level of [0, 36]) {
    for (const deviation of [0, 52]) {
      const { pitchTop, cut, levelTop, bottom } = plotSize(320, true, false, true, { level, deviation })
      assert.equal(bottom - levelTop, level)
      assert.equal(levelTop - cut, deviation)
      assert.equal(cut - pitchTop, 320 - 24 - 11 - level - deviation)
      const solo = plotSize(320, true, false, false, { level, deviation })
      assert.equal(solo.cut, solo.levelTop)
    }
  }
  const small = plotSize(90, false, true, true, { level: 120, deviation: 120 })
  assert.ok(small.pitchTop < small.cut && small.cut < small.levelTop && small.levelTop < small.bottom)
})

test('the guide-relative band uses a fixed zero across octaves, time offsets and corrections', () => {
  const { cut, levelTop } = plotSize(273, true, true, true)
  const { y, zero } = deviationScale(cut, levelTop)
  assert.equal(y(0), zero)
  assert.ok(y(100) > cut && y(-100) < levelTop && y(-20) - zero > 4)
  for (const base of [38, 60, 72, 89]) {
    const guide = point(2, base)
    const input = { ...point(2.008, base - 0.7), confidence: undefined }
    const delta = pitchDelta(input, guide)
    assert.equal(delta, -70)
    assert.equal(delta, pitchReading(input, [guide, point(2.08, base + 12)], 2.08, 432).delta)
    assert.equal(y(delta), y(-70))
    assert.equal(pitchDelta(point(2, base + 12), guide), 1200)
    assert.equal(pitchDelta(point(2.012, base), guide), undefined)
    assert.equal(pitchDelta({ ...input, confidence: 0.2 }, guide), undefined)
    assert.equal(pitchDelta(input, { ...guide, harmonic: true }), undefined)
  }
})

test('the cents band stays between lyrics and volume and reserves space across rests', () => {
  for (const [height, ruler] of [
    [69, false],
    [94, true],
    [273, true],
    [391, false],
    [840, true],
  ] as const) {
    const { top, pitchTop, cut, levelTop, bottom } = plotSize(height, ruler, true, true)
    assert.ok(top < pitchTop && pitchTop < cut && cut < levelTop && levelTop < bottom)
    assert.equal(plotSize(height, ruler, false, true).cut, cut)
    const single = plotSize(height, ruler, true, false)
    assert.equal(single.cut, single.levelTop)
    assert.ok(single.cut > cut)
  }
  const s = { song: {} } as Studio
  assert.equal(showsDeviation(s, true, true), false)
  const guide = { frames: run(0, 0), samples: new Float32Array(0), start: 0 }
  s.song.guide = guide
  assert.equal(showsDeviation(s, true, true), true)
  assert.equal(showsDeviation(s, false, true), false)
  assert.equal(showsDeviation(s, true, false), false)
  s.comparison = guide
  assert.equal(showsDeviation(s, true, false), true)
  Object.assign(s, { conditions: { speech: {} } })
  assert.equal(showsDeviation(s, true, true), false)
})

test('one ruler covers short extremes in the complete guide and both recordings', () => {
  const guide = [...run(0, 60, 13125), point(210, 81), point(210.02, 105, 0.15)]
  const take = [point(0, 46), point(2, 90, 0.1)]
  const prior = [point(100, 44)]
  assert.deepEqual(songRange(440, guide, take, prior), [42, 83])
  assert.deepEqual(songRange(440, guide, take), [44, 83])
  assert.deepEqual(songRange(440, guide), [58, 83])
  assert.deepEqual(songRange(440, run(0, 60)), [54, 66])
  assert.deepEqual(songRange(440, run(0, 0)), undefined)
  assert.deepEqual(songRange(440, [point(0, 60), point(1, 77)], undefined, undefined, [0, 1]), [54, 66])
})

test('the duet ruler fits both or just the selected lead', () => {
  const song = { guide: { frames: run(0, 51) }, duet: { frames: run(3, 80) } }
  const s = { song, liveOn: false, coach: {} } as unknown as Studio
  assert.deepEqual(practiceRange(s, 440, true, false), [49, 82])
  const solo = (pitchSolo: 'A' | 'B') => practiceRange(Object.assign(s, { pitchSolo }), 440, true, false)
  assert.deepEqual(solo('A'), [45, 57])
  assert.deepEqual(solo('B'), [74, 86])
  assert.equal(practiceRange(s, 440, false, false), undefined)
})

test('backing-only, hidden tracks, comparison, projected guides and fixed pitch windows stay independent', () => {
  const guide = { frames: run(0, 60) }
  const song = { guide, student: { frames: run(0, 46) } }
  const s = { song, liveOn: false, coach: { book: { pitchWindow: [53, 69] } } } as unknown as Studio
  assert.deepEqual(practiceRange(s, 440, false, false), undefined)
  assert.deepEqual(practiceRange(s, 440, false, true), [40, 52])
  assert.deepEqual(practiceRange(s, 440, true, true), [44, 62])
  assert.deepEqual(fixedRange(s, 440), [53, 69])
  const speech = { hz: [freq(53), freq(62)] }
  Object.assign(s, { liveOn: true, conditions: { speech } })
  assert.deepEqual(fixedRange(s, 440), [49, 66])
  const source = { guide: { frames: [point(0, 87), point(10, 60), point(30, 77), point(40, 88)] } }
  Object.assign(s.coach, { run: { follow: { song, source, path: [9], end: 40 } } })
  assert.deepEqual(practiceRange(s, 440, true, true), [58, 79])
})

test('silence, a short octave spike, disconnected peaks and vibrato never drive the microphone ruler', () => {
  const view = new LivePitchRange(440)
  const input = [
    ...run(0, 60),
    ...run(0.5, 86, 5),
    point(0.6, 0),
    point(0.61, 87),
    point(0.9, 89),
    ...run(1, 60),
  ]
  for (let i = 0; i < 80; i++) input.push(point(2 + i * 0.016, 71 + 0.25 * Math.sin(i * 0.6)))
  for (const p of input) assert.deepEqual(view.read(input, p.t), openRange)
})

test('a new register expands only its own edge in a single eased motion and survives rests and loop restarts', () => {
  const view = new LivePitchRange(440, [52, 68])
  const frames = run(0, 76)
  const samples: Segment[] = []
  for (let i = 0; i <= 100; i++) samples.push(view.read(frames, i / 100))
  assert.deepEqual(samples[16], [52, 68])
  assert.deepEqual(samples[42], [52, 74.5])
  assert.deepEqual(samples[68], [52, 81])
  for (let i = 1; i < samples.length; i++) {
    const delta = samples[i][1] - samples[i - 1][1]
    assert.equal(samples[i][0], 52)
    assert.ok(delta >= 0 && delta < 0.4)
  }
  assert.deepEqual(view.read([...frames, ...run(1.1, 0), ...run(2, 60)], 3), [52, 81])
  assert.deepEqual(view.read([], 0), [52, 81])
  assert.deepEqual(view.read(run(0, 44), 1), [39, 81])
  assert.deepEqual(view.read(run(0, 59), 0), [39, 81])
})

test('reduced motion keeps the same confirmation threshold and final range', () => {
  const view = new LivePitchRange(440)
  const frames = run(0, 80)
  assert.deepEqual(view.read(frames, 0.15, true), openRange)
  assert.deepEqual(view.read(frames, 0.17, true), [48, 85])
  assert.deepEqual(view.read(frames, 0.22), [48, 85])
})

test('low notes survive short dropouts and one wrong octave, but scattered pulses do not move the scale', () => {
  const view = new LivePitchRange(440)
  const low = run(0, 45).map((f, i) => (i % 4 === 2 ? point(f.t, 0) : i === 9 ? point(f.t, 33) : f))
  assert.deepEqual(view.read(low, 1), [40, 72])
  const pulses = Array.from({ length: 12 }, (_, i) => point(1.1 + i * 0.08, 80))
  assert.deepEqual(view.read(pulses, 2.2), [40, 72])
})

test('late pitch corrections and continuous harmonic estimates stay visible without chasing a single estimate', () => {
  const f = run(0, 0)
  const view = new LivePitchRange(440)
  assert.deepEqual(view.read(f, 0.48), openRange)
  for (const p of f) p.hz = freq(78)
  assert.deepEqual(view.read(f, 0.48), openRange)
  assert.deepEqual(view.read(f, 1.1), [48, 83])
  const rough = run(2, 41).map((p) => ({ ...p, harmonic: true, confidence: 0.2 }))
  assert.deepEqual(songRange(440, undefined, [...rough, point(3, 96, 0.2)]), [35, 47])
  assert.deepEqual(view.read(rough, 2.28), [48, 83])
  assert.deepEqual(view.read(rough, 3), [36, 83])
})
