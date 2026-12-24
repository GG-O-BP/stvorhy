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

function chart(cues: Cue[], height = 100, frames: Frame[] = []) {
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
  const measured: string[] = [],
    painted: string[] = []
  const pen = {
    save() {},
    restore() {},
    strokeText() {},
    beginPath() {},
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
  function draw(time: number, alternate = false) {
    cursor.time = time
    painted.length = 0
    return drawLyrics(
      pen,
      cursor,
      (t) => 48 + 100 * t,
      () => 55,
      0,
      height,
      alternate,
      cache,
    )!
  }
  return { draw, measured, painted }
}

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
