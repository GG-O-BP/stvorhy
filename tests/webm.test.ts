import assert from 'node:assert/strict'
import test from 'node:test'
import { Pictures, webmCluster, webmInit } from '../src/coach/webm.ts'

const vp8 = Uint8Array.of(16, 0, 0, 0x9d, 1, 42, 0x80, 2, 0x68, 1)

test('the live class keeps its only decoding point until a later keyframe can be played', () => {
  const film = new Pictures(() => assert.fail('unexpected media error'))
  const cuts: number[] = []
  const player = { currentTime: 0 }
  const buffer = {
    updating: false,
    buffered: { length: 1, start: () => 0, end: () => player.currentTime + 0.1 },
    appendBuffer: () => {},
    remove: (start: number, end: number) => {
      assert.equal(start, 0)
      cuts.push(end)
    },
  }
  // Use the real packet queue and trim logic, with a local synchronous sink.
  Object.assign(film, { node: player, sink: buffer, feed: { readyState: 'open' } })
  const delta = Uint8Array.of(1, 0, 0)
  const add = (ms: number, frame = delta) => {
    player.currentTime = ms / 1000
    film.add(frame, 801000000 + ms * 1000)
  }
  add(0, vp8)
  for (let ms = 50; ms <= 8000; ms += 50) add(ms)
  assert.equal(cuts.length, 0)
  // A malformed sync word cannot be used as a replacement.
  add(8050, vp8.slice(0, 4))
  add(8100)
  assert.equal(cuts.length, 0)
  add(8150, vp8)
  for (let ms = 8200; ms <= 9000; ms += 50) add(ms)
  assert.equal(cuts.length, 1)
  assert.ok(cuts[0] > 0 && cuts[0] < 8.15)
  // A second trim may never advance past the last usable decoding point.
  add(15000)
  assert.ok(cuts.every((end) => end < 8.15))
})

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
