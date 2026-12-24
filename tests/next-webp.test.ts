import test from 'node:test'
import assert from 'node:assert/strict'
import { vp8Frame } from '../src/charts/webp.ts'

test('Movie export reads only a complete, correctly sized lossy frame, respecting chunk padding', () => {
  const image = Uint8Array.of(0x10, 0, 0, 0x9d, 1, 0x2a, 0x38, 4, 0x80, 7, 0xff, 0)
  const riff = Uint8Array.of(
    82,
    73,
    70,
    70,
    34,
    0,
    0,
    0,
    87,
    69,
    66,
    80,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    42,
    0,
    86,
    80,
    56,
    32,
    12,
    0,
    0,
    0,
    ...image,
  )
  const read = (r: Uint8Array) => vp8Frame(r, 1080, 1920)
  assert.deepEqual(read(riff), image)
  assert.deepEqual(read(Uint8Array.of(0, ...riff).subarray(1)), image)
  for (let i = 0; i < riff.length; i++) assert.equal(read(riff.subarray(0, i)), undefined)
  assert.equal(vp8Frame(riff, 1080, 1350), undefined)
  for (const [pos, value] of [
    [0, 0],
    [8, 0],
    [16, 255],
    [25, 76],
    [26, 9],
    [26, 50],
    [30, 1],
    [33, 255],
  ]) {
    const r = riff.slice()
    r[pos] = value
    assert.equal(read(r), undefined)
  }
})
