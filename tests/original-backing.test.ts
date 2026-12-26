import { test } from 'node:test'
import assert from 'node:assert/strict'
import { separateBlocks, neriSamples } from '../src/audio/separate.ts'
import { SR } from '../src/audio/core.ts'
import { originalTiming, correctClock } from '../src/audio/originalTiming.ts'
import { isolateOriginal } from '../src/audio/refine.ts'
import { androidSeparation, retryBlock } from '../src/audio/androidSeparation.ts'

function noise(seed: number, length = SR * 4) {
  return Float32Array.from({ length }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return 0.4 * (seed / 2 ** 32 - 0.5)
  })
}
const bed = noise(113)
const vocal = bed.map((_, i) =>
  i < SR ? 0 : 0.08 * Math.sin(2 * Math.PI * ((i * 238) / SR + 0.5 * Math.sin((i / SR) * 10))),
)
const mix = bed.map((x, i) => 0.75 * x + vocal[i])
const error = (x: Float32Array) => x.reduce((s, y, i) => s + (y - vocal[i]) ** 2, 0)

test('an original backing uses signed sample offsets, never rounded milliseconds', () => {
  for (const lag of [-4403, 0, 14723]) {
    const source = Float32Array.from({ length: bed.length + lag }, (_, i) => bed[i - lag] ?? 0)
    const timing = originalTiming(mix, source, {
      timing: { rate: 1, offset: -Math.round(lag / 44.1) / 1000 },
      sections: 5,
    })
    assert.ok(timing)
    assert.ok(Math.abs(timing.offset * SR + lag) < 1e-6)
    assert.equal(timing.rate, 1)
    assert.equal(correctClock(source, 1), source)
  }
})

test('drift is fitted independently of a rounded musical match, and the same clock is used for playback', () => {
  const rate = 1.00037
  const source = correctClock(bed, 1 / rate)
  const timing = originalTiming(mix, source, { timing: { rate: 1.0004, offset: 0.003 }, sections: 5 })
  assert.ok(timing)
  assert.ok(Math.abs(timing.offset) < 1 / SR)
  assert.ok(Math.abs(timing.rate - rate) * bed.length < 0.4)
  assert.ok(Math.abs(correctClock(source, timing.rate).length - bed.length) <= 1)
})

test('a short original with clock drift is aligned and cancelled without a supplied timing hint', () => {
  const rate = 1.00037
  const source = correctClock(bed, 1 / rate)
  const { timing, supplied, guide } = isolateOriginal(mix.slice(), source, () => {})
  assert.ok(Math.abs(timing.rate - rate) * bed.length < 0.4)
  assert.ok(Math.abs(supplied.length - bed.length) <= 1)
  assert.ok(error(guide) < 0.1 * error(mix))
})

test('silence, unrelated audio and edits without consistent phase cannot trigger cancellation', () => {
  for (const source of [
    new Float32Array(bed.length),
    noise(118),
    bed.slice(0, bed.length / 2),
    bed.slice(0, bed.length * 0.8),
    bed.map((v, i) => (i < bed.length * 0.8 ? v : bed[i - 201])),
    bed.map((v, i) => (i < bed.length / 2 ? v : bed[i - 201])),
  ]) {
    const timing = originalTiming(mix, source, { timing: { rate: 1, offset: 0 }, sections: 5 })
    assert.equal(timing, undefined)
    const stages = new Set<string>()
    assert.throws(
      () => isolateOriginal(mix.slice(), source, (stage) => stages.add(stage)),
      /반주를 정확히 맞출 수 없어 분석을 중단했습니다/,
    )
    assert.deepEqual([...stages], ['반주 타이밍 자동 보정'])
  }
  assert.equal(originalTiming(mix, new Float32Array(500), { sections: 0 }), undefined)
})

test('a padded original alone cancels the backing and preserves the position of the voice', () => {
  const lag = 14723
  const source = new Float32Array(bed.length + lag)
  source.set(bed, lag)
  const progress: number[] = []
  const { guide, timing, supplied } = isolateOriginal(mix.slice(), source, (stage, p) => {
    if (stage === '동일 반주 상쇄로 보컬 분리') progress.push(p)
  })
  assert.equal(timing.offset, -lag / SR)
  assert.equal(supplied, source)
  assert.equal(guide.length, vocal.length)
  assert.ok(error(guide) < 0.015 * error(mix))
  assert.ok(guide.subarray(5000, SR - 5000).every((v) => Math.abs(v) < 0.006))
  assert.equal(progress.at(-1), 1)
})

