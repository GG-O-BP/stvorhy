import test from 'node:test'
import assert from 'node:assert/strict'
import { freq, type Cue, type Frame } from '../src/audio/core.ts'
import { drawLyrics, type CueLayout, type Cursor, type Pen } from '../src/charts/cues.ts'
import { pitchReading, guideNotes, firstGuideNote, currentCue } from '../src/phrase.ts'

const point = (t: number, hz: number): Frame => ({
  t,
  hz,
  level: -15,
  peak: -12,
  ring: 0,
  center: 0,
  air: 0,
  clarity: 1,
})

test('lead-in reference follows the first score note through a short pitch scoop', () => {
  const frames = [
    point(0, 0),
    ...Array.from({ length: 30 }, (_, i) => point(0.64 + i * 0.02, freq(i < 2 ? 59.2 : 60))),
  ]
  assert.equal(firstGuideNote(frames, 440), 60)
  assert.equal(firstGuideNote(frames, 415), guideNotes(frames, 415)[0].note)
  assert.equal(frames[1].hz, freq(59.2))
  assert.equal(firstGuideNote([{ ...point(0, 440), harmonic: true }], 440), undefined)
  assert.equal(firstGuideNote([point(0.6, 440)], 440), 69)
})

test('live difference uses guide at the input frame, not the playhead or closest note', () => {
  const guide = [point(1, freq(60)), point(1.1, freq(67))]
  const { nearest, delta } = pitchReading(point(1, 392), guide, 1.1, 440)
  assert.equal(nearest, 0)
  assert.equal(delta, 700)
  assert.equal(pitchReading(point(1, freq(59.3)), guide, 1, 440).delta, -70)
  assert.equal(pitchReading(point(1, freq(60)), guide, 1, 432).delta, 0)
})

test('free practice, silence, unstable estimates and missing targets do not produce a match', () => {
  const guide = [point(1, 440)],
    voice = point(1, 444)
  assert.equal(pitchReading(voice, undefined, 1, 444).nearest, 0)
  assert.equal(pitchReading(voice, undefined, 1, 444).delta, undefined)
  for (const f of [
    undefined,
    point(1, 0),
    point(2, 440),
    { ...voice, harmonic: true },
    { ...voice, confidence: 0.4 },
  ]) {
    assert.equal(pitchReading(f, guide, 1, 440).delta, undefined)
  }
  assert.equal(pitchReading(voice, [point(1, 0)], 1, 440).delta, undefined)
  assert.equal(pitchReading(voice, [{ ...guide[0], confidence: 0.3, clarity: 0.5 }], 1, 440).delta, undefined)
})

test('cues keep the original onset and split repeated pitches across silent and missing frames', () => {
  const phrase = guideNotes(
    [
      point(0, 440),
      point(0.08, 440),
      point(0.1, 0),
      point(0.12, 440),
      point(0.2, 440),
      point(0.5, 440),
      point(0.57, 440),
    ],
    440,
  )
  assert.deepEqual(
    phrase.map((x) => [x.text, x.t, x.end]),
    [
      ['A4', 0, 0.08],
      ['A4', 0.12, 0.2],
      ['A4', 0.5, 0.57],
    ],
  )
  assert.equal(currentCue(phrase, -0.01), -1)
  assert.equal(currentCue(phrase, 0.11), 0)
  assert.equal(currentCue(phrase, 0.12), 1)
  assert.equal(currentCue(phrase, 0.5), 2)
  assert.equal(currentCue([], 1), -1)
})

