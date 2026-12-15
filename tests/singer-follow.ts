// A diagnostic, not an independent singer evaluation. The input follows the
// same recording at a known variable tempo. No student recording is opened.
import { readFileSync, readdirSync } from 'node:fs'
import { frame, PitchState } from '../src/audio/dsp.ts'
import { at, step, SR } from '../src/audio/core.ts'
import { Follower } from '../src/coach/follow.ts'
import assert from 'node:assert/strict'

const path = 'public/vocalset'
const files = readdirSync(path)
  .filter((f) => f.includes('scales_') || f.includes('arpeggios_'))
  .sort()
assert.equal(files.length, 16)
const all: number[] = [],
  baseline: number[] = []
for (const file of files) {
  const wav = readFileSync(path + '/' + file)
  assert.equal(wav.readUInt32LE(24), SR)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt16LE(34), 16)
  const fmt = wav.indexOf('data', 36)
  assert.ok(fmt > 0)
  const samples = Float32Array.from(
    { length: wav.readUInt32LE(fmt + 4) / 2 },
    (_, i) => wav.readInt16LE(fmt + 8 + i * 2) / 32768,
  )
  const duration = samples.length / SR
  const state = new PitchState()
  const frames = Array.from({ length: Math.floor(duration / step) }, (_, i) =>
    frame(samples, SR, Math.round(i * step * SR), i * step, -60, state),
  )
  const results = []
  for (const direction of [-1, 1]) {
    const f = new Follower(frames, [0, duration])
    const aligned: number[] = [],
      fixed: number[] = []
    let score = 0,
      heard = 0
    for (let i = 0; score < duration - 0.1 && i < 2000; i++) {
      const t = i * step
      const input = at(frames, score)
      if (!input) break
      f.listen({ ...input, t }, heard)
      if (t > 0.5 && input.hz && input.clarity > 0.42) {
        aligned.push(Math.abs(score - heard) * 1000)
        fixed.push(Math.abs(score - t) * 1000)
      }
      const rate = 1 + direction * (score < duration * 0.56 ? 0.13 : -0.09)
      score += step * rate
      heard += step * f.rate
    }
    assert.ok(aligned.length > 5)
    const avg = (x: number[]) => x.reduce((s, n) => s + n, 0) / x.length
    all.push(avg(aligned))
    baseline.push(avg(fixed))
    results.push([Math.round(avg(aligned)), Math.round(avg(fixed))])
  }
  console.log(file, JSON.stringify(results))
}
const summarize = (x: number[]) => {
  const a = x.slice().sort((a, b) => a - b)
  return { mean: x.reduce((s, n) => s + n, 0) / x.length, median: (a[15] + a[16]) / 2, worst: a.at(-1) }
}
console.log(
  JSON.stringify({
    N: all.length,
    follow: summarize(all),
    fixed: summarize(baseline),
    improved: all.filter((x, i) => x < baseline[i]).length,
  }),
)
