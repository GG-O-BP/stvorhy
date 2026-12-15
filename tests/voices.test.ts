import test from 'node:test'
import assert from 'node:assert/strict'
import { SR, type Frame } from '../src/audio/core.ts'
import { bus, interval, renderPassage, type Stem } from '../src/coach/ensemble.ts'
import { speechStats, startingSpeech } from '../src/coach/acoustics.ts'

const song = { kind: '합창', name: '테스트', duration: 4, backing: new Float32Array(4 * SR).fill(0.25) }
function voice(id: string, shift = 0): Stem {
  return {
    part: { id, take: id, name: id, gain: 0.5, shift, solo: false, mute: false },
    track: { frames: [], start: 0, samples: new Float32Array(2 * SR).fill(0.25) },
  }
}
test('a selection renders the correct source samples, not an entire song, honoring offsets, mute and solo', () => {
  const bass = voice('bass', 250),
    alto = voice('alto')
  const stems = [bass, alto]
  const mix = (mode: '내 성부만' | '내 성부 없이' | '저장할 믹스', bed = 0) =>
    renderPassage(bus(song, stems, bass, mode, 0, bed), [0.125, 0.625]).samples
  assert.equal(mix('저장할 믹스').length, SR / 2)
  assert.equal(mix('내 성부만')[0], 0)
  assert.equal(mix('내 성부만')[SR / 4], 0.25)
  assert.equal(mix('내 성부 없이')[SR / 4], 0.125)
  assert.equal(mix('저장할 믹스', 1)[SR / 4], 0.5)
  alto.part.solo = true
  assert.equal(mix('저장할 믹스')[SR / 4], 0.125)
  alto.part.mute = true
  assert.throws(() => mix('내 성부 없이'))
  assert.equal(mix('저장할 믹스')[SR / 4], 0.125)
  assert.equal(bass.track.start, 0)
})
test('a peak outside the selection does not reduce a short cut, in-cut overload is bounded after summing', () => {
  const samples = new Float32Array(SR * 2).fill(0.25)
  samples[0] = 2
  const tr = { samples, gain: 1, start: 0 }
  assert.equal(renderPassage([tr], [1, 2]).samples[0], 0.25)
  const clip = renderPassage([tr, tr], [0, 1])
  assert.equal(clip.peak, 4)
  assert.equal(clip.samples[0], 1)
  assert.equal(samples[0], 2)
  assert.throws(() => renderPassage([tr], [3, 4]))
})
test('speech range and part distance reject sustained clipping and show a resistant center', () => {
  const a = voice('a'),
    b = voice('b')
  const frames = Array.from(
    { length: 100 },
    (_, i) => ({ t: i * 0.016, hz: i === 6 ? 880 : 220, peak: -15, level: -22 }) as Frame,
  )
  a.track.frames = frames
  b.track.frames = frames.map((x) => ({ ...x, hz: 330 }))
  assert.equal(interval(a, b, [0, 2])?.center, 702)
  const pitch = speechStats(frames, [0, 2], startingSpeech)[0]
  assert.equal(pitch.median, 220)
  assert.equal(pitch.upper, 220)
  assert.ok(pitch.mean > pitch.median)
  assert.equal(speechStats(frames, [0, 0.04], startingSpeech)[0].reason, '유성음 부족')
  frames[0].peak = frames[1].peak = 0
  assert.equal(speechStats(frames, [0, 2], startingSpeech)[0].reason, '입력 과다')
  assert.equal(interval(a, b, [0, 2]), undefined)
})
