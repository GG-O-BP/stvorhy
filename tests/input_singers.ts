// Same excerpt on both channels versus a different singer doing the same exercise.
// These are separate recordings from the public VocalSet subset, not a live duet.
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { SR, rms } from '../src/audio/core.ts'
import { PairCheck } from '../src/coach/inputPair.ts'

const source = 'public/vocalset/'
const files = readdirSync(source)
  .filter((f) => f.endsWith('.wav'))
  .sort()
const samples = files.map((name) => {
  const file = readFileSync(source + name)
  assert.equal(file.readUInt32LE(24), SR)
  assert.equal(file.readUInt16LE(22), 1)
  assert.equal(file.readUInt16LE(34), 16)
  const data = file.indexOf('data', 36)
  assert.ok(data > 0)
  const x = Float32Array.from(
    { length: file.readUInt32LE(data + 4) / 2 },
    (_, i) => file.readInt16LE(data + 8 + 2 * i) / 32768,
  )
  const scale = 0.1 / 10 ** (rms(x).level / 20)
  return x.map((v) => scale * v)
})
const size = 4096,
  offset = Math.round(0.008 * SR)
let copies = 0,
  detected = 0,
  different = 0,
  held = 0,
  unique = 0,
  wrong = 0
const exercise = (f: string) => f.slice(3, -6)
for (const [index, x] of samples.entries()) {
  const copy = new PairCheck(size, SR)
  const pairs = files.flatMap((other, i) =>
    i > index && exercise(files[index]) === exercise(other)
      ? [{ voice: samples[i], check: new PairCheck(size, SR) }]
      : [],
  )
  for (let pos = size; pos + size <= x.length; pos += size) {
    const a = x.subarray(pos, pos + size)
    const one = rms(a)
    if (one.level < -38) continue
    const b = x.slice(pos - offset, pos + size - offset).map((v) => -v * 0.2)
    const result = copy.inspect(a, b, -55, rms(b).level - one.level)
    copies++
    if (result.held) detected++
    if (result.lag != null) {
      unique++
      if (Math.abs(result.lag - 8) > 0.1) wrong++
    }
    for (const pair of pairs) {
      if (pos + size > pair.voice.length) continue
      const second = pair.voice.subarray(pos, pos + size)
      const two = rms(second)
      if (two.level < -38) continue
      different++
      if (pair.check.inspect(a, second, -55, two.level - one.level).held) held++
    }
  }
}
console.log({ files: files.length, copies, detected, unique, wrong, different, held })
assert.ok(copies > 500 && different > 500)
assert.ok(detected / copies > 0.98 && held / different < 0.02)
assert.ok(unique > 0 && wrong / unique < 0.02)
