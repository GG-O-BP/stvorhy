import test from 'node:test'
import assert from 'node:assert/strict'
import { frame, PitchState } from '../src/audio/dsp.ts'
import { step, freq } from '../src/audio/core.ts'
import { voiced } from '../src/coach/analysis.ts'
test('harmonic sweeps and vibrato improve coverage without turning background noise into notes', () => {
  let seed = 515
  function noise() {
    return (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2147483648 - 1
  }
  for (const mode of ['steady', 'vibrato', 'noise', 'rumble', 'slide']) {
    let hits = 0,
      counts = 0,
      wrong = 0
    for (const sr of [44100, 48000])
      for (const note of [48, 52, 58, 64, 69, 76]) {
        let phase = 0
        const f0 = (t: number) =>
          freq(
            note +
              (mode === 'vibrato' ? 1.0 * Math.sin(2 * Math.PI * 6.1 * t) : mode === 'slide' ? 14 * t : 0),
          )
        const data = Float32Array.from({ length: sr * 2 }, (_, i) => {
          const t = i / sr
          phase += (f0(t) * 2 * Math.PI) / sr
          if (mode === 'noise') return noise() * 0.18
          if (mode === 'rumble') return Math.sin(t * 2 * Math.PI * 35) * 0.2 + noise() * 0.06
          return (
            0.05 * Math.sin(phase) +
            0.07 * Math.sin(2 * phase) +
            0.14 * Math.sin(3 * phase) +
            0.16 * Math.sin(5 * phase) +
            0.11 * Math.sin(7 * phase) +
            0.12 * Math.sin(8 * phase) +
            0.015 * noise()
          )
        })
        const state = new PitchState()
        for (let k = 4; k * step < 1.94; k++) {
          const t = k * step

          const v = frame(data, sr, Math.round(t * sr), t, -60, state)
          counts++
          if (!voiced(v)) continue
          if (Math.abs(1200 * Math.log2(v.hz / f0(t))) <= 50) hits++
          else wrong++
        }
      }
    console.log(mode, { hits, wrong, counts })
    if (mode === 'noise' || mode === 'rumble') assert.equal(hits + wrong, 0)
    else {
      assert.ok(hits / counts >= (mode === 'vibrato' ? 0.88 : mode === 'slide' ? 0.83 : 1))
      assert.ok(wrong <= (mode === 'slide' ? 3 : 0))
    }
  }
})
