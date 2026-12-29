import assert from 'node:assert/strict'
import test from 'node:test'
import { SR, rms } from '../src/audio/core.ts'
import { frame } from '../src/audio/dsp.ts'
import { stretch } from '../src/audio/mix.ts'

function noise(length: number) {
  let seed = 12345
  return Float32Array.from({ length }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return 0.4 * (seed / 2 ** 32 - 0.5)
  })
}

test('unity is bit exact, silence stays silent and invalid parameters fail before rendering', async () => {
  const x = noise(54321)
  assert.equal(await stretch(x, 1, 0), x)
  assert.equal((await stretch(new Float32Array(), 0.5, 0)).length, 0)
  const silent = await stretch(new Float32Array(x.length), 0.65, -4)
  assert.ok(silent.every((x) => x === 0))
  for (const [speed, key] of [
    [NaN, 0],
    [0, 0],
    [1.51, 0],
    [1, -13],
    [1, 13],
  ]) {
    await assert.rejects(stretch(x, speed, key), /속도와 키/)
  }
})

test('dry voice and reverb share the same sample clock and pitch ratio', async () => {
  const tone = (hz: number) =>
    Float32Array.from({ length: 2 * SR + 133 }, (_, i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / SR))
  for (const [speed, key] of [
    [1, 0],
    [0.8, 0],
    [1, 3],
    [1.2, -2],
  ]) {
    const paired = { samples: tone(330), target: new Float32Array(Math.round((2 * SR + 133) / speed)) }
    const dry = await stretch(tone(220), speed, key, 'guide', undefined, paired)
    assert.equal(dry.length, paired.target.length)
    for (const [i, samples] of [dry, paired.target].entries()) {
      const expected = (i ? 330 : 220) * 2 ** (key / 12)
      for (const t of [0.2, 0.5, 0.8]) {
        const hz = frame(samples, SR, Math.round(samples.length * t), 0, -60).hz
        assert.ok(Math.abs(1200 * Math.log2(hz / expected)) < 5, [speed, key, hz, expected].join(' '))
      }
    }
  }
})

test('speed and transposition stay independent for both tracks, including two-pass extremes', async () => {
  const source = Float32Array.from(
    { length: 3 * SR + 137 },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * 330 * i) / SR),
  )
  const original = source.slice()
  for (const [speed, key] of [
    [0.5, 12],
    [0.5, -12],
    [0.85, 4],
    [1, -2],
    [1.25, 0],
    [1.5, -12],
    [1.5, 12],
  ]) {
    const changes: number[] = []
    const voice = await stretch(source, speed, key, 'guide', (p) => changes.push(p))
    const bed = await stretch(source, speed, key, 'backing')
    assert.equal(voice.length, Math.round(source.length / speed))
    assert.equal(voice.length, bed.length)
    assert.ok(changes.every((p, i) => p >= (changes[i - 1] ?? 0) && p <= 1))
    assert.equal(changes.at(-1), 1)
    const expected = 330 * 2 ** (key / 12)
    for (const result of [voice, bed]) {
      assert.ok(rms(result).peak <= 0)
      for (const t of [0.2, 0.5, 0.8]) {
        const hz = frame(result, SR, Math.round(result.length * t), 0, -60).hz
        assert.ok(Math.abs(1200 * Math.log2(hz / expected)) < 3, [speed, key, hz, expected].join(' '))
      }
    }
    assert.deepEqual(source, original)
  }
})

test('isolated broadband releases remain single and aligned at slow and fast speeds', async () => {
  const x = new Float32Array(2 * SR)
  const times = [0.141, 0.468, 0.775, 1.155, 1.486, 1.871]
  const pulse = noise(441).map((v, i) => v * Math.sin((Math.PI * i) / 440) ** 2)
  for (const t of times) x.set(pulse, Math.round(t * SR) - 220)
  for (const speed of [0.5, 0.75, 1.25, 1.5]) {
    const y = await stretch(x, speed, 0)
    for (const t of times) {
      const at = Math.round((t * SR) / speed)
      const region = y.subarray(at - 350, at + 350)
      assert.ok(Math.abs(rms(region).peak - rms(pulse).peak) < 1, String(speed))
      region.fill(0)
    }
    assert.ok(rms(y).peak < rms(pulse).peak - 32, String(speed))
  }
})

test('breath-like noise keeps its level without looping the same 10 ms waveform', async () => {
  const x = noise(SR)
  const y = await stretch(x, 0.5, 0)
  assert.deepEqual(y, await stretch(x, 0.5, 0))
  assert.ok(Math.abs(rms(x).level - rms(y).level) < 2)
  for (let i = 4410; i < y.length - 4410; i += 11025) {
    for (let lag = 882; lag <= 3969; lag++) {
      let xx = 0,
        xy = 0,
        yy = 0
      for (let k = 0; k < 441; k++) {
        const a = y[i + k],
          b = y[i + k + lag]
        xx += a * a
        xy += a * b
        yy += b * b
      }
      assert.ok(Math.abs(xy / Math.sqrt(xx * yy)) < 0.98)
    }
  }
})
