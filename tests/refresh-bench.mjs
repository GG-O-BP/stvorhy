// Exercise both revisions in one process. Time only CPU work, excluding the
// browser compositor. Reject any change to rendered pixels or numeric results.
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createNgan } from '@wrinh/ngan'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

globalThis.ImageData = class {
  constructor(width, height) {
    this.data = new Uint8ClampedArray(width * height * 4)
  }
}
const ctx = new Proxy({}, { get: () => () => ({ width: 50 }) })
const track = {
  start: 0,
  frames: [],
  samples: Float32Array.from(
    { length: 9 * 44100 },
    (_, i) => 0.1 * Math.sin(i * 0.04 + 0.12 * Math.sin(i * 0.0007)) + 0.05 * Math.sin(i * 0.31),
  ),
}
const sourceKind = process.argv.includes('--voice')
  ? 'voice'
  : process.argv.includes('--noise')
    ? 'noise'
    : 'tone'
if (sourceKind === 'voice') {
  const input = readFileSync('public/vocalset/m2_long_straight_i.wav')
  const offset = input.indexOf('data', 36)
  assert.equal(input.readUInt32LE(24), 44100)
  assert.equal(input.readUInt16LE(22), 1)
  assert.equal(input.readUInt16LE(34), 16)
  assert.ok(offset > 0 && input.readUInt32LE(offset + 4) >= track.samples.byteLength / 2)
  for (let i = 0; i < track.samples.length; i++)
    track.samples[i] = input.readInt16LE(offset + 8 + 2 * i) / 32768
} else if (sourceKind === 'noise') {
  let seed = 19
  for (let i = 0; i < track.samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    track.samples[i] = (0.25 * seed) / 2147483648
  }
}
const clock = process.argv.includes('--cpu') ? 'cpu' : 'wall'
function now() {
  if (clock === 'wall') return performance.now()
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}
const engine = await createNgan()
const digest = (data) => createHash('sha256').update(data).digest('hex')
const cases = []
for (const [side, path] of [
  ['before', process.argv[2]],
  ['after', '.'],
]) {
  const source = (file) => import(pathToFileURL(resolve(path, 'src', file)))
  const { drawSpectro, initial } = await source('charts/spectral.ts')
  const { acoustic, VoiceWindow } = await source('audio/acoustics.ts')
  cases.push({
    side,
    run() {
      const start = now()
      const cache = VoiceWindow && new VoiceWindow()
      const values = []
      for (let i = 0; i < 12; i++)
        values.push(acoustic(track.samples, 44100, 215 + i, i % 2 ? 4096 : 16384, engine, cache))
      const expert = (now() - start) / 12
      const hashes = [digest(JSON.stringify(values))]
      const raster = []
      for (const cfg of [
        initial,
        { ...initial, n: 1024, log: false },
        { ...initial, n: 8192, min: 50, max: 19000 },
      ]) {
        const layer = { cache: new Map(), buffer: { getContext: () => ctx } }
        const draw = (a) =>
          drawSpectro(
            ctx,
            { bounds: [a, a + 7], shown: [] },
            track,
            cfg,
            860,
            472,
            30,
            30,
            track.samples.length,
            layer,
            '#000',
          )
        const t = now()
        draw(0)
        const cold = now() - t
        hashes.push(digest(layer.raster.img.data))
        const tt = now()
        for (let i = 1; i <= 40; i++) draw(i / 32)
        raster.push(cold, (now() - tt) / 40)
        hashes.push(digest(layer.raster.img.data))
      }
      return { side, expert, raster, hashes }
    },
  })
}
for (let pair = 0; pair < Number(process.argv[3] || 12); pair++) {
  const results = cases.map((c) => c.run())
  assert.deepEqual(results[0].hashes, results[1].hashes)
  for (const result of results) console.log(JSON.stringify({ pair, clock, sourceKind, ...result }))
  cases.reverse()
}
