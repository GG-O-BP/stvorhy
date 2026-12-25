import test from 'node:test'
import assert from 'node:assert/strict'
import { modelPartSize, readModelParts } from '../src/audio/modelParts.ts'

test('model reads use sequential bounded requests and preserve the last partial block', async (t) => {
  assert.equal(modelPartSize, 4 * 1024 * 1024)
  const source = new Uint8Array(2 * modelPartSize + 37)
  source.set([1, 2, 3], modelPartSize - 1)
  source.set([4, 5, 6], 2 * modelPartSize - 1)
  source[source.length - 1] = 7
  let read = 0
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    assert.equal(path, '/models/romaji.' + read + '.onnx')
    const start = read * modelPartSize
    await Promise.resolve()
    read++
    return new Response(source.subarray(start, start + modelPartSize))
  })
  assert.deepEqual(await readModelParts('/models/romaji.onnx', source.length), source)
  assert.equal(read, 3)
})

test('model assembly rejects missing, short, or oversized responses before inference', async (t) => {
  for (const result of [new Response('html', { status: 404 }), new Response('abc'), new Response('abcde')]) {
    const request = t.mock.method(globalThis, 'fetch', async () => result)
    await assert.rejects(readModelParts('/models/zipa.onnx', 4), /모델 파일/)
    request.mock.restore()
  }
})
