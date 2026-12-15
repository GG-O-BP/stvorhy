import test from 'node:test'
import assert from 'node:assert/strict'
import { at, SR, vibrato, youtubeId, rms, freq } from '../src/audio/core.ts'
import { frame, refine, PitchState } from '../src/audio/dsp.ts'
import { takePitchBatch } from '../src/audio/live.ts'
import { spectrum, transform } from '../src/audio/fft.ts'
import { acoustic } from '../src/audio/acoustics.ts'
import { wave, stretch, mix, takeMix } from '../src/audio/mix.ts'
import { createNgan } from '@wrinh/ngan'
import { createPraatWasm } from 'praat-wasm'
import { score } from '../src/history.ts'
import { exercise } from '../src/audio/exercises.ts'

const tone = (hz: number, amp = 0.25, seconds = 1, sr = SR) =>
  Float32Array.from(
    { length: Math.round(seconds * sr) },
    (_, i) => amp * Math.sin((2 * Math.PI * i * hz) / sr),
  )
function near(actual: number, expected: number, tolerance: number) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' vs ' + expected + ' ±' + tolerance)
}
test('real-time Pitchy and RMS at different rates, unvoiced silence', () => {
  for (const sr of [44100, 48000]) {
    for (const hz of [55, 73.42, 110, 146.83, 220, 329.63, 440, 523.25, 880, 1046.5, 1318.5]) {
      const x = tone(hz, 0.25, 0.3, sr)
      const f = frame(x, sr, 0.15 * sr, 0.15, -55)
      near(1200 * Math.log2(f.hz / hz), 0, 5)
      near(f.level, -15.05, 0.4)
      near(f.peak, -12.041, 0.04)
    }
    assert.equal(frame(new Float32Array(sr), sr, sr / 2, 0.5, -55).hz, 0)
  }
})
test('live correction prioritizes new input and drains older windows without crossing lookahead', () => {
  const base = frame(tone(220), SR, SR / 2, 0, -55)
  const pending = Array.from({ length: 51 }, (_, i) => ({ ...base, t: i / 50 }))
  const latest = takePitchBatch(pending, 1, -Infinity)!
  assert.equal(latest.at(-1)!.t, 0.82)
  assert.ok(latest[0].t >= 0.5)
  // A new frame is eligible by the time inference returns. Earlier input
  // still gets a turn while the live trace is up to date.
  const earlier = takePitchBatch(pending, 1.02, 1)!
  assert.equal(earlier[0].t, 0)
  const resumed = takePitchBatch(pending, 1.2, 1)!
  assert.equal(resumed.at(-1)!.t, 1)
  const rest = takePitchBatch(pending, 1.21, 1.2)!
  const all = [...earlier, ...latest, ...resumed, ...rest].map((f) => f.t).sort((a, b) => a - b)
  assert.deepEqual(
    all,
    Array.from({ length: 51 }, (_, i) => i / 50),
  )
  assert.equal(takePitchBatch([base], 0.175, -Infinity), undefined)
})

