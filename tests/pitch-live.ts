// Local MIR-1K Wavfile and PitchLabel regression. No audio or derived
// waveform leaves this machine. The calibrated neural path is separate.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { frame, PitchState } from '../src/audio/dsp.ts'
import { step, midi } from '../src/audio/core.ts'
import { voiced } from '../src/coach/analysis.ts'

const root = process.argv[2]
if (!root) throw Error('Please specify the local MIR-1K directory.')
const names = readdirSync(root)
  .filter((n) => n.endsWith('.pv'))
  .sort()
assert.ok(names.length)
for (const mode of ['solo', 'mix']) {
  let sung = 0,
    silent = 0,
    hits = 0,
    wrong = 0,
    fake = 0,
    octave = 0
  for (const file of names) {
    const labels = readFileSync(join(root, file), 'utf8').trim().split(/\s+/).map(Number)
    const wave = readFileSync(join(root, file.slice(0, -3) + '.wav'))
    const offset = wave.indexOf('data', 36)
    assert.ok(
      offset > 0 &&
        wave.readUInt32LE(24) === 16000 &&
        wave.readUInt16LE(22) === 2 &&
        wave.readUInt16LE(34) === 16,
    )
    const samples = Float32Array.from({ length: wave.readUInt32LE(offset + 4) / 4 }, (_, i) => {
      const left = wave.readInt16LE(offset + 8 + 4 * i),
        right = wave.readInt16LE(offset + 10 + 4 * i)
      return mode === 'solo' ? right / 32768 : (left + right) / 65536
    })
    const state = new PitchState()
    const frames = Array.from({ length: Math.floor(samples.length / (16000 * step)) }, (_, k) =>
      frame(samples, 16000, k * 256, k * step, -55, state),
    )
    labels.forEach((pitch, i) => {
      const value = frames[Math.round(((i + 1) * 0.02) / step)]
      if (pitch < 1) {
        silent++
        if (voiced(value)) fake++
        return
      }
      sung++
      if (!voiced(value)) return
      const error = Math.abs(midi(value.hz) - pitch)
      if (error <= 0.5) hits++
      else wrong++
      if (error >= 11 && error <= 13) octave++
    })
  }
  console.log(
    mode,
    names.length,
    JSON.stringify({ sung, silent, hits, wrong, octave, falseVoiced: fake, missed: sung - hits - wrong }),
  )
}
