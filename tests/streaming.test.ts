import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { wave, writeWave } from '../src/audio/mix.ts'
import { beatWindows, beatFeatures } from '../src/audio/structure.ts'
import { inputRing } from '../src/audio/inputRing.ts'
import { analysisLanes, constrainedCapture } from '../src/audio/capacity.ts'
import { opusSamples } from '../src/charts/opus.ts'
import { pcmDecoder } from '../src/audio/pcm16.ts'

test('Beat This retains full-track reflections and exact overlap with one reusable window', () => {
  for (const frames of [4, 1500, 1501, 3520]) {
    const x = Float32Array.from({ length: (frames - 1) * 441 + 87 }, (_, i) =>
      Math.sin(i * 0.054 + i * i * 0.0002),
    )
    const all = beatFeatures(x)
    let done = 0,
      buffer
    for (const { first, end, start, stop, mel } of beatWindows(x)) {
      assert.equal(start, done)
      buffer ??= mel.buffer
      assert.equal(mel.buffer, buffer)
      assert.ok(mel.length <= 1500 * 128)
      assert.deepEqual(mel, all.subarray(first * 128, end * 128))
      done = stop
    }
    assert.equal(done, frames)
  }
})

test('WAV streaming preserves header, clipping and PCM exactly and waits for each write', async () => {
  for (const length of [0, 1, 555, 44101]) {
    const samples = Float32Array.from({ length: length + 2 }, (_, i) => 1.3 * Math.cos(i)).subarray(
      1,
      length + 1,
    )
    for (const limit of [57, 4096, 196608]) {
      const stream: Buffer[] = []
      let busy = false
      await writeWave(samples, limit, async (bytes) => {
        assert.ok(bytes.length <= limit && !busy)
        busy = true
        await Promise.resolve()
        stream.push(Buffer.from(bytes))
        busy = false
      })
      assert.deepEqual(Buffer.concat(stream), Buffer.from(wave(samples)))
    }
  }
  let n = 0
  await assert.rejects(
    writeWave(new Float32Array(1000), 44, async () => {
      if (++n === 2) throw Error('stop')
    }),
    /stop/,
  )
  assert.equal(n, 2)
})

test('Shared capture preserves both channels and sample times during overflow and recovery', () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated')
  try {
    for (const isolated of [false, true]) {
      Object.defineProperty(globalThis, 'crossOriginIsolated', { value: isolated, configurable: true })
      const ring = inputRing(true)
      assert.equal(!!ring, isolated)
      const length = ring?.slots[0].pcm.length ?? 1024
      const messages: { slot?: number; pcm?: Float32Array; wet?: Float32Array; end: number }[] = []
      const globals = {
        AudioWorkletProcessor: class {
          port = {
            postMessage: (m: object, transfer: ArrayBuffer[] = []) =>
              messages.push(structuredClone(m, { transfer }) as (typeof messages)[number]),
          }
        },
        registerProcessor(_name: string, type: any) {
          instance = new type({ processorOptions: { dry: 1, both: true, ring } })
        },
        currentFrame: 0,
        sampleRate: 48000,
      }
      let instance!: { process: (x: Float32Array[][]) => boolean }
      runInNewContext(readFileSync('public/input.js', 'utf8'), globals)
      for (let off = 0; off < length * 22;) {
        const chunk = Math.min(173, length * 22 - off)
        const dry = Float32Array.from({ length: chunk }, (_, i) => i + off + 1)
        globals.currentFrame = off
        assert.equal(instance.process([[dry.map((v) => -v), dry]]), true)
        off += chunk
        if (ring && messages.length === 18 && Atomics.load(ring.busy, 0)) {
          assert.equal(messages[0].slot, 0)
          messages[0].pcm = ring.slots[0].pcm.slice()
          messages[0].wet = ring.slots[0].wet!.slice()
          Atomics.store(ring.busy, 0, 0)
        }
      }
      assert.equal(messages.length, 22)
      if (ring) {
        assert.equal(messages[16].slot, undefined)
        assert.equal(messages[19].slot, 0)
      }
      messages.forEach((m, i) => {
        const data = m.pcm ? m : ring!.slots[m.slot!]
        assert.equal(m.end, ((i + 1) * length) / 48000)
        for (let j = 0; j < length; j++) {
          assert.equal(data.pcm![j], i * length + j + 1)
          assert.equal(data.wet![j], -(i * length + j + 1))
        }
      })
    }
  } finally {
    if (prior) Object.defineProperty(globalThis, 'crossOriginIsolated', prior)
    else Reflect.deleteProperty(globalThis, 'crossOriginIsolated')
  }
})
test('Android PCM handles signed boundaries, partial packets and view reuse', () => {
  const decode = pcmDecoder()
  const input = Int16Array.from({ length: 960 }, (_, i) => [32767, -32768, 0, 33][i % 4])
  const b = Buffer.from(input.buffer)
  const x = decode(b.toString('base64'))
  assert.deepEqual(
    x,
    Float32Array.from(input, (v) => v / 32768),
  )
  assert.equal(decode(b.toString('base64')), x)
  assert.deepEqual(decode(b.subarray(2, 8).toString('base64')), new Float32Array([-1, 0, 33 / 32768]))
  assert.throws(() => decode('AA=='), RangeError)
  assert.throws(() => decode(Buffer.alloc(2000).toString('base64')), RangeError)
})
test('No shared workers without isolation or headroom', () => {
  assert.equal(analysisLanes(8, 8, true, false), 4)
  assert.equal(analysisLanes(12, 8, true, true), 2)
  assert.equal(analysisLanes(8, 2, true, false), 1)
  assert.equal(analysisLanes(8, 8, false, false), 1)
  assert.equal(analysisLanes(2, 8, true, false), 1)
  assert.equal(analysisLanes(10, 4, true, false, 512 * 1024 * 1024), 1)
})

