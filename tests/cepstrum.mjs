// Compare the same central 200 ms in each shipped VocalSet WAV. A second
// checkout is optional. This is cross-implementation agreement, not truth.
import { createNgan } from '@wrinh/ngan'
import { createPraatWasm } from 'praat-wasm'
import { acoustic } from '../src/audio/acoustics.ts'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const previous = process.argv[2]
const old =
  previous && (await import(pathToFileURL(resolve(previous, 'node_modules/@wrinh/ngan/dist/index.js'))))
const original = previous && (await import(pathToFileURL(resolve(previous, 'src/audio/acoustics.ts'))))
const current = await createNgan()
const reference = await createPraatWasm()
const legacy = old && (await old.createNgan())
try {
  for (const file of readdirSync('public/vocalset')
    .filter((f) => f.endsWith('.wav'))
    .sort()) {
    const input = readFileSync('public/vocalset/' + file)
    assert.equal(input.readUInt32LE(24), 44100)
    assert.equal(input.readUInt16LE(22), 1)
    assert.equal(input.readUInt16LE(34), 16)
    const offset = input.indexOf('data', 36)
    assert.ok(offset > 0)
    const n = input.readUInt32LE(offset + 4) / 2
    const from = offset + 8 + 2 * (Math.floor(n / 2) - 4410)
    const pcm = Float32Array.from({ length: 8820 }, (_, i) => input.readInt16LE(from + 2 * i) / 32768)
    function measure(f, engine) {
      const { cpp, cpps, hnr, formants } = f(pcm, 4410, 220, 8192, engine)
      assert.ok([cpp, cpps].every(Number.isFinite))
      return { cpp, cpps, hnr, formants }
    }
    const after = measure(acoustic, current)
    if (original) assert.deepEqual(after, measure(original.acoustic, current))
    console.log(
      JSON.stringify({
        file,
        after,
        before: legacy && measure(original.acoustic, legacy),
        praat: measure(acoustic, reference),
      }),
    )
  }
} finally {
  reference.destroy()
}
