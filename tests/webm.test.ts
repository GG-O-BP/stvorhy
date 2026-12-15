import assert from 'node:assert/strict'
import test from 'node:test'
import { webmCluster, webmInit } from '../src/coach/webm.ts'

const vp8 = Uint8Array.of(16, 0, 0, 0x9d, 1, 42, 0x80, 2, 0x68, 1)

test('VP8 initialization waits for a keyframe with valid sync bytes and bounded dimensions', () => {
  assert.equal(webmInit(vp8.slice(0, 9)), undefined)
  for (const index of [0, 3, 4, 5]) {
    const damaged = vp8.slice()
    damaged[index] ^= 1
    assert.equal(webmInit(damaged), undefined)
  }
  assert.equal(webmInit(vp8.slice().fill(0, 6, 8)), undefined)
  assert.equal(webmInit(vp8.slice().fill(255, 6)), undefined)
  const header = webmInit(vp8)
  assert.ok(header)
  assert.equal(Buffer.from(header).readUInt32BE(0), 0x1a45dfa3)
  assert.ok(Buffer.from(header).includes('V_VP8'))
  assert.ok(Buffer.from(header).includes(Buffer.from([0xb0, 0x82, 2, 0x80, 0xba, 0x82, 1, 0x68])))
})

function size(data: Uint8Array, i: number) {
  const count = Math.clz32(data[i]) - 23
  let length = data[i++] & (255 >> count)
  for (let n = 1; n < count; n++) length = length * 256 + data[i++]
  assert.notEqual(length, 2 ** (7 * count) - 1, 'finite blocks cannot use the unknown-length marker')
  return { i, length }
}

test('WebM clusters retain timestamps, key flags and the exact VP8 payload across size boundaries', () => {
  for (const bytes of [10, 111, 112, 113, 122, 123, 124, 16360, 16379, 16380, 16381, 524288]) {
    const frame = new Uint8Array(bytes).fill(69)
    frame.set(vp8)
    frame[0] |= bytes % 2
    const out = Buffer.from(webmCluster(frame, 0xf0012233))
    assert.equal(out.readUInt32BE(), 0x1f43b675)
    const cluster = size(out, 4)
    assert.equal(cluster.i + cluster.length, out.length)
    assert.equal(out[cluster.i], 0xe7)
    assert.equal(out.readUInt32BE(cluster.i + 2), 0xf0012233)
    assert.equal(out[cluster.i + 6], 0xa3)
    const block = size(out, cluster.i + 7)
    assert.equal(block.length, frame.length + 4)
    assert.equal(out[block.i + 3], bytes % 2 ? 0 : 128)
    assert.ok(out.subarray(block.i + 4).equals(frame))
  }
})
