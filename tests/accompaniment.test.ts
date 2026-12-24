import test from 'node:test'
import assert from 'node:assert/strict'
import { MrtInput, decodeMrt, mrtFrames, mrtLead } from '../src/audio/mrt.ts'
import { NanoScore, PianoClock } from '../src/audio/nano.ts'

test('NanoMaestro samples complete chords, enforces positions and advances across bars', () => {
  const vocab = ['BAR', 'NOTE_60', 'NOTE_64', 'POS_0', 'DUR_8', 'VEL_3', 'POS_16', 'EOS']
  const score = new NanoScore(Object.fromEntries(vocab.map((s, i) => [s, i])))
  const take = (name: string, disallowed?: string) => {
    const logits = new Float32Array(vocab.length).fill(-Infinity)
    if (disallowed) logits[vocab.indexOf(disallowed)] = 100
    logits[vocab.indexOf(name)] = 3
    const token = score.sample(logits, 69)
    assert.equal(token.id, vocab.indexOf(name))
    return score.accept(token)
  }
  take('NOTE_60', 'EOS')
  take('DUR_8', 'NOTE_64')
  take('VEL_3', 'POS_0')
  take('NOTE_64', 'NOTE_60')
  take('DUR_8')
  take('VEL_3')
  assert.deepEqual(take('POS_16', 'POS_0'), {
    notes: [
      { tick: 0, pitch: 60, duration: 8, velocity: 3 },
      { tick: 0, pitch: 64, duration: 8, velocity: 3 },
    ],
    next: 16,
  })
  take('NOTE_60', 'BAR')
  take('DUR_8')
  take('VEL_3')
  take('BAR', 'POS_16')
  assert.deepEqual(take('POS_0', 'NOTE_64'), {
    notes: [{ tick: 16, pitch: 60, duration: 8, velocity: 3 }],
    next: 64,
  })
  assert.throws(() => score.sample(new Float32Array(3)))
  assert.throws(() => score.sample(new Float32Array(vocab.length).fill(NaN)))
})

test('MRT3 carries fractional phase across worklet packets at common device rates', () => {
  for (const rate of [16000, 44100, 48000, 96000]) {
    const input = new MrtInput()
    const data = Float32Array.from(
      { length: rate * 2 },
      (_, i) => 0.6 * Math.sin((2 * Math.PI * 330 * i) / rate),
    )
    let n = 0
    const receive = (bytes: ArrayBuffer, at: number) => {
      assert.equal(bytes.byteLength, mrtFrames * 2)
      assert.ok(Math.abs(at - 7.1 - n * 0.04) < 1e-8)
      const pcm = new DataView(bytes)
      for (let j = 0; j < mrtFrames; j++) {
        const time = (n * mrtFrames + j) / 48000 - 1 / rate
        const expected = 0.6 * Math.sin(2 * Math.PI * 330 * Math.max(0, time))
        assert.ok(Math.abs(pcm.getInt16(j * 2, true) / 32768 - expected) < 0.002, [rate, n, j].join('/'))
      }
      n++
    }
    for (let i = 0; i < data.length; i += 512) {
      const packet = data.subarray(i, i + 512)
      input.push(packet, 7.1 + (i + packet.length) / rate, rate, receive)
      packet.fill(0) // The audio worklet may immediately reuse the slot.
    }
    assert.equal(n, 50)
    assert.throws(() => input.push(new Float32Array(512), 50, rate, receive))
  }
  assert.equal(mrtLead, 0.2)
})

test('MRT3 stereo output preserves signs, channels and frame count', () => {
  const data = new DataView(new ArrayBuffer(mrtFrames * 4))
  data.setInt16(0, -32768, true)
  data.setInt16(2, 16384, true)
  data.setInt16(data.byteLength - 2, 32767, true)
  const channels = [new Float32Array(mrtFrames), new Float32Array(mrtFrames)]
  const buffer = { getChannelData: (i: number) => channels[i] } as AudioBuffer
  decodeMrt(data.buffer, buffer)
  assert.equal(channels[0][0], -1)
  assert.equal(channels[1][0], 0.5)
  assert.equal(channels[1].at(-1), 32767 / 32768)
  assert.throws(() => decodeMrt(data.buffer.slice(0, -2), buffer))
})

test('piano top 32 preserves stable ties, vocal preference and weighted sampling across steps', (t) => {
  const ids = Array.from({ length: 96 }, (_, i) => i)
  const score = new NanoScore(Object.fromEntries(ids.map((i) => ['NOTE_' + (i + 20), i])))
  const random = t.mock.method(Math, 'random')
  for (let trial = 0; trial < 5; trial++) {
    const logits = Float32Array.from(ids, (i) => (trial === 0 ? 1 : (i * trial * 13) % 11))
    const sorted = ids
      .map((i) => ({
        i,
        weight: logits[i] + ([0, 3, 4, 5, 7, 8, 9].includes(Math.abs(i + 20 - 69) % 12) ? 0.9 : 0),
      }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 32)
    const weights = sorted.map((x) => Math.exp((x.weight - sorted[0].weight) / 0.9))
    for (const fraction of [0, 0.14, 0.3, 0.57, 0.72, 0.94, 0.99999]) {
      random.mock.mockImplementation(() => fraction)
      let point = fraction * weights.reduce((a, b) => a + b, 0)
      const expected = sorted[weights.findIndex((w) => (point -= w) <= 0)].i
      assert.equal(score.sample(logits, 68.9).id, expected)
    }
  }
})

test('piano waits for the count, resumes once on the same subdivision and bounds repeated lag', () => {
  const clock = new PianoClock()
  assert.equal(clock.place(1.97, 2, 0.5, 0, 16), 2)
  assert.equal(clock.next, 2.5)
  assert.equal(clock.place(2.15, 2, 0.5, 16, 20), 2.5)
  assert.equal(clock.next, 2.625)
  assert.equal(clock.place(2.9, 2, 0.5, 20, 32), 3.125)
  assert.equal(clock.next, 3.5)
  assert.equal(clock.place(3.14, 2, 0.5, 32, 48), 3.5)
  assert.equal(clock.place(4.25, 2, 0.5, 48, 64), undefined)
  const warm = new PianoClock()
  assert.equal(warm.place(1.9, 0, 0.5, 0, 8), 2)
  assert.equal(warm.place(4.25, 0, 0.5, 8, 16), undefined)
})
