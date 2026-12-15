import test from 'node:test'
import assert from 'node:assert/strict'
import { byteRange } from '../tools/byte-range.mjs'

test('media can seek by byte range on the local player and its offline copy', () => {
  assert.deepEqual(byteRange('bytes=0-1', 20), {
    status: 206,
    start: 0,
    end: 1,
    headers: { 'Content-Length': '2', 'Content-Range': 'bytes 0-1/20' },
  })
  assert.deepEqual(byteRange('bytes=-12', 20), byteRange('bytes=8-', 20))
  assert.deepEqual(byteRange('bytes=1-1000', 20), byteRange('bytes=1-19', 20))
  assert.equal(byteRange('bytes=-45', 20)?.start, 0)
  for (const request of ['bytes=-0', 'bytes=20-', 'bytes=9-3', 'bytes=2222222222222222222222-'])
    assert.equal(byteRange(request, 20)?.status, 416)
  assert.equal(byteRange('bytes=-1', 0)?.status, 416)
  for (const request of [null, undefined, 'kittens=7', 'bytes=-', 'bytes=5-6,8-9'])
    assert.equal(byteRange(request, 20), undefined)
})
