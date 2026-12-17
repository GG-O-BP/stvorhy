// Run only on a local MIR-1K Wavfile directory. Reports measurements, no audio.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { SR } from '../src/audio/core.ts'
import { match, signature, type Signature } from '../src/audio/match.ts'
import { stretch } from '../src/audio/mix.ts'

const root = process.argv[2]
if (!root) throw Error('Specify the directory of local MIR-1K WAV pairs.')
const names = readdirSync(root)
  .filter((name) => name.endsWith('.wav'))
  .sort()
assert.ok(names.length > 1)
const speed = 1.06,
  shift = 2.2,
  lead = 0.5
const dry: Signature[] = [],
  padded: Signature[] = []
function pad(samples: Float32Array) {
  const start = Math.round(lead * SR)
  const track = new Float32Array(samples.length + start)
  track.set(samples, start)
  return track
}
function channel(file: Buffer, side: number) {
  const offset = file.indexOf('data', 36)
  assert.ok(
    offset > 0 &&
      file.readUInt32LE(24) === 16000 &&
      file.readUInt16LE(22) === 2 &&
      file.readUInt16LE(34) === 16,
  )
  const data = file.subarray(offset + 8, offset + 8 + file.readUInt32LE(offset + 4))
  const sample = (i: number) => data.readInt16LE(Math.min(data.length - 4, i * 4) + 2 * side)
  return Float32Array.from({ length: Math.floor(((data.length / 4) * SR) / 16000) }, (_, i) => {
    const t = (i * 16000) / SR,
      k = Math.floor(t)
    return (sample(k) * (1 - (t - k)) + sample(k + 1) * (t - k)) / 32768
  })
}
for (const name of names) {
  const file = readFileSync(join(root, name))
  const vocal = channel(file, 1),
    bed = channel(file, 0)
  const copy = signature(pad(await stretch(bed, 1 / speed, shift, 'backing')))
  const reference = match(signature(bed), copy)
  const mix = match(signature(vocal.map((x, i) => 0.5 * (x + bed[i]))), copy)
  dry.push(signature(vocal))
  padded.push(signature(pad(bed)))
  console.log(JSON.stringify({ name, reference, mix, solo: match(dry.at(-1)!, padded.at(-1)!) }))
}
console.log(
  JSON.stringify({ unrelated: dry.filter((x, i) => match(x, padded[(i + 1) % names.length]).timing).length }),
)
