// Run with Node 24 after cargo build -p stvorhy-compute --example protocol.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { rawFeatures, normalizeFeatures } from '../src/audio/cfp.ts'
import { packet } from '../src/audio/nativeCompute.ts'
import { makeCodec } from '../src/song-codec.ts'

const run = (header, arrays) => {
  const result = spawnSync(process.argv[2] || 'target/debug/examples/protocol', [], {
    input: new Uint8Array(packet(header, arrays)),
    maxBuffer: 16 << 20,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr.toString())
  return Uint8Array.from(result.stdout)
}
const wasm = await makeCodec(readFileSync('src/song-codec.wasm'))
for (const pcm of [false, true]) {
  const bytes = new Uint8Array(
    Float32Array.from({ length: 181273 }, (_, i) => 0.5 * Math.sin(i * 0.01234)).buffer,
  )
  const result = run({ op: 'codec', mode: pcm ? 'pcm' : 'pack', size: 0 }, [bytes])
  const encoding = pcm ? 'dpa' : 'zstd'
  assert.equal(result[0], pcm ? 2 : 1)
  const decoded = await wasm({ pack: false, encoding, size: bytes.length, bytes: result.slice(1) })
  assert.deepEqual(decoded.bytes, bytes)
  const packed = await wasm({ pack: true, pcm, bytes })
  assert.equal(packed.encoding, encoding)
  const data = run({ op: 'codec', mode: encoding, size: bytes.length }, [packed.bytes])
  assert.deepEqual(data.slice(1), bytes)
}
console.log('STVS Zstd / DPA native ↔ WASM byte-exact')
const samples = Float32Array.from(
  { length: 80 * 340 - 31 },
  (_, i) => 0.125 * Math.sin(i * 0.08639) + 0.02 * Math.cos(i * 0.43),
)
const expected = normalizeFeatures(rawFeatures(samples, 0, 340))
const blocks = []
for (const [start, count] of [
  [0, 128],
  [128, 212],
]) {
  const from = Math.max(0, start - 5)
  const bytes = run({ op: 'cfp', first: start - from, count, serial: false }, [
    samples.subarray(from * 80, (start + count + 5) * 80),
  ])
  const size = 3 * 360 * 128
  for (let offset = 0; offset < bytes.length; offset += size * 4)
    blocks.push(new Float32Array(bytes.buffer, offset, size))
}
normalizeFeatures(blocks)
assert.equal(blocks.length, expected.length)
let error = 0
for (const [j, x] of expected.entries())
  for (const [i, v] of x.entries()) error = Math.max(error, Math.abs(blocks[j][i] - v))
console.log('CFP native ↔ worker maximum absolute difference', error)
assert.ok(error < 0.0001)
