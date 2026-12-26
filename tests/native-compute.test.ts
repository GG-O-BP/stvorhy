import test from 'node:test'
import assert from 'node:assert/strict'
import { computeWorker, packet } from '../src/audio/nativeCompute.ts'
import { outputTensors } from '../src/audio/nativeSession.ts'
import { encoderConfig } from '../src/audio/videoEncoder.ts'
test('native input only includes the selected audio window and preserves int64', () => {
  const header = { op: 'run', name: 'ko-encoder' }
  const x = Float32Array.of(0, 1, 2, 3)
  const lens = BigInt64Array.of(2n)
  const bytes = packet(header, [x.subarray(1, 3), lens])
  const view = new DataView(bytes)
  const offset = 8 + view.getUint32(4, true)
  assert.equal(view.getUint32(0, true), 0)
  assert.equal(bytes.byteLength, offset + 16)
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes.slice(8, offset))), header)
  assert.equal(view.getFloat32(offset, true), 1)
  assert.equal(view.getFloat32(offset + 4, true), 2)
  assert.equal(view.getBigInt64(offset + 8, true), 2n)
})
test('native outputs retain tensor names, shapes and SwiftF0 double precision', () => {
  const header = [
    { name: 'pitch', kind: 'float64', dims: [1, 1], length: 1 },
    { name: 'confidence', kind: 'float32', dims: [1, 1], length: 1 },
  ]
  const hz = 440 + 1e-9
  const bytes = packet(header, [Float64Array.of(hz), Float32Array.of(0.5)]).slice(4)
  const values = outputTensors(bytes)
  assert.equal(values.pitch.data[0], hz)
  assert.equal(values.confidence.data[0], 0.5)
  assert.deepEqual(values.pitch.dims, [1, 1])
  assert.throws(() => outputTensors(bytes.slice(0, -1)))
})
test('video hardware preference requires support for this stream', async (t) => {
  const config: VideoEncoderConfig = { codec: 'vp8', width: 640, height: 360 }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'VideoEncoder')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'VideoEncoder', original)
    else Reflect.deleteProperty(globalThis, 'VideoEncoder')
  })
  for (const supported of [true, false]) {
    Object.defineProperty(globalThis, 'VideoEncoder', {
      configurable: true,
      value: { isConfigSupported: async () => ({ supported }) },
    })
    assert.equal(
      (await encoderConfig(config)).hardwareAcceleration,
      supported ? 'prefer-hardware' : undefined,
    )
  }
})

test('a packaged Android service without a native bridge returns control to the worker', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'location', original)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: new URL('https://tauri.localhost/processing.html'),
  })
  const worker = computeWorker(Object.assign(new EventTarget(), { terminate() {} }) as Worker)
  const { port1, port2 } = new MessageChannel()
  t.after(() => {
    worker.terminate()
    port1.close()
    port2.close()
  })
  let leaked = false
  worker.addEventListener('message', () => {
    leaked = true
  })
  const reply = new Promise((resolve) => {
    port1.onmessage = (e) => resolve(e.data)
  })
  worker.dispatchEvent(
    new MessageEvent('message', { data: { compute: packet({ op: 'open' }) }, ports: [port2] }),
  )
  assert.equal(leaked, false)
  assert.equal(await reply, null)
})
