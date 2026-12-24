import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lessonWindow, shapePair, slice, useAsGuide } from '../src/lessonAudio.ts'
import { earExercise } from '../src/earExercise.ts'
import { SR, step, type Song, type Track } from '../src/audio/core.ts'
import { spread, drawInk } from '../src/charts/voiceInk.ts'
import type { Studio } from '../src/studio.ts'
import type { Pen } from '../src/charts/cues.ts'

function voice(): Track {
  return {
    start: 2,
    samples: Float32Array.from({ length: SR }, (_, j) => Math.sin((2 * Math.PI * 330 * j) / SR) * 0.6),
    frames: Array.from({ length: 62 }, (_, i) => ({
      t: 2 + i * step,
      hz: 330,
      level: -8,
      peak: -5,
      confidence: i === 9 ? 0.1 : 0.9,
      clarity: 1,
      air: 0,
      ring: 0,
      center: 0,
    })),
  }
}

test('the selected interval includes track offsets and leaves source samples intact', () => {
  const song = voice()
  const source = song.samples.slice()
  const note = slice(song, [1.75, 2.5])!
  assert.equal(note.length, Math.round(SR * 0.75))
  assert.equal(note[0], 0)
  assert.equal(note[SR / 4 + 210], source[210])
  assert.equal(Math.abs(note.at(-1)!), 0)
  assert.equal(slice(song, [3, 3.2]), undefined)
  const pair = shapePair(note, 12, 0.5)
  assert.ok(pair.every((p) => p.every((x) => Math.abs(x) <= 0.9000001)))
  const j = Math.floor(note.length / 2)
  assert.ok(Math.abs(20 * Math.log10(pair[1][j] / pair[0][j]) - 12) < 0.001)
  assert.deepEqual(song.samples, source)
})

test('lesson window retains a selected loop, then follows the current syllable', () => {
  const s = {
    song: {
      lyrics: {
        cues: [
          { t: 1, text: '이' },
          { t: 2.5, text: '음' },
        ],
      },
    },
    duration: 10,
    time: 1.34,
    activeLoop: true,
    loop: [1.12, 1.53],
  } as Studio
  assert.deepEqual(lessonWindow(s).bars, [1.12, 1.53])
  s.activeLoop = false
  assert.deepEqual(lessonWindow(s), { bars: [1, 2.5], name: '이' })
  s.time = 8
  assert.ok(lessonWindow(s).bars[1] - lessonWindow(s).bars[0] <= 1.21)
})

test('three repetitions preserve the requested pitch change and silence between measured notes', () => {
  let guide: Song | undefined
  const student = voice()
  const s = {
    song: { student, lyrics: { cues: [{ t: 2, text: '음' }] } },
    prefs: { bpm: 90 },
    coach: {
      practice(song: Song) {
        guide = song
      },
    },
    emit() {},
  } as unknown as Studio
  useAsGuide(s, [2, 3], student.samples, '음', 100)
  assert.ok(guide?.guide)
  const g = guide.guide
  assert.equal(guide.lyrics!.cues.length, 3)
  for (const { t } of guide.lyrics!.cues) {
    const j = Math.round(SR * t)
    assert.deepEqual(g.samples.subarray(j, j + SR), student.samples)
    assert.ok(g.samples.subarray(j + SR, j + SR + 16000).every((x) => x === 0))
    assert.ok(g.frames.filter((f) => f.t > t + 1 && f.t < t + 1.5).every((f) => !f.hz))
    assert.ok(
      g.frames
        .filter((f) => f.t > t && f.t < t + 1 && f.hz)
        .every((f) => Math.abs(f.hz - 330 * 2 ** (1 / 12)) < 0.001),
    )
  }
  assert.equal(g.frames[49].hz, 0)
})

test('level marks grow monotonically and never connect dropped, unvoiced or uncertain frames', () => {
  assert.equal(spread(-80, 300), 0)
  assert.ok(spread(-6, 300) > spread(-20, 300))
  const columns: number[] = []
  const c = {
    save() {},
    restore() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect(x: number) {
      columns.push(x)
    },
  } as unknown as Pen
  const frames = voice().frames.slice(0, 20)
  frames[3].hz = 0
  frames[13].harmonic = true
  frames.splice(16, 1)
  drawInk(
    c,
    frames,
    (t) => Math.round((t - 2) * 1000),
    () => 30,
    440,
    0,
    320,
    300,
    'ribbon',
    false,
  )
  assert.ok(columns.includes(12))
  for (const i of [3, 9, 13, 16]) assert.ok(!columns.includes(i * 16))
})

test('the shareable lesson contains two local WAVs and no remote content', async () => {
  const html = await earExercise(shapePair(voice().samples, -6, 0.5), -6, false, false).text()
  assert.equal(html.match(/data:audio\/wav;base64,/g)?.length, 2)
  assert.doesNotMatch(html, /https?:|fetch\(|localStorage/)
  assert.ok(html.includes("default-src 'none'"))
})
