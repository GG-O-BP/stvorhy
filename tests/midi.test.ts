import test from 'node:test'
import assert from 'node:assert/strict'
import { MidiKeys } from '../src/coach/midi.ts'

test('pedals and simultaneous keys stay isolated by channel and port, even across unplug', () => {
  const log: [string, number, number][] = []
  const keys = new MidiKeys((id, n, v) => log.push([id, n, v]))
  keys.input('one', 0x90, 60, 100)
  keys.input('one', 0xb0, 64, 64)
  keys.input('one', 0x91, 60, 101)
  keys.input('two', 0x90, 60, 102)
  keys.input('one', 0x80, 60, 12)
  assert.equal(log.length, 3)
  keys.input('one', 0x91, 60, 0)
  assert.deepEqual(log.at(-1), ['midi-one-1-60', 60, 0])
  keys.remove('two')
  assert.deepEqual(log.at(-1), ['midi-two-0-60', 60, 0])
  keys.input('one', 0xb0, 64, 63)
  assert.deepEqual(log.at(-1), ['midi-one-0-60', 60, 0])
  keys.reset()
  assert.equal(log.length, 6)
})

test('re-strikes, controller reset and forced silence while pedal is down', () => {
  const log: number[] = []
  const keys = new MidiKeys((_id, _n, v) => log.push(v))
  const play = (c: number, n: number, v: number) => keys.input('A', c, n, v)
  play(0x90, 12, 80)
  play(0x90, 108, 128)
  play(0xf0, 30, 17)
  play(0xb0, 64, 127)
  play(0x90, 60, 90)
  play(0x90, 60, 0)
  play(0x90, 60, 99)
  play(0xb0, 121, 0)
  assert.deepEqual(log, [90, 99])
  play(0xb0, 64, 127)
  play(0xb0, 123, 0)
  assert.equal(log.length, 2)
  play(0xb0, 120, 0)
  play(0x80, 60, 0)
  assert.deepEqual(log, [90, 99, 0])
  play(0x90, 108, 77)
  keys.reset()
  assert.deepEqual(log, [90, 99, 0, 77, 0])
})

test('filter spares included voices and remembers a selected port through unplug', () => {
  const events: string[] = []
  const keys = new MidiKeys((id, _note, v) => events.push(id + '=' + v))
  for (const p of ['P', 'Q']) for (const ch of [0, 15]) keys.input(p, 144 + ch, 60, 87)
  keys.filter({ port: 'P', channel: 16, reverse: false })
  assert.deepEqual(events.slice(4), ['midi-P-0-60=0', 'midi-Q-0-60=0', 'midi-Q-15-60=0'])
  keys.input('P', 191, 64, 127)
  keys.input('P', 143, 60, 0)
  keys.remove('P')
  keys.input('Q', 159, 61, 111)
  keys.input('P', 144, 61, 110)
  keys.input('P', 159, 61, 112)
  assert.deepEqual(events.slice(7), ['midi-P-15-60=0', 'midi-P-15-61=112'])
})
test('pedal polarity change releases sustained notes only and preserves hardware event times', () => {
  const log: number[][] = []
  const keys = new MidiKeys((_id, n, v, t) => log.push([n, v, t ?? 0]))
  const route = { port: '', channel: 0, reverse: true }
  keys.filter(route)
  keys.input('P', 176, 64, 0)
  keys.input('P', 144, 60, 100, 1)
  keys.input('P', 144, 61, 110, 10)
  keys.input('P', 128, 60, 0, 27)
  assert.equal(log.length, 2)
  keys.filter({ ...route, reverse: false })
  assert.deepEqual(log.at(-1), [60, 0, 0])
  keys.input('P', 176, 64, 127)
  keys.input('P', 128, 61, 0, 40)
  keys.input('P', 176, 64, 0, 80)
  assert.deepEqual(log, [
    [60, 100, 1],
    [61, 110, 10],
    [60, 0, 0],
    [61, 0, 80],
  ])
})