test('local level and sub-sample phase changes cancel without erasing a quieter overlapping voice', () => {
  // A single clock and EQ cannot undo a changing transfer between masters.
  const voice = vocal.map((v, i) => v * (i < SR * 2 ? 0.28 : 0.65))
  const track = bed.map((x, i) => {
    const time = i / SR
    const shift = 0.55 * Math.sin(2 * Math.PI * time)
    const next = bed[i + Math.sign(shift)] ?? 0
    const level = 0.88 + 0.19 * Math.sin(2.3 * time)
    return level * (x + Math.abs(shift) * (next - x)) + voice[i]
  })
  const { guide } = isolateOriginal(track.slice(), bed, () => {})
  const power = (signal: Float32Array) => signal.reduce((sum, value) => sum + value * value, 0)
  const intro = (signal: Float32Array) => power(signal.subarray(0, SR - 4096))
  assert.ok(intro(guide) < 0.001 * intro(track))
  assert.ok(power(guide.map((v, i) => v - voice[i])) < 0.01 * power(voice))
  // Check the recovered amplitude against the known dry source separately
  // for the quiet and loud parts. Silencing the guide must not pass.
  for (const [start, end] of [
    [SR, 2 * SR],
    [2 * SR, 4 * SR],
  ]) {
    const dry = voice.subarray(start, end)
    const gain = dry.reduce((sum, v, i) => sum + v * guide[start + i], 0) / power(dry)
    assert.ok(Math.abs(gain - 1) < 0.02, String(gain))
  }
})

test('the canceller leaves exposed vocals intact when the reference drops to silence', () => {
  const quiet = bed.map((v, i) => (i > SR && i < 2 * SR ? 0 : v))
  const track = quiet.map((v, i) => v + vocal[i])
  const { guide } = isolateOriginal(track, quiet, () => {})
  const start = SR + 4096
  assert.ok(guide.subarray(start, 2 * SR - 4096).every((v, i) => Math.abs(v - vocal[start + i]) < 1e-5))
})

test('Gabor pads both edges and blends 50 percent overlap on separate transferred buffers', async () => {
  const length = 352800
  const left = Float32Array.from({ length: 275333 }, (_, i) => 0.4 * Math.sin(i * 0.09))
  const right = left.map((v) => v * 0.5)
  let calls = 0
  const { guide, backing } = await separateBlocks(
    left,
    right,
    async (block) => {
      assert.equal(block.length, 2 * length)
      const x = structuredClone(block, { transfer: [block.buffer] })
      if (++calls === 1) assert.ok(x.subarray(0, length / 2).every((v) => v === 0))
      if (calls === 3) assert.ok(x.subarray(left.length - length / 2, length).every((v) => v === 0))
      return x.slice(0, length).map((v, i) => (v + x[i + length]) / 2)
    },
    () => {},
    'gabor',
  )
  assert.equal(calls, 3)
  assert.equal(guide.length, left.length)
  assert.ok(guide.every((v, i) => Math.abs(v - 0.75 * left[i]) < 1e-6))
  assert.ok(backing.every((v) => Math.abs(v) < 1e-6))
})

test('invalid output cannot enter the library', async () => {
  const x = Float32Array.of(1)
  for (const invalid of [x, new Float32Array(neriSamples).fill(NaN)])
    await assert.rejects(
      separateBlocks(
        x,
        x,
        async () => invalid,
        () => {},
      ),
    )
})

test('a failed inference can retry once without dropping the current input or looping on repeated failure', async () => {
  let attempts = 0,
    resets = 0
  const block = Float32Array.of(5)
  const run = async () => {
    if (++attempts === 2) return block
    throw Error('process died')
  }
  const reset = () => ++resets === 1
  assert.equal(await retryBlock(run, reset), block)
  await assert.rejects(retryBlock(run, reset))
  assert.equal(attempts, 3)
})

test('Neri recovery restarts on CPU, replays the interrupted block and stops after a second failure', async (t) => {
  const opens: string[] = [],
    inputs: number[] = []
  const chunk = 256 * 1024
  let remaining = 0
  let calls = 0,
    recovered = 0,
    written = 0
  const channel = {
    onmessage: null as null | ((msg: { data: string | ArrayBuffer }) => void),
    postMessage(data: string | ArrayBuffer) {
      if (data === 'close') return
      let reply: string | ArrayBuffer = 'ok'
      if (data instanceof ArrayBuffer) {
        assert.ok(data.byteLength <= chunk)
        if (!written) inputs.push(new Float32Array(data)[0])
        written += data.byteLength
      } else if (data === 'run') {
        assert.equal(written, 2 * neriSamples * 4)
        written = 0
        remaining = neriSamples * 4
        calls++
        if (calls === 2 || calls === 4) reply = 'failed'
      } else if (data === 'read') {
        reply = new Float32Array(Math.min(chunk, remaining) / 4).fill(calls).buffer
        remaining -= reply.byteLength
      } else opens.push(data)
      this.onmessage!({ data: reply })
    },
  }
  Object.assign(globalThis, { StvorhySeparation: channel })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'StvorhySeparation')
  })
  const native = androidSeparation(false, () => recovered++)!
  const input = new Float32Array(2 * neriSamples)
  input[0] = 12
  assert.equal((await native.run(input))[0], 1)
  input[0] = 34
  assert.equal((await native.run(input)).at(-1), 3)
  input[0] = 56
  await assert.rejects(native.run(input))
  native.close()
  assert.equal(recovered, 1)
  assert.deepEqual(opens, ['open', 'cpu'])
  assert.deepEqual(inputs, [12, 34, 34, 56])
})
