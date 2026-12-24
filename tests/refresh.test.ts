import assert from 'node:assert/strict'
import test from 'node:test'
import { createNgan } from '@wrinh/ngan'
import { acoustic, VoiceWindow } from '../src/audio/acoustics.ts'
import { SR } from '../src/audio/core.ts'
import { sample16 } from '../src/audio/dsp.ts'
import { fcpeWindows } from '../src/audio/fcpe.ts'
import { paletteFloor } from '../src/charts/spectral.ts'
import { powerDb, transform } from '../src/audio/fft.ts'
import { MediaChunks } from '../src/coach/next/mediaChunks.ts'

function signal(length: number) {
  return Float32Array.from({ length }, (_, i) => 0.3 * Math.sin(0.035 * i) + 0.1 * Math.sin(0.053 * i))
}

test('FCPE streaming windows equal the full resample, including reflection and overlapping context', () => {
  const fft = transform(1024)
  for (const size of [0, 3, SR, 512 * 441, 512 * 441 + 19, 896 * 441 + 173, SR * 25 + 311]) {
    const guide = signal(size)
    const length = Math.round((size * 16000) / SR)
    const pcm = sample16(guide, SR, ((length / 2) * SR) / 16000, new Float32Array(length))
    const count = Math.ceil(length / 160)
    const ref = new Float32Array(count * 513)
    const edge = new Float32Array(1024)
    for (let t = 0; t < count; t++) {
      for (let i = 0; i < 1024; i++) {
        const j = 160 * t - 432 + i
        edge[i] = pcm[j < 0 ? -j : j >= length ? 2 * length - 2 - j : j] ?? 0
      }
      const z = fft.forward(edge, 0)
      for (let k = 0; k < 513; k++) ref[t * 513 + k] = Math.sqrt(z[2 * k] ** 2 + z[2 * k + 1] ** 2 + 1e-9)
    }
    let next = 0,
      buffer
    for (const { input, first, start, end } of fcpeWindows(guide)) {
      assert.equal(first, next)
      assert.equal(start, Math.max(0, Math.min(count - 512, first - 64)))
      assert.equal(input.length, 512 * 513)
      if (buffer) assert.equal(buffer, input)
      buffer = input
      const expected = ref.subarray(start * 513, (start + 512) * 513)
      assert.deepEqual(input.subarray(0, expected.length), expected)
      assert.ok(input.subarray(expected.length).every((v) => v === 0))
      next = end
    }
    assert.equal(next, count)
  }
})

test('voice window checks original PCM bits and engine identity, independently of display FFT and F0', async () => {
  const a = await createNgan(),
    b = await createNgan()
  const cache = new VoiceWindow()
  const pcm = signal(SR)
  const mid = SR / 2
  const part = pcm.subarray(mid - SR / 10, mid + SR / 10)
  const first = cache.measure(part, a)
  assert.equal(first, cache.measure(part.slice(), a))
  for (const n of [4096, 16384]) {
    assert.deepEqual(acoustic(pcm, mid, 245, n, a, cache), acoustic(pcm, mid, 245, n, a))
    assert.equal(first, cache.measure(part, a))
  }
  part[part.length - 1] *= -1
  const changed = cache.measure(part, a)
  assert.notEqual(first, changed)
  assert.notEqual(changed, cache.measure(part, b))
  assert.deepEqual(acoustic(pcm, mid, 220, 8192, b, cache), acoustic(pcm, mid, 220, 8192, b))
})

test('WebM random writes preserve sparse offsets, late headers, page crossings and muxer scratch reuse', async () => {
  const writer = new MediaChunks()
  const b = writer.block
  const reference = new Uint8Array(4 * b + 509)
  for (const [pos, n] of [
    [b - 61, b + 101],
    [6, 100],
    [0, 11],
    [4 * b, 509],
    [2 * b - 4, 16],
    [b, 33],
  ]) {
    const data = Uint8Array.from({ length: n }, (_, i) => (i + pos + n) % 251)
    writer.write(pos, data)
    reference.set(data, pos)
    data.fill(255)
  }
  assert.throws(() => writer.write(-1, new Uint8Array(8)), RangeError)
  assert.deepEqual(new Uint8Array(await new Blob(writer.parts).arrayBuffer()), reference)
})

test('spectrogram clipping only bypasses power values that already map to the lowest color', () => {
  for (const n of [512, 1024, 4096, 8192, 16384, 32768])
    for (const boost of [-48, -12, 0, 6, 36])
      for (const range of [20, 50, 85, 110, 145]) {
        const limit = paletteFloor({ n, boost, range })
        const index = (power: number) =>
          Math.max(0, Math.round(255 * (1 + (Math.fround(powerDb(power, n)) + boost) / range)))
        if (limit > 0) {
          assert.equal(index(limit), 0)
          assert.equal(index(0.5 * limit), 0)
        }
        const visible = ((10 ** ((range / 255 - range - boost) / 10) - 1e-14) * n * n) / 16
        if (visible > 0) {
          assert.equal(index(visible), 1)
          assert.ok(visible > limit)
        }
      }
})
