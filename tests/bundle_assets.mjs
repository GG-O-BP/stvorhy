import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const dist = process.argv[2] ?? 'dist'
const path = join(dist, 'assets')
const fft = readFileSync('node_modules/pffft-ng/dist/pffft-ng-f32.wasm').toString('base64')
let count = 0
for (const name of readdirSync(path).filter((n) => n.endsWith('.js'))) {
  const code = readFileSync(join(path, name), 'utf8')
  const first = code.indexOf(fft)
  if (first < 0) continue
  assert.equal(code.indexOf(fft, first + fft.length), -1, 'Duplicate PFFFT in ' + name)
  count++
}
assert.equal(count, 1, 'Only one shared PFFFT module may ship')
const scripts = readdirSync(path).filter((n) => n.endsWith('.js'))
const consumers = scripts.map((file) => readFileSync(join(path, file), 'utf8'))
for (const name of ['pffft', 'ort.wasm', 'ort.webgpu']) {
  const matches = scripts.filter((file) => file.startsWith(name + '-'))
  assert.equal(matches.length, 1, name)
  const url = '/assets/' + matches[0]
  assert.ok(consumers.filter((text) => text.includes(url)).length >= 2, url)
}
assert.deepEqual(
  readdirSync(path).filter((file) => /^ngan.*[.]wasm$/.test(file)),
  [],
)
assert.ok(readFileSync(join(dist, 'runtime/ngan.wasm')).length > 0)
console.log('Shared PFFFT, ONNX Runtime and Ngan assets OK')
