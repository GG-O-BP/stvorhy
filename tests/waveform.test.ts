import assert from 'node:assert/strict'
import test from 'node:test'
import { amplitude, waveReader } from '../src/charts/waveform.ts'
import { fps, windowSources, type Block } from '../src/charts/movie.ts'
import { initial, spectralWidth } from '../src/charts/spectral.ts'
import { SR } from '../src/audio/core.ts'

test('asymmetric peaks and energy are exact at fractional pixel boundaries', () => {
  const pcm = Float32Array.from({ length: 10007 }, (_, i) => 0.31 * Math.sin(0.133 * i) + 0.035)
  pcm[128] = -1
  pcm[833] = 1
  const read = waveReader(pcm)
  for (const width of [1.35, 21, 127, 128, 129, 398.122, 1056, 10000]) {
    for (let i = -1.01; i < pcm.length; i += width) {
      const m = read(i, i + width)
      const part = pcm.slice(Math.max(0, Math.ceil(i)), Math.max(0, Math.ceil(i + width)))
      if (!part.length) {
        assert.equal(m, undefined)
        continue
      }
      assert.equal(m!.low, Math.min(...part))
      assert.equal(m!.high, Math.max(...part))
      assert.ok(Math.abs(m!.power - part.reduce((p, n) => p + n * n, 0)) < 1e-9)
    }
  }
})
test('the capture head excludes future sound and does not cache an incomplete block', () => {
  const samples = new Float32Array(4096)
  samples[323] = 0.5
  const read = waveReader(samples)
  assert.deepEqual(read(0, 4096, 323), { low: 0, high: 0, power: 0 })
  assert.equal(read(323, 4096, 323), undefined)
  samples[324] = -1
  assert.deepEqual(read(0, 4096, 324), { low: 0, high: 0.5, power: 0.25 })
  assert.deepEqual(read(0, 4096, 550), { low: -1, high: 0.5, power: 1.25 })
})
test('both waveform scales preserve polarity, zero and full scale', () => {
  for (const decibels of [false, true]) {
    assert.equal(amplitude(0, decibels), 0)
    assert.equal(amplitude(1, decibels), 1)
    assert.equal(amplitude(-1.1, decibels), -1)
    assert.equal(amplitude(-0.25, decibels), -amplitude(0.25, decibels))
  }
  assert.equal(amplitude(0.25, false), 0.25)
  assert.equal(amplitude(10 ** (-24 / 20), true), 0.5)
})
test('the spectrogram keeps a fixed FFT grid through a 3:30 movie, including fractional take starts', () => {
  for (const start of [0, 17.32]) {
    for (const [span, width] of [
      [7, 672],
      [4, 384],
      [8, 736],
      [3.123, 300],
    ]) {
      for (let frame = 0; frame < 210 * fps; frame++) {
        const a = Math.max(start, start + frame / fps - span * 0.68)
        assert.equal(spectralWidth(736, a, a + span), width)
      }
    }
  }
  assert.equal(spectralWidth(736, 0, 7.0001), 673)
})
test('a moving movie window keeps PCM transients on the same clock and keeps cue-free rests', () => {
  const guide = { samples: new Float32Array(SR * 14), frames: [], start: 0 }
  const student = { samples: new Float32Array(SR * 10), frames: [], start: 1.25 }
  const lyrics = {
    language: 'ko' as const,
    cues: [
      { t: 1.4, text: '어' },
      { t: 13.4, text: '요' },
    ],
  }
  const settings: Block['settings'] = {
    start: student.start,
    span: 2,
    decibels: true,
    demo: false,
    guideLabel: 'Guide',
    voiceLabel: 'Vocals',
    spectrum: initial,
    a4: 440,
    naming: 0,
    pitchWindow: undefined,
  }
  guide.samples[SR * 7] = 1
  student.samples[(7 - student.start) * SR] = -1
  const sources = windowSources({ student, guide, lyrics }, settings, 144, 156, 6.5 * SR)
  assert.deepEqual(sources.lyrics?.cues, [])
  for (const track of [sources.student, sources.guide!]) {
    const peak = track.samples.findIndex((v) => Math.abs(v) === 1)
    assert.ok(peak >= 0)
    assert.equal(Math.round(track.start * SR) + peak, 7 * SR)
  }
})
