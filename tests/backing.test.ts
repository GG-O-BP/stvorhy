import test from 'node:test'
import assert from 'node:assert/strict'
import { SR, type Track } from '../src/audio/core.ts'
import { match, signature } from '../src/audio/match.ts'
import { dragBacking, pivot, previewMix, proposal, sourceAt } from '../src/audio/backing.ts'
import { stretch, takeMix } from '../src/audio/mix.ts'

const notes = [60, 64, 62, 65, 69, 62, 67, 65, 64, 60, 67, 69, 65, 62, 69, 72, 67, 64, 62, 65, 67, 60, 64, 67]
function phrase(rate = 1, delay = 0.2, pitch = 0, bed = false) {
  const signal = new Float32Array(Math.round((delay + rate * 10.55) * SR))
  let start = delay
  for (const [i, n] of notes.entries()) {
    const duration = (0.31 + ((i * 7) % 5) * 0.06) * rate
    const hz = 440 * 2 ** ((n - 69 + pitch - (bed ? 12 : 0)) / 12)
    for (let j = 0; j < duration * SR; j++) {
      const phase = (2 * Math.PI * hz * j) / SR
      const t = j / (duration * SR)
      const harmony = bed
        ? 0.55 * Math.sin(1.4983 * phase) + 0.33 * Math.sin(2 * phase)
        : 0.32 * Math.sin(2 * phase) + 0.15 * Math.sin(3 * phase)
      signal[Math.round(start * SR) + j] =
        0.3 * (Math.sin(phase) + harmony) * Math.min(1, t * 30, Math.max(0, (0.91 - t) * 30))
    }
    start += duration
  }
  return signal
}
const close = (a: number, b: number, epsilon = 1e-6) =>
  assert.ok(Math.abs(a - b) < epsilon, [a, b].join(' vs '))

test('independent speed, pickup, cyclic key and tuning are estimated together across different octaves', () => {
  const guide = signature(phrase())
  for (const [rate, delay, key, cents] of [
    [1.06, 0.6, 2, 20],
    [0.94, 0.02, -3, -35],
    [1, 1.45, 2, -15],
  ]) {
    const bed = signature(phrase(rate, delay, key + cents / 100, true))
    const m = match(guide, bed)
    assert.ok(m.timing && m.sections >= 2)
    close(m.timing.rate, rate, 0.004)
    close(m.timing.offset, 0.2 - delay / rate, 0.025)
    assert.equal(m.key, -key)
    close(m.cents!, -cents, 3)
    const settings = proposal(m, 0.75, 1, 0)
    close(settings.rate!, rate, 0.004)
    close(settings.offset!, m.timing.offset / 0.75)
    assert.equal(settings.key, 1 - key)
  }
})

test('silence, a sustained tone and a single repeated pulse do not justify a correction', () => {
  const silent = signature(new Float32Array(4 * SR))
  const flat = signature(
    Float32Array.from({ length: 6 * SR }, (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * 220) / SR)),
  )
  const beat = signature(
    Float32Array.from({ length: 10 * SR }, (_, i) => (i % (SR / 2) < 1600 ? 0.3 * Math.sin(i * 0.36) : 0)),
  )
  for (const a of [flat, silent, beat]) assert.deepEqual(match(a, a), { sections: 0 })
})

test('rhythm can establish timing without a shared melody or evidence for a key', () => {
  const a = signature(phrase())
  const b = signature(phrase(1.06, 0.6, 4, true))
  a.chroma.fill(0)
  b.chroma.fill(0)
  const m = match(a, b)
  assert.ok(m.timing && m.sections >= 2)
  close(m.timing.rate, 1.06, 0.003)
  close(m.timing.offset, 0.2 - 0.6 / 1.06, 0.02)
  assert.equal(m.key, undefined)
  assert.equal(m.cents, undefined)
  assert.deepEqual(proposal(m, 1, 2, 0), m.timing)
})