function chart(cues: Cue[], height = 100, frames: Frame[] = [], y: (hz: number) => number = () => 55) {
  const cursor: Cursor = {
    time: 0,
    bounds: [0, 2],
    showLyrics: true,
    song: {
      name: '연습',
      kind: '내 파일',
      duration: 2,
      guide: { samples: new Float32Array(), start: 0, frames },
      lyrics: { language: 'ko', cues },
    },
  }
  const pointers: number[][] = []
  const measured: string[] = [],
    painted: string[] = []
  const pen = {
    save() {},
    restore() {},
    strokeText() {},
    beginPath() {},
    setLineDash() {},
    moveTo() {},
    lineTo(x: number, y: number) {
      pointers.push([x, y])
    },
    stroke() {},
    fillRect() {},
    fill() {},
    measureText(text: string) {
      measured.push(text)
      return { width: text.length * 14 }
    },
    fillText(text: string) {
      painted.push(text)
    },
  } as unknown as Pen
  const cache: { lyrics?: CueLayout } = {}
  function draw(time: number, alternate = false, start = 0) {
    painted.length = 0
    pointers.length = 0
    return drawLyrics(
      pen,
      { ...cursor, time, bounds: [start, start + 2] },
      (t) => 48 + 100 * (t - start),
      y,
      0,
      height,
      alternate,
      cache,
    )!
  }
  return { draw, measured, painted, pointers }
}

test('unvoiced lyrics follow surrounding onsets even when the reference syllables scroll out of sight', () => {
  const cues = [0, 0.3, 0.6, 1.2, 1.5, 1.8].map((t, i) => ({ t, text: '가나다라마바'[i] }))
  const frames = [
    point(0.38, 200),
    point(0.68, 0),
    { ...point(1.28, 600), harmonic: true },
    { ...point(1.32, 630), confidence: 0.2 },
    point(1.58, 240),
  ]
  const { draw } = chart(cues, 240, frames, (hz) => 400 - hz)
  const boxes = draw(0.63)
  assert.deepEqual(
    boxes.map((b) => b.y),
    [179, 179, 169, 149, 139, 139],
  )
  assert.deepEqual(
    draw(1.25, false, 0.5).map((b) => b.y),
    [169, 149, 139, 139],
  )
  assert.equal(frames[1].hz, 0)
})

test('a transient and an isolated high syllable do not pull the lyrics away from the phrase', () => {
  const cues = Array.from('가나다라마바', (text, i) => ({ t: i * 0.3, text }))
  const frames = [
    point(0.04, 200),
    point(0.08, 620),
    point(0.12, 200),
    point(0.38, 620),
    point(0.68, 200),
    point(0.98, 200),
    point(1.28, 340),
    point(1.58, 340),
  ]
  const { draw } = chart(cues, 240, frames, (hz) => 400 - hz)
  assert.deepEqual(
    draw(0.31).map((b) => b.y),
    [179, 179, 179, 179, 39, 39],
  )
  assert.equal(frames[3].hz, 620)
})

test('a supported leap keeps its direction and points to the guide, even as the active cue changes', () => {
  const cues = Array.from('가나다', (text, i) => ({ t: 0.5 * i, text }))
  const frames = [point(0.08, 200), point(1.08, 200)]
  const high = [0.52, 0.54, 0.56, 0.58, 0.6].map((t) => point(t, 340))
  const y = (hz: number) => 400 - hz
  const { draw, pointers } = chart(cues, 240, [frames[0], ...high, frames[1]], y)
  const initial = draw(0.49)
  const rise = initial[0].y - initial[1].y
  assert.ok(rise > 0 && rise <= 48)
  assert.equal(initial[0].y, initial[2].y)
  assert.equal(pointers.length, 1)
  assert.ok(high.some((f) => pointers[0][0] === 48 + 100 * f.t && pointers[0][1] === y(f.hz) + 5))
  const [pointer] = pointers
  assert.equal(draw(0.5)[1].y, initial[1].y)
  assert.deepEqual(pointers, [pointer])
  const gap = chart(cues, 240, [frames[0], high[0], high[4], frames[1]], y)
  assert.equal(gap.draw(0.5)[1].y, initial[0].y)
  assert.equal(gap.pointers.length, 0)
})

test('a short run fits along the guide without stacking or changing its onset order', () => {
  const cues = Array.from('한걸음씩', (text, i) => ({ t: 0.5 + i * 0.18, text }))
  const frames = cues.map(({ t }) => point(t + 0.04, 220))
  const { draw } = chart(cues, 200, frames, () => 150)
  const boxes = draw(0.6)
  assert.equal(boxes.length, cues.length)
  for (const [i, box] of boxes.entries()) {
    assert.equal(box.cue, cues[i])
    assert.equal(box.y, 129)
    const onset = 48 + 100 * box.cue.t
    assert.ok(box.x >= onset && box.x <= onset + 26)
    if (i) assert.ok(box.x - boxes[i - 1].x >= box.half + boxes[i - 1].half)
  }
})

