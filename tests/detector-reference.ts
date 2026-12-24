// Optional local evaluation. Reproduce with node --experimental-strip-types tests/detector-reference.ts FIXTURES
// Only the aggregate counts are distributed with the UI. Audio and per-frame reference labels stay local.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { freq } from '../src/audio/core.ts'
import { analyzePcm, benchmark, type Counts } from '../src/coach/next/detection.ts'
const root = process.argv[2]
if (!root) throw Error('Local MIR-1K fixture folder required')
const files = readdirSync(root)
  .filter((n) => n.endsWith('.pv'))
  .sort()
assert.ok(files.length > 0)
const output = ['solo', 'mix'].map((name) => {
  const counts = benchmark([], [])
  for (const f of files) {
    const wave = readFileSync(join(root, f.slice(0, -3) + '.wav'))
    const pos = wave.indexOf('data', 36)
    assert.ok(
      pos > 0 &&
        wave.readUInt16LE(22) === 2 &&
        wave.readUInt16LE(34) === 16 &&
        wave.readUInt32LE(24) === 16000,
    )
    const x = Float32Array.from({ length: wave.readUInt32LE(pos + 4) / 4 }, (_, j) => {
      const l = wave.readInt16LE(pos + 8 + j * 4),
        r = wave.readInt16LE(pos + 10 + j * 4)
      return name === 'solo' ? r / 32768 : (l + r) / 65536
    })
    const ref = readFileSync(join(root, f), 'utf8')
      .trim()
      .split(/\s+/)
      .map((v, i) => ({ t: (i + 1) * 0.02, hz: Number(v) === 0 ? 0 : Number(v) > 0 ? freq(+v) : undefined }))
    const row = benchmark(ref, analyzePcm(x, -55, 16000))
    for (const k of Object.keys(row) as (keyof Counts)[]) counts[k] += row[k]
  }
  return { name, files: files.length, counts }
})
console.log(JSON.stringify(output, null, 2))