test('timing pivot preserves the first sync point and the dragged second point', () => {
  const initial = { rate: 1.08, key: 2, cents: 13, offset: -0.65 }
  const pin = { time: 5, source: sourceAt(initial, 5) }
  const next = { ...initial, ...dragBacking(initial, 0.75, 35, pin) }
  close(sourceAt(next, 5), pin.source)
  close(sourceAt(next, 35), sourceAt(initial, 35 - 0.75))
  close(sourceAt({ ...initial, ...pivot(0.96, pin) }, 5), pin.source)
  assert.deepEqual(dragBacking(initial, -0.5, 5, pin), {})
  assert.deepEqual(dragBacking(initial, 66, 20), { offset: 60 })
  assert.deepEqual(
    proposal({ sections: 4, timing: { rate: 1, offset: 32 }, key: 5, cents: 10 }, 0.5, 10, 0),
    {},
  )
})

test('guide-only preview keeps the guide clock and never renders the backing', async () => {
  const samples = Float32Array.of(0.21, -0.41, 0.5)
  const guide: Track = { start: 0.5, frames: [], samples }
  const preview = await previewMix(guide, undefined, 0.5 - 2 / SR, 6 / SR, -1, 1.3, async () => {
    throw Error('unexpected backing render')
  })
  assert.deepEqual(preview, Float32Array.of(0, 0, ...samples, 0))
  const late = await previewMix(guide, undefined, 0.5 + 1 / SR, 2 / SR, 1, 0.7)
  assert.deepEqual(late, samples.subarray(1))
})

test('both preview clocks agree with the take mix for early, late and absent backing', async () => {
  const guide: Track = { frames: [], start: 0.1, samples: new Float32Array(SR).fill(0.4) }
  const backing = Float32Array.from({ length: SR }, (_, i) => i / SR)
  for (const offset of [0.41, -0.21, 2, -2]) {
    const preview = await previewMix(guide, backing, 0, 1, offset, 1)
    const rendered = await previewMix(guide, backing, 0, 1, offset, 1, async (x) => x)
    const student: Track = { frames: [], start: 0, samples: new Float32Array(SR) }
    const exported = takeMix({ student, guide, backing }, { student: 0, backing: 0.48, guide: 0.52 }, offset)
    for (const t of [0.01, 0.2, 0.51, 0.8, 0.99]) {
      const i = Math.round(t * SR)
      close(preview[i], rendered[i])
      close(preview[i], exported[i])
    }
  }
})

test('combined practice and file correction supports the full range without trimming the tail', async () => {
  const x = Float32Array.from({ length: SR }, (_, i) => 0.4 * Math.sin((440 * i * Math.PI * 2) / SR))
  for (const [rate, key] of [
    [0.5 * 0.7, 12.5],
    [1.5 * 1.3, -12.5],
  ]) {
    const rendered = await stretch(x, rate, key, 'backing')
    assert.equal(rendered.length, Math.round(x.length / rate))
    assert.ok(rendered.every(Number.isFinite))
    assert.ok(rendered.subarray(-2000).some((v) => Math.abs(v) > 0.03))
  }
})

test('independent intonation crossing the nearest semitone does not double-shift the key', () => {
  const result = match(signature(phrase(1, 0.2, 0.42)), signature(phrase(1, 0.5, 2.63, true)))
  assert.equal(result.key, -2)
  close(result.cents!, -21, 3)
})

test('digital head padding needs equal remaining sample counts and gives no pitch claim', () => {
  const a = phrase()
  const b = phrase(1, 0.2, 2, true)
  // Different melodic contours and attacks, with the same source boundaries.
  const clip = b.subarray(Math.round(0.2 * SR)).reverse()
  const x = signature(a)
  const edit = new Float32Array(a.length + SR / 2)
  edit.set(clip, Math.round(0.7 * SR))
  edit[Math.round(0.7 * SR)] = 0.01
  const result = match(x, signature(edit))
  assert.ok(result.padding)
  close(result.timing!.offset, -0.5, 0.001)
  assert.equal(result.key, undefined)
  assert.equal(match(x, signature(edit.subarray(0, edit.length - 200))).timing, undefined)
})
