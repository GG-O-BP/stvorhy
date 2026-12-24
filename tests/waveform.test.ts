import assert from 'node:assert/strict'
import test from 'node:test'
import { amplitude, waveReader } from '../src/charts/waveform.ts'
import { dataIn } from '../src/charts/pitch.ts'
import { fps, movieCursor, restoreMovieTrack, windowSources, type Block } from '../src/charts/movie.ts'
import { initial, spectralWidth } from '../src/charts/spectral.ts'
import { SR, type Frame } from '../src/audio/core.ts'
import { transform } from '../src/audio/fft.ts'

test('the movie head retains edge points but never reads the next vocal frame', () => {
  const frames = [0, 1, 2, 3, 4, 5].map((t) => ({ t }) as Frame)
  const track = { frames, samples: new Float32Array(), start: 0 }
  assert.deepEqual(dataIn(track, 2, 4), frames.slice(1))
  assert.deepEqual(dataIn(track, 2, 4, false), frames.slice(1, 5))
  assert.deepEqual(dataIn(track, 2.1, 3.9, false), frames.slice(2, 4))
  assert.deepEqual(dataIn(track, -2, -1, false), [])
})

test('reused FFT windows zero-pad both edges even after a full window', () => {
  const samples = Float32Array.from({ length: 2048 }, (_, i) => Math.cos(0.3 * i))
  const fft = transform(512)
  for (const start of [0, -93, 1710, -513, 2750, 517]) {
    const padded = Float32Array.from({ length: 512 }, (_, i) => samples[start + i] ?? 0)
    const expected = fft.forward(padded, 0).slice()
    fft.forward(samples, 400)
    assert.deepEqual(fft.forward(samples, start), expected)
  }
})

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
    aspect: 'standard',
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

test('incremental movie blocks restore every sample and frame, including late corrections', () => {
  const track = (start: number, seconds: number) => ({
    start,
    samples: Float32Array.from({ length: SR * seconds }, (_, i) => (i % 65536) / 65536),
    frames: Array.from({ length: seconds / 0.016 }, (_, i) => ({ t: start + i * 0.016, hz: i }) as Frame),
  })
  const guide = track(0, 10)
  const student = track(1.23456, 12)
  const settings: Block['settings'] = {
    aspect: 'standard',
    start: student.start,
    span: 2.375,
    spectrum: initial,
    a4: 440,
    naming: 0,
    pitchWindow: undefined,
    guideLabel: 'Guide',
    voiceLabel: 'Vocals',
    demo: false,
    decibels: true,
  }
  for (const live of [false, true]) {
    const cursor = movieCursor(['combined'], live)
    const restore = { student: restoreMovieTrack(), guide: restoreMovieTrack() }
    let sent = 0
    for (let first = 0; first < 12 * fps; first += fps / 2) {
      const end = first + fps / 2
      const head = live ? Math.min(student.samples.length, SR * (end / fps + 0.5)) : student.samples.length
      if (live) student.frames[Math.floor(first / fps / 0.016)].confidence = 0.81
      const args = [{ student, guide }, settings, first, end, head] as const
      const full = windowSources(...args)
      const delta = windowSources(...args, cursor)
      const received = structuredClone(delta, {
        transfer: [delta.student.samples.buffer, delta.guide!.samples.buffer],
      })
      for (const key of ['student', 'guide'] as const) {
        const current = received[key]!
        sent += current.samples.length
        restore[key](current)
        assert.equal(current.start, full[key]!.start)
        assert.deepEqual(current.samples, full[key]!.samples)
        assert.deepEqual(current.frames, full[key]!.frames)
      }
    }
    assert.equal(sent, student.samples.length + guide.samples.length)
  }
  const pitch = windowSources(
    { guide, student },
    settings,
    0,
    12,
    student.samples.length,
    movieCursor(['pitch'], false),
  )
  assert.equal(pitch.student.samples.length + pitch.guide!.samples.length, 0)
  assert.ok(pitch.student.frames.length && pitch.guide!.frames.length)
})

test('sparse waveform reads across distant pages preserve edge impulses and the live head', () => {
  const stride = 512 * 128
  const samples = new Float32Array(29 * stride)
  const read = waveReader(samples)
  for (const pos of [28, 1, 12].map((i) => i * stride)) {
    samples[pos - 1] = -0.5
    samples[pos] = 0.25
    assert.deepEqual(read(pos - 400, pos + 400, pos), { low: -0.5, high: 0, power: 0.25 })
    assert.deepEqual(read(pos - 400, pos + 400), { low: -0.5, high: 0.25, power: 0.3125 })
  }
})
