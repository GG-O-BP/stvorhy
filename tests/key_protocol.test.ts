import test from 'node:test'
import assert from 'node:assert/strict'
import { encodePhrase, decodePhrase, KeyClock, nearby, pong, timed } from '../src/coach/keyProtocol.ts'
import { patternDefault, sequence } from '../src/coach/piano.ts'
import { toPattern } from '../src/coach/keys.ts'
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
test('keyboard shares the first pass with exact rests and accents, without lyrics or titles', () => {
  const p = {
    ...patternDefault,
    name: 'Private title',
    vowel: 'Private text',
    score: '!-39:0.125 -:0.375 48:1.5 - 0:1',
    bpm: 120,
    rounds: 5,
  }
  const encoded = encodePhrase(p, 27)
  assert.deepEqual(encoded, encodePhrase({ root: p.root, score: p.score, bpm: p.bpm }, 27))
  const msg = decodePhrase(view(encoded))!
  assert.equal(msg.id, 27)
  assert.deepEqual(msg.pattern, { score: '!-39:0.125 -:0.375 48:1.5 - 0', root: 60, bpm: 120 })
  assert.deepEqual(msg.tones, sequence({ ...patternDefault, ...msg.pattern }))
  assert.equal(msg.tones[1].start, 0.49)
  assert.equal(msg.tones[2].start, 1.74)
  assert.equal(msg.tones[0].accent, true)
  assert.equal(encoded.length, 27)
})
test('keyboard rejects out of range, truncated, oversized and non-musical phrases', () => {
  const msg = encodePhrase({ ...patternDefault, score: '0' }, 1)
  for (let n = 0; n < msg.length; n++) assert.equal(decodePhrase(view(msg.slice(0, n))), undefined)
  for (const [i, b] of [
    [0, 0],
    [4, 0],
    [5, 20],
    [5, 109],
    [6, 221],
    [7, 0],
    [7, 128],
    [7, 109],
    [7, 20],
    [8, 254],
  ]) {
    const bad = msg.slice()
    bad[i] = b
    assert.equal(decodePhrase(view(bad)), undefined)
  }
  for (const score of ['9:0.1251', '0:2000', '0:0.01', '49:2', '-', '!a', '0:0.125 '.repeat(961)])
    assert.throws(() => encodePhrase({ ...patternDefault, score }, 1))
  const max = encodePhrase({ ...patternDefault, score: '0:0.125 '.repeat(960) }, 1)
  assert.equal(decodePhrase(view(max))?.tones.length, 960)
  const overflow = new Uint8Array(max.length + 4)
  overflow.set(max)
  overflow.set(max.slice(-4), max.length)
  assert.equal(decodePhrase(view(overflow)), undefined)
})
test('four timestamps discount remote processing, favor the shortest path, and expire', () => {
  const clock = new KeyClock()
  clock.request(1000)
  const frame = view(timed([pong], 1000, 1840, 1865))
  assert.equal(clock.reply(view(timed([pong], 999, 1, 2)), 1100), undefined)
  assert.deepEqual(clock.reply(frame, 1105), { stamp: 1105, travel: 80, offset: 800 })
  assert.equal(clock.reply(frame, 1120), undefined)
  clock.request(1200)
  clock.reply(view(timed([pong], 1200, 2230, 2234)), 1444)
  assert.equal(clock.local(2500, 1500), 1700)
  assert.equal(clock.local(2500, 15500), undefined)
  clock.request(16000)
  assert.equal(clock.reply(view(timed([pong], 16000, 16800, 16900)), 16050), undefined)
  clock.request(17000)
  assert.equal(clock.reply(view(timed([pong], 17000, 17800, 17800)), 18501), undefined)
})
test('uneven arrival and wrapping sender clocks preserve the original rhythm', () => {
  const clock = new KeyClock(),
    wrap = 2 ** 32
  clock.request(wrap - 1000)
  clock.reply(view(timed([pong], wrap - 1000, 10, 15)), wrap - 975)
  assert.equal(nearby(2, wrap - 5), wrap + 2)
  assert.equal(nearby(wrap - 1, 3), -1)
  const start = clock.local(100, wrap - 880)!,
    end = clock.local(350, wrap - 200)!
  assert.equal(end - start, 250)
  assert.equal(toPattern([{ note: 63, velocity: 87, start, end }], 60, 120), '3:0.5')
})
