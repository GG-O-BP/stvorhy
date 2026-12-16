import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ExportWriter, chunkSize } from '../src/audio/androidExport.ts'

test('Android export bounds each write and preserves WebM patches and entry lengths', async () => {
  const source = Uint8Array.from({ length: 3 * chunkSize + 277 }, (_, i) => i % 251)
  const file = new Uint8Array(source.length)
  const sizes: number[] = []
  let writing = false
  const writer = new ExportWriter(async (message) => {
    assert.equal(writing, false, 'backpressure')
    writing = true
    await Promise.resolve()
    if (message.operation === 'write') {
      const data = Buffer.from(String(message.data), 'base64')
      assert.ok(data.length <= chunkSize)
      file.set(data, Number(message.position))
    } else if (message.operation === 'seal') sizes.push(Number(message.size))
    writing = false
  }, new AbortController().signal)
  await writer.write(source)
  const patch = Uint8Array.of(0, 0xff, 0x80, 1)
  await writer.write(patch, 10)
  await writer.seal('통합.webm')
  source.set(patch, 10)
  assert.deepEqual(file, source)
  await writer.write(source.subarray(21, 63))
  await writer.seal('다음.wav')
  assert.deepEqual(sizes, [source.length, 42])
})

test('cancellation and storage errors stop an Android export before the next chunk', async () => {
  const bytes = new Uint8Array(3 * chunkSize)
  for (const cancel of [true, false]) {
    let calls = 0
    const controller = new AbortController()
    const writer = new ExportWriter(async () => {
      calls++
      if (cancel) controller.abort()
      else throw Error('full')
    }, controller.signal)
    await assert.rejects(writer.write(bytes), cancel ? { name: 'AbortError' } : /full/)
    assert.equal(calls, 1)
  }
})