test('SwiftF0 confidence and octave correction preserve high precision previews', () => {
  const f = frame(tone(440), SR, 22050, 0.5, -60)
  const initial = f.hz
  refine(f, 441, 0.95)
  assert.equal(f.hz, initial)
  refine(f, 220, 0.98)
  assert.equal(f.hz, 220)
  refine(f, 440, 0.36)
  assert.equal(f.hz, 0)
})
function roughVoice(hz: number, sr: number, missing = false) {
  let seed = 1234
  return Float32Array.from({ length: sr }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = seed / 2 ** 31 - 1
    const p = (2 * Math.PI * hz * i) / sr
    const partials = 0.17 * Math.sin(2 * p) + 0.15 * Math.sin(3 * p) + 0.07 * Math.sin(4 * p)
    if (missing) return partials + 0.5 * noise
    const voice = Math.tanh(7 * (0.24 * Math.sin(p) + partials))
    return 0.22 * voice * (0.7 + 0.3 * Math.sin(0.47 * p)) + 0.4 * noise
  })
}
test('noisy distorted voice and missing fundamental retain the harmonic pitch across mic rates', () => {
  for (const sr of [44100, 48000]) {
    for (const hz of [82.41, 146.83, 220, 440]) {
      for (const missing of [true, false]) {
        const wave = roughVoice(hz, sr, missing)
        const state = new PitchState()
        let hits = 0
        for (let i = 2048; i < sr - 2048; i += 1024) {
          const f = frame(wave, sr, i, i / sr, -55, state)
          if (f.harmonic && Math.abs(1200 * Math.log2(f.hz / hz)) <= 50) hits++
        }
        assert.ok(hits >= 0.9 * Math.ceil((sr - 4096) / 1024), [sr, hz, missing, hits].join(' '))
      }
    }
  }
})
test('harmonic evidence, neural correction and the gate stay separate', () => {
  const state = new PitchState()
  const x = roughVoice(220, SR, true)
  const read = (samples: Float32Array, t: number, gate = -55) => frame(samples, SR, t * SR, t, gate, state)
  read(x, 0.1)
  const f = read(x, 0.12)
  assert.ok(f.harmonic)
  const initial = f.hz
  const unsupported = { ...f }
  refine(unsupported, 660, 0.12)
  assert.equal(unsupported.hz, 0)
  refine(f, 221, 0.36)
  assert.equal(f.hz, initial)
  assert.equal(f.confidence, 0.36)
  f.ai = { rough: 0.95, belt: 0, breathy: 0, straight: 0, bright: 0, breath: 0, vowel: '아' }
  const clean = { ...f, ai: { ...f.ai, rough: 0.01 } }
  refine(clean, 221, 0.36)
  assert.equal(clean.hz, 0)
  refine(f, 550, 0.13)
  assert.equal(f.hz, initial)
  refine(f, 110, 0.95)
  assert.equal(f.hz, 110)
  assert.equal(f.harmonic, false)
  assert.equal(read(x, 0.14, -2).hz, 0)
  assert.equal(state.candidate, 0)
  const noise = roughVoice(0, SR)
  for (let i = 0; i < 40; i++) assert.equal(read(noise, 0.16 + i * 0.02).hz, 0)
})
test('FFT size and Hann normalization, harmonic and subharmonic energy', async () => {
  const partials = [tone(400), tone(200, 0.125), tone(800, 0.0625)]
  const x = partials[0].map((n, i) => n + partials[1][i] + partials[2][i])
  const a = acoustic(x, 22050, 400, 8192, await createNgan())
  near(a.harmonics[0], -12, 1.6)
  near(a.harmonics[1], -24, 1.6)
  near(a.subs[0], -18, 1.6)
  assert.ok(a.cpp! > 0 && a.hnr! > 10 && a.formants.length > 0 && Number.isFinite(a.tilt))
  for (const n of [512, 1024, 2048, 4096, 8192, 16384]) {
    const z = spectrum(x, 22050, n)
    near((z.indexOf(Math.max(...z)) * SR) / n, 400, SR / n)
  }
})
test('Praat fallback in non-WasmGC WebViews', async () => {
  const praat = await createPraatWasm()
  try {
    const a = acoustic(tone(440), 22050, 440, 4096, praat)
    assert.equal(a.engine, 'Praat')
    assert.ok(a.hnr! > 20 && a.cpp! > 0 && a.formants.length)
    assert.equal(praat.list().length, 0)
  } finally {
    praat.destroy()
  }
})
test('unity mask preserves time and amplitude under overlap-add', () => {
  const fft = transform(4096),
    x = tone(329.63)
  const out = new Float32Array(x.length)
  for (let i = -3072; i < x.length; i += 1024) {
    fft.forward(x, i)
    const y = fft.synthesize()
    for (let j = 0; j < 4096; j++) if (i + j >= 0 && i + j < x.length) out[i + j] += y[j]
  }
  assert.ok(rms(out.map((v, i) => v - x[i])).peak < -115)
})
test('independent tempo and key, guide pitch, vibrato and score', async () => {
  const faster = await stretch(tone(440), 1.2, -3, 'guide')
  near(faster.length, SR / 1.2, 1)
  near(frame(faster, SR, 12000, 0.3, -60).hz, freq(66), 1)
  const song = exercise(5)
  const g = song.guide!.frames
  near(vibrato(g.slice(80, 144))!, 5.4, 0.25)
  assert.equal(score(g, g).match, 100)
  assert.equal(score([], g).match, null)
  assert.equal(at(g, 1)!.hz > 0, true)
})
test('take export uses the current mixer and trims guide and backing to the exact take', () => {
  const student = { start: 2 / SR, samples: Float32Array.of(0.5, 0.25, 0, 0), frames: [] }
  const guide = { start: 0, samples: Float32Array.of(1, 1, 0.25, 0.5), frames: [] }
  const backing = Float32Array.of(0.125, 0.25, 0.5, 0.75)
  const song = { student, guide, backing }
  const gains = { student: 0.5, guide: 1, backing: 0.5 }
  assert.deepEqual([...takeMix(song, gains, 3 / SR)], [0.5, 0.6875, 0.125, 0.25])
  assert.deepEqual([...takeMix(song, gains, -1 / SR)], [0.875, 0.625, 0, 0])
  assert.deepEqual([...takeMix(song, { ...gains, guide: 0, backing: 0 }, 0)], [0.25, 0.125, 0, 0])
  assert.deepEqual([...takeMix(song, { ...gains, student: 0, backing: 0 }, 0)], [0.25, 0.5, 0, 0])
  assert.deepEqual([...takeMix(song, { guide: 0, student: 0, backing: 0 }, 0)], [0, 0, 0, 0])
  assert.deepEqual([...takeMix({ student }, gains, 2)], [0.25, 0.125, 0, 0])
  const loud = takeMix(song, { guide: 1.5, student: 1.5, backing: 1.5 }, 3 / SR)
  assert.equal(Math.max(...loud), 1)
  near(loud[0] / loud[1], 0.75 / 0.875, 1e-6)
  assert.equal(student.samples[0], 0.5)
  assert.throws(() => takeMix({ guide }, gains, 0))
})

test('mix respects backing offset, avoids clipping, exports PCM', () => {
  const voice = tone(440),
    bed = tone(100, 0.4)
  const output = mix(voice, bed, -0.25, 1, 1)
  near(output[120], voice[120], 1e-5)
  near(output[11040], voice[11040] + bed[15], 1e-5)
  const loud = mix(voice, voice, 0, 4, 4)
  assert.ok(rms(loud).peak <= 0)
  const bytes = wave(output),
    v = new DataView(bytes.buffer)
  assert.equal(v.getUint32(24, true), SR)
  assert.equal(v.getUint32(40, true), voice.length * 2)
  assert.equal(v.getUint16(34, true), 16)
})
test('YouTube video ID parser accepts common formats and rejects other hosts', () => {
  for (const link of [
    'youtu.be/aqz-KE-bpKQ?t=123',
    'https://music.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://m.youtube.com/shorts/aqz-KE-bpKQ',
  ])
    assert.equal(youtubeId(link), 'aqz-KE-bpKQ')
  for (const link of [
    'https://youtube.com.evil.test/watch?v=aqz-KE-bpKQ',
    'data:text/plain,test',
    'http://localhost',
    'youtu.be/abc',
  ])
    assert.equal(youtubeId(link), undefined)
})
