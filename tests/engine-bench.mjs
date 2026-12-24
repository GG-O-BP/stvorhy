import { createNgan } from '@wrinh/ngan'
import { acoustic } from '../src/audio/acoustics.ts'
import { vowelPath } from '../src/audio/vowels.ts'
import { frame, PitchState } from '../src/audio/dsp.ts'
import { wave } from '../src/audio/mix.ts'
import { SR } from '../src/audio/core.ts'
import { createHash } from 'node:crypto'
const pcm = Float32Array.from({ length: 3 * SR }, (_, i) => {
  const p = (2 * Math.PI * 220 * i) / SR + 0.32 * Math.sin((2 * Math.PI * 5 * i) / SR)
  return 0.2 * Math.sin(p) + 0.09 * Math.sin(3 * p) + 0.07 * Math.sin(7 * p) + 0.03 * Math.sin(13 * p)
})
const frames = Array.from({ length: 188 }, (_, i) => ({ hz: 220, t: i * 0.016, level: -20 }))
const start = performance.now(),
  engine = await createNgan()
const init = performance.now() - start
const times = {},
  processor = {},
  rss = []
function bench(k, fn, n = 1) {
  const usage = process.cpuUsage()
  const t = performance.now()
  let result
  for (let i = 0; i < n; i++) result = fn(i)
  ;(times[k] ??= []).push((performance.now() - t) / n)
  const delta = process.cpuUsage(usage)
  ;(processor[k] ??= []).push((delta.user + delta.system) / (1000 * n))
  return result
}
let points, metrics, preview
for (let j = 0; j < Number(process.argv[2] || 9); j++) {
  const state = new PitchState()
  preview = bench('preview', (i) => frame(pcm, SR, 1800 + i * 125, (i * 125) / SR, -55, state), 900)
  metrics = bench('expert', (i) => acoustic(pcm, SR + i * 230, 220, 8192, engine), 12)
  points = bench('vowels', () => vowelPath(engine, { samples: pcm, frames, start: 0, gate: -55 }))
  bench('wav', () => wave(pcm), 20)
  rss.push(process.memoryUsage.rss())
}
const { bins, ...values } = metrics
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
console.log(
  JSON.stringify({
    node: process.version,
    init,
    times,
    processor,
    memory: rss,
    values,
    hz: preview.hz,
    count: points.length,
    points: hash(points),
    rss: process.resourceUsage().maxRSS,
    cpu: process.cpuUsage(),
  }),
)