test('Opus recovery counts coded audio, independently of asynchronous recorder timestamps', () => {
  const count = (mode: number, code: number, frames = 0) =>
    opusSamples(Uint8Array.of((mode << 3) | code, frames))
  assert.equal(count(0, 0), 480)
  assert.equal(count(3, 1), 5760)
  assert.equal(count(11, 0), 2880)
  assert.equal(count(12, 2), 960)
  assert.equal(count(15, 1), 1920)
  assert.equal(count(16, 3, 0x80 | 48), 5760)
  assert.equal(count(31, 0), 960)
  assert.equal(count(31, 3, 7), 0)
  assert.equal(opusSamples(Uint8Array.of(3)), 0)
  assert.equal(opusSamples(new Uint8Array()), 0)
  assert.equal(Array.from({ length: 164 }, () => count(31, 0)).reduce((a, b) => a + b) / 48000, 3.28)
})

test('half-size input packets keep a brief mora brief and reset at the next take', async () => {
  const { LiveAnalysis } = await import('../src/audio/live.ts')
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  const sent: { t: number; pcm: Float32Array }[] = []
  const workers: Worker[] = []
  class FakeWorker {
    constructor() {
      workers.push(this as unknown as Worker)
    }
    postMessage(message: { t: number; pcm: Float32Array }) {
      if (message.t != null) sent.push(message)
    }
    terminate() {}
  }
  Object.defineProperty(globalThis, 'Worker', { value: FakeWorker, configurable: true })
  try {
    const live = new LiveAnalysis(assert.fail)
    const samples = Float32Array.from({ length: 44100 }, (_, i) => i)
    for (const rate of [44100, 48000]) {
      sent.length = 0
      live.start({ start: 0, frames: [], samples }, rate)
      for (let i = 1; i <= 8; i++) {
        const time = (i * 512) / rate
        live.capture(Math.ceil(time * 44100), time, -55, true)
      }
      assert.deepEqual(
        sent.map((x) => x.t),
        [1, 3, 5, 7].map((i) => (i * 512) / rate),
      )
      for (const { t, pcm } of sent) {
        assert.equal(pcm.at(-1), Math.ceil(t * 44100) - 1)
        workers[0].onmessage!(
          new MessageEvent('message', { data: { run: rate, frame: { t, level: -80 }, gate: -55 } }),
        )
      }
    }
    // A stalled preview has only four packets in flight. Stale replies
    // release capacity without importing previews into a later loop.
    sent.length = 0
    for (let i = 1; i <= 40; i++) live.capture(i * 1000, i / 44.1, -55)
    assert.equal(sent.length, 4)
    workers[0].onmessage!(new MessageEvent('message', { data: { run: -2 } }))
    assert.equal(sent.at(-1)!.pcm.at(-1), 28999)
    const track = { start: 2, frames: [], samples }
    live.start(track, 3)
    live.capture(800, 2 + 800 / 44100, -55)
    workers[0].onmessage!(new MessageEvent('message', { data: { run: -2 } }))
    assert.equal(sent.at(-1)!.pcm.at(-1), 799)
    assert.equal(track.frames.length, 0)
    live.terminate()
  } finally {
    if (original) Object.defineProperty(globalThis, 'Worker', original)
    else Reflect.deleteProperty(globalThis, 'Worker')
  }
})

test('live capture keeps encoders and duplicate runtimes off small devices', () => {
  const desktop = { userAgent: 'Linux', hardwareConcurrency: 12 }
  assert.equal(constrainedCapture(desktop), false)
  assert.equal(constrainedCapture({ ...desktop, userAgent: 'Linux Android 15' }), true)
  assert.equal(constrainedCapture({ ...desktop, userAgent: 'iPhone Mobile' }), true)
  assert.equal(constrainedCapture({ ...desktop, hardwareConcurrency: 4 }), true)
  assert.equal(constrainedCapture({ ...desktop, deviceMemory: 4 }), true)
})
