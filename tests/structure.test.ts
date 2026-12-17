import test from 'node:test'
import assert from 'node:assert/strict'
import { analysisWindows, beatFeatures, sectionFeatures } from '../src/audio/structure.ts'
import { transform } from '../src/audio/fft.ts'
import banks from '../src/audio/melBanks.json' with { type: 'json' }

test('the last Beat This and LinkSeg predictions cover every original slice with the same context', () => {
  for (const [stride, pad] of [
    [1200, 150],
    [300, 100],
  ]) {
    const width = stride + 2 * pad
    for (const count of [
      1,
      stride,
      stride + 1,
      width,
      width + 1,
      2 * stride + 1,
      3 * stride + pad,
      6 * stride,
    ]) {
      const windows = [...analysisWindows(count, stride, pad)]
      assert.equal(windows[0].start, 0)
      assert.equal(windows.at(-1)?.stop, count)
      assert.equal(new Set(windows.map((w) => w.first)).size, windows.length)
      for (const [i, window] of windows.entries()) {
        const { first, end, start, stop } = window
        if (i) assert.equal(windows[i - 1].stop, start)
        for (let a = start; a < stop; a += stride) {
          const expected = Math.max(0, Math.min(count - width, a - pad))
          assert.equal(first, expected)
          assert.equal(end, Math.min(count, expected + width))
        }
      }
    }
  }
  assert.equal([...analysisWindows(360, 300, 100)].length, 1)
  assert.equal([...analysisWindows(620, 300, 100)].length, 2)
})

// Independent reference using a fully reflected signal and evaluating each
// filter from the FFT bins in accumulation order.
function reference(x: Float32Array, section: boolean) {
  const signal = new Float32Array(x.length + 1024)
  signal.set(x, 512)
  for (let i = 1; i <= 512; i++) {
    signal[512 - i] = x[i]
    signal[511 + x.length + i] = x[x.length - 1 - i]
  }
  const bank = section ? banks.section : banks.beat
  const frames = section ? 64 : Math.floor(x.length / 441) + 1
  const out = new Float32Array(frames * bank.length)
  for (let i = 0; i < frames; i++) {
    const spectrum = transform(1024).forward(signal, i * (section ? 256 : 441))
    for (const [k, row] of bank.entries()) {
      let sum = 0
      for (let j = 1, bin = row[0] * 2; j < row.length; j++, bin += 2) {
        const power = spectrum[bin] ** 2 + spectrum[bin + 1] ** 2
        sum += row[j] * (section ? power : Math.sqrt(power))
      }
      if (section) out[k * 64 + i] = 10 * Math.log10(Math.max(1e-10, sum))
      else out[i * 128 + k] = Math.log1p((1000 / 32) * sum)
    }
  }
  return out
}

test('beat and section features preserve reflection, exact shifts and fractional-hop edges', () => {
  const x = Float32Array.from({ length: 39597 }, (_, i) => Math.sin(i * 0.09) + 0.1 * Math.cos(i * i))
  assert.deepEqual(beatFeatures(x), reference(x, false))
  const beats = [0, 256, 4096, 16384, 20480, 20481, 39000, 39596].map((i) => i / 22050)
  const out = new Float32Array(4096 * (beats.length + 1)).fill(-1)
  sectionFeatures(x, beats, out.subarray(4096))
  assert.ok(out.subarray(0, 4096).every((v) => v === -1))
  for (const [i, t] of beats.entries()) {
    const from = Math.floor(t * 22050) - 8191
    const signal = Float32Array.from(
      { length: 16382 },
      (_, j) => x[Math.max(0, Math.min(x.length - 1, from + j))],
    )
    assert.deepEqual(out.subarray((i + 1) * 4096, (i + 2) * 4096), reference(signal, true))
  }
})