test('crowded lyric positions survive highlighting, expiry, rewind and scrolling past earlier neighbours', () => {
  const cues = Array.from('하나둘셋넷', (text, i) => ({ t: 0.2 + i * 0.1, text }))
  const frames = cues.map(({ t }) => point(t + 0.04, 220))
  const { draw, measured } = chart(cues, 200, frames, () => 150)
  const initial = draw(0)
  assert.equal(initial.length, cues.length)
  const positions = (boxes: typeof initial) => boxes.map(({ cue, x, y, half }) => [cue.t, x, y, half])
  for (const { t: time } of [...cues, { t: 1.6 }, cues[0]]) {
    const boxes = draw(time)
    assert.deepEqual(positions(boxes), positions(initial))
    assert.deepEqual(
      boxes.filter((b) => b.current).map((b) => b.cue.t),
      time === 1.6 ? [] : [time],
    )
  }
  const moved = draw(0.52, false, 0.25)
  assert.deepEqual(
    moved.map((b) => [b.x, b.y]),
    initial.slice(1).map((b) => [b.x - 25, b.y]),
  )
  assert.equal(measured.length, cues.length)
})

test('short pitch charts leave a second row for the next cue under a wide active lyric', () => {
  const { draw } = chart(
    [
      { t: 0, text: '아에이오우아이우에오' },
      { t: 0.85, text: '끝' },
    ],
    62,
    [point(0.08, 293.66), point(0.93, 293.66)],
  )
  const boxes = draw(0)
  assert.deepEqual(
    boxes.map(({ cue, y }) => [cue.text, y]),
    [
      ['아에이오우아이우에오', 12],
      ['끝', 36],
    ],
  )
})

test('a wide current syllable claims every column it spans, preserving chronological keyboard targets', () => {
  const { draw, measured, painted } = chart([
    { t: 0, text: '가' },
    { t: 0.01, text: '가' },
    { t: 0.02, text: '다' },
    { t: 0.03, text: '가나다라마바사아' },
    { t: 0.95, text: '다' },
    { t: 1.99, text: '가' },
  ])
  const boxes = draw(0.03)
  assert.deepEqual(
    boxes.map((b) => [b.cue.t, b.y, b.current]),
    [
      [0, 36, false],
      [0.01, 60, false],
      [0.03, 12, true],
      [0.95, 36, false],
      [1.99, 12, false],
    ],
  )
  assert.equal(boxes.at(-1)!.x + boxes.at(-1)!.half, 248)
  assert.deepEqual(painted, ['가나다라마바사아', '가', '가', '다', '가'])
  assert.deepEqual(measured, ['가나다라마바사아', '가', '다'])
  // All three rows are occupied. The omitted cue must still be readable
  // when due, without displacing the neighbouring targets to new rows.
  const crowded = draw(0.02)
  assert.equal(crowded.find((b) => b.current)?.cue.t, 0.02)
  for (const b of crowded) {
    if (!b.current) assert.equal(b.y, boxes.find((old) => old.cue === b.cue)?.y)
    for (const other of crowded) {
      if (other !== b)
        assert.ok(Math.abs(b.x - other.x) >= b.half + other.half || Math.abs(b.y - other.y) >= 24)
    }
  }
  assert.deepEqual(draw(0.03), boxes)
})

test('a pinned chart reuses positions, repaints breath marks and updates after expiry and rewind', () => {
  const { draw, measured, painted } = chart([
    { t: 0, text: '숨', breath: '쉬기' },
    { t: 1.2, text: '결' },
  ])
  const first = draw(0)
  assert.deepEqual(painted, ['↟', '숨', '결'])
  assert.equal(draw(0.84, true), first)
  assert.deepEqual(painted, ['숨', '결'])
  assert.equal(measured.length, 2)
  assert.ok(draw(0.85).every((b) => !b.current))
  assert.equal(draw(1.2)[1].current, true)
  assert.deepEqual(draw(0.04), first)
})
