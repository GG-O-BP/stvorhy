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
const alternatives = process.argv.includes('--compare')
const ngan = alternatives ? await (await import('@wrinh/ngan')).createNgan() : undefined
const detector = alternatives ? (await import('pitchy')).PitchDetector.forFloat32Array(1024) : undefined
for (const method of alternatives ? ['live', 'filtered_ac', 'pitchy'] : ['live']) {
  for (const mode of ['solo', 'mix']) {
    const times: number[] = []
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
      const before = performance.now()
      const state = new PitchState()
      const count = Math.floor(samples.length / (16000 * step))
      // Compare at the same label times and tolerance. Ngan is an offline
      // trajectory. Its elapsed time is not a causal microphone delay.
      const estimate = () => {
        if (method === 'filtered_ac') {
          const tier = ngan!.analyzePitch(samples, 16000, {
            pitchFloor: 55,
            pitchCeiling: 1100,
            timeStep: step,
            method: 'filtered_ac',
          })
          return (t: number) => tier.frames[Math.round((t - tier.t1) / tier.dt)]?.frequency ?? 0
        }
        if (method === 'pitchy') {
          const block = new Float32Array(1024)
          const contour = Array.from({ length: count }, (_, k) => {
            const start = k * 256 - 512
            block.fill(0)
            block.set(samples.subarray(Math.max(0, start), start + 1024), Math.max(0, -start))
            const [hz, clarity] = detector!.findPitch(block, 16000)
            return clarity >= 0.9 && hz >= 55 && hz <= 1100 ? hz : 0
          })
          return (t: number) => contour[Math.round(t / step)] ?? 0
        }
        const frames = Array.from({ length: count }, (_, k) =>
          frame(samples, 16000, k * 256, k * step, -55, state),
        )
        return (t: number) => {
          const f = frames[Math.round(t / step)]
          return voiced(f) ? f.hz : 0
        }
      }
      const pitchAt = estimate()
      times.push(performance.now() - before)
      labels.forEach((pitch, i) => {
        const value = pitchAt((i + 1) * 0.02)
        if (pitch < 1) {
          silent++
          if (value) fake++
          return
        }
        sung++
        if (!value) return
        const error = Math.abs(midi(value) - pitch)
        if (error <= 0.5) hits++
        else wrong++
        if (error >= 11 && error <= 13) octave++
      })
    }
    console.log(
      alternatives ? method + '-' + mode : mode,
      names.length,
      JSON.stringify({ sung, silent, hits, wrong, octave, falseVoiced: fake, missed: sung - hits - wrong }),
    )
    if (alternatives) console.log(JSON.stringify(times))
  }
}
