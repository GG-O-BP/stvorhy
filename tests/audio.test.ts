import test from 'node:test'
import assert from 'node:assert/strict'
import { at, SR, vibrato, youtubeId, rms, freq } from '../src/audio/core.ts'
import { frame, refine, PitchState, sample16 } from '../src/audio/dsp.ts'
import { captureBuffer, finishCapture, growCapture, takePitchBatch } from '../src/audio/live.ts'
import { spectrum, transform } from '../src/audio/fft.ts'
import { acoustic, copyAnalysisWindow } from '../src/audio/acoustics.ts'
import { wave, stretch, mix, takeMix, copyStem } from '../src/audio/mix.ts'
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
test('16 kHz area resampling preserves fractional phase and both padded edges', () => {
  const pcm = tone(321, 0.73, 0.21)
  for (const rate of [8000, 16000, 22050, 32000, 44100, 48000, 96000]) {
    const step = rate / 16000
    for (const center of [0, 135.15, 4096, 4250.47, pcm.length - 10.2, pcm.length + 200]) {
      const actual = sample16(pcm, rate, center, new Float32Array(1024))
      let left = center - step * 512
      const expected = Float32Array.from(actual, () => {
        const right = left + step
        let sum = 0
        for (let i = Math.floor(left); i < right; i++)
          sum += (pcm[i] ?? 0) * (Math.min(i + 1, right) - Math.max(i, left))
        left = right
        return sum / step
      })
      assert.deepEqual(actual, expected)
    }
  }
})
test('real-time RT-SWIPE and RMS at different rates, unvoiced silence', () => {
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
test('recording growth preserves packet boundaries and saves only fixed-length captured PCM', () => {
  const short = captureBuffer(4.5)
  assert.equal(short.length, 4.5 * SR)
  assert.equal(finishCapture(short, short.length), short)
  const stop = 21 * SR + 23
  for (const first of [captureBuffer(32), captureBuffer(Infinity), new Float32Array(SR * 10)]) {
    let pcm = first
    const expected = new Float32Array(stop)
    for (let i = 0; i < stop; i += 1024) {
      const end = Math.min(i + 1024, stop)
      if (pcm.length < end) pcm = growCapture(pcm, end, 32 * SR)
      expected[i] = pcm[i] = i + 1
      expected[end - 1] = pcm[end - 1] = -i
    }
    if (first.buffer instanceof ArrayBuffer && first.buffer.resizable) assert.equal(pcm.buffer, first.buffer)
    const saved = finishCapture(pcm, stop)
    assert.deepEqual(saved, expected)
    assert.equal(saved.buffer.byteLength, saved.byteLength)
    assert.ok(saved.buffer instanceof ArrayBuffer && !saved.buffer.resizable)
  }
})
test('recording continues beyond an initial reservation or an unexpectedly short predicted duration', () => {
  const pcm = captureBuffer(11)
  pcm[pcm.length - 1] = 0.75
  const grown = growCapture(pcm, 12 * SR, Infinity)
  assert.ok(grown.length >= 12 * SR)
  assert.equal(grown[pcm.length - 1], 0.75)
  assert.equal(grown[12 * SR - 1], 0)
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
test('transferable analysis windows preserve the FFT, voice samples and original track', () => {
  const pcm = tone(271, 0.27, 0.6)
  const original = pcm.slice()
  for (const n of [512, 4096, 8192, 16384]) {
    for (const mid of [0, 1523.4, 12567.8, pcm.length - 1]) {
      const part = copyAnalysisWindow(pcm, mid, n)
      assert.equal(part.length, Math.max(n, 8820))
      const sent = structuredClone(part, { transfer: [part.buffer] })
      assert.equal(part.byteLength, 0)
      const center = sent.length / 2
      assert.deepEqual(spectrum(sent, center, n), spectrum(pcm, mid, n))
      assert.deepEqual(
        sent.subarray(center - 4410, center + 4410),
        Float32Array.from({ length: 8820 }, (_, i) => pcm[Math.round(mid) - 4410 + i] ?? 0),
      )
    }
  }
  assert.deepEqual(pcm, original)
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

test('reverb is independently audible, shares the guide offset and sums back to the wet guide', () => {
  const guide = { start: 2 / SR, samples: Float32Array.of(0.125, 0.25, 0.5), frames: [] }
  const wetGuide = Float32Array.of(0.25, 0.1875, 0.75)
  const student = { start: 1 / SR, samples: new Float32Array(5), frames: [] }
  const song = { guide, wetGuide, student }
  const levels = { student: 0, backing: 0, guide: 0, reverb: 1 }
  const tail = new Float32Array(2)
  copyStem(tail, wetGuide, 1, guide.samples)
  assert.deepEqual([...tail], [-0.0625, 0.25])
  assert.deepEqual([...takeMix(song, levels, -1)], [0, 0.125, ...tail, 0])
  assert.deepEqual([...takeMix(song, { ...levels, guide: 1 }, 1)], [0, ...wetGuide, 0])
  assert.deepEqual([...takeMix(song, { ...levels, guide: 1, reverb: 0 }, 0)], [0, ...guide.samples, 0])
})

test('duet gains stay independent of each other, the reverb return and bed offset', () => {
  const guide = { start: 1 / SR, samples: Float32Array.of(0.25, -0.25), frames: [] }
  const duet = { ...guide, samples: Float32Array.of(0.5, 0.25) }
  const song = {
    guide,
    duet,
    wetGuide: Float32Array.of(0.375, 0),
    student: { start: 0, samples: new Float32Array(4), frames: [] },
  }
  const off = { student: 0, backing: 0, guide: 0, duet: 0 }
  assert.deepEqual([...takeMix(song, { ...off, duet: 0.5 }, -2)], [0, 0.25, 0.125, 0])
  assert.deepEqual([...takeMix(song, { ...off, guide: 1 }, 1)], [0, 0.25, -0.25, 0])
  assert.deepEqual([...takeMix(song, { ...off, reverb: 1 }, 0)], [0, 0.125, 0.25, 0])
  assert.deepEqual([...takeMix(song, { ...off, guide: 1, duet: 1, reverb: 1 }, 0)], [0, 0.875, 0.25, 0])
})

test('independent backing vocals stay on the lead clock when the bed is moved or muted', () => {
  const guide = { samples: Float32Array.of(0.125, 0.25), frames: [], start: 1 / SR }
  const song = {
    guide,
    student: { samples: new Float32Array(4), frames: [], start: 0 },
    wetGuide: Float32Array.of(0.25, 0.5),
    bgv: Float32Array.of(-0.5, 0.25),
    backing: Float32Array.of(0.75, 0.5),
  }
  const levels = { guide: 0, student: 0, backing: 0, bgv: 0.5 }
  assert.deepEqual([...takeMix(song, levels, 3 / SR)], [0, -0.25, 0.125, 0])
  assert.deepEqual([...takeMix(song, { ...levels, bgv: 0 }, 0)], [0, 0, 0, 0])
  assert.deepEqual(
    [...takeMix(song, { ...levels, guide: 1, reverb: 1, backing: 1 }, 0)],
    [0.75, 0.5, 0.625, 0],
  )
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
test('mix preserves both Float32 additions before peak normalization', () => {
  const voice = tone(440, 0.77, 0.08)
  const bed = tone(107, 0.61, 0.06)
  const guide = tone(335, 0.93, 0.07)
  for (const [offset, lead] of [
    [0, 0],
    [-401, 51],
    [221, -167],
    [5000, -5000],
  ]) {
    const actual = mix(voice, bed, offset / SR, 0.79, 0.71, { samples: guide, start: lead / SR, gain: 0.89 })
    const expected = Float32Array.from(voice, (v, i) => v * 0.79 + (bed[i + offset] ?? 0) * 0.71)
    for (let i = 0; i < expected.length; i++) expected[i] += (guide[i + lead] ?? 0) * 0.89
    const peak = Math.max(1, ...expected.map(Math.abs))
    assert.deepEqual(
      actual,
      expected.map((v) => v / peak),
    )
  }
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
