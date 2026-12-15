// A score reference independent of the microphone contour. No recording supplies
// the reference notes. These approximate landmarks are for a regression check,
// not expert timestamps. Each number is a 144 ms window in the shipped waveform.
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { frame, PitchState } from '../src/audio/dsp.ts'
import { SR, step } from '../src/audio/core.ts'
import { Follower } from '../src/coach/follow.ts'
import { piano } from '../src/coach/piano.ts'
import { scaleMarkers, landmarks } from './vocal-landmarks.ts'

const scales = process.argv.includes('--scales')
const avg = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
const rows: { name: string; factor: number; follow: number; fixed: number }[] = []
for (const file of readdirSync('public/vocalset')
  .filter((f) => f.includes(scales ? '_scales_' : '_arpeggios_'))
  .sort()) {
  const [who, , kind] = file.split('_')
  const name = who + '_' + kind
  const wave = readFileSync('public/vocalset/' + file),
    index = wave.indexOf('data', 36)
  assert.ok(index > 0 && wave.readUInt32LE(24) === SR)
  const x = Float32Array.from(
    { length: wave.readUInt32LE(index + 4) / 2 },
    (_, k) => wave.readInt16LE(index + 8 + 2 * k) / 32768,
  )
  const state = new PitchState()
  const frames = Array.from({ length: Math.floor(x.length / SR / step) }, (_, i) =>
    frame(x, SR, Math.round(i * step * SR), i * step, -60, state),
  )
  const ts = (scales ? scaleMarkers : landmarks)[name].map((k) => k * step * 9)
  const count = ts.length - 1
  const pulse = (ts[count] - ts[0]) / count
  for (const factor of [0.88, 1, 1.12]) {
    const period = pulse * factor
    const tones = (
      scales ? [0, 2, 4, 5, 7, 9, 11, 12, 14, 12, 11, 9, 7, 5, 4, 2, 0] : [0, 4, 7, 12, 7, 4, 0]
    ).map((n, i) => ({
      note: n + (scales && who === 'f2' ? 61 : 60),
      start: ts[0] + i * period,
      end: ts[0] + (i + 1) * period,
    }))
    const ref = piano(tones, name, 440)
    const f = new Follower(ref.guide!.frames, [0, ref.duration], 'score')
    let heard = 0
    const tracked: number[] = [],
      fixed: number[] = []
    for (const input of frames) {
      const t = input.t
      if (t > ts.at(-1)! + 0.5 * pulse) break
      f.listen(input, heard)
      // Compare score time at note entries, before using the new rate.
      const k = ts.findIndex((v) => Math.abs(v - t) < step / 2)
      if (k > 0) {
        const goal = ts[0] + k * period
        tracked.push(Math.abs(goal - heard) * 1000)
        fixed.push(Math.abs(goal - t) * 1000)
      }
      heard += step * f.rate
    }
    assert.equal(tracked.length, count)
    rows.push({ name, factor, follow: Math.round(avg(tracked)), fixed: Math.round(avg(fixed)) })
  }
}
assert.equal(rows.length, 24)
console.table(rows)
for (const factor of [0.88, 1, 1.12, 0]) {
  const group = rows.filter((x) => !factor || x.factor === factor)
  console.log(
    factor || 'all',
    group.length,
    'follow/fixed (ms)',
    avg(group.map((x) => x.follow)),
    avg(group.map((x) => x.fixed)),
    'improved',
    group.filter((x) => x.follow < x.fixed).length,
  )
}
