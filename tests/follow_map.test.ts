import { test } from 'node:test'
import assert from 'node:assert/strict'
import { at, SR, step, freq, type Frame } from '../src/audio/core.ts'
import { piano } from '../src/coach/piano.ts'
import { Accompanist } from '../src/coach/follow.ts'
import {
  EntryGate,
  entryPoints,
  validMap,
  rateAt,
  positionAt,
  excerpt,
  type Policy,
} from '../src/coach/followMap.ts'

const score = () =>
  piano(
    [
      { start: 0.245, end: 0.88, note: 60 },
      { start: 1.5, end: 2, note: 64 },
      { start: 2, end: 2.3, note: 65 },
      { start: 2.9, end: 3.4, note: 60 },
    ],
    '긴 쉼',
    440,
  )
const frame = (t: number, n = 60): Frame => ({
  t,
  hz: n ? freq(n) : 0,
  confidence: 1,
  clarity: 1,
  peak: -6,
  level: -18,
  air: 0,
  ring: 0,
  center: 250,
})
function setup(policy: Policy = '첫 음과 쉼 뒤', limit = 1) {
  const source = score()
  source.backing = Float32Array.from(source.guide!.samples, (x) => -x / 2)
  const points = entryPoints(source, [0, source.duration], [1.21], policy)
  const a = new Accompanist(source, [0, source.duration], 0, { points, limit, silent: true })
  a.song.student = { samples: new Float32Array(0), frames: [], start: 0 }
  return a
}
test('가이드 · 첫 음과 쉼 뒤, 구간 밖 신호와 짧은 잡음, 악보 시각', () => {
  const s = score(),
    f = s.guide!.frames
  f[80] = frame(80 * step, 67)
  f[82] = { ...frame(82 * step, 65), harmonic: true }
  f[83] = { ...frame(83 * step, 65), confidence: 0.15 }
  const find = (policy: Policy) => entryPoints(s, [0, s.duration], [-1, 1.3, 1.3, 8], policy).map((p) => p.at)
  assert.deepEqual(find('대기 없이 진행'), [])
  assert.deepEqual(find('첫 음'), [0.245])
  assert.deepEqual(find('첫 음과 쉼 뒤'), [0.245, 1.5, 2.9])
  assert.deepEqual(find('지정한 신호'), [1.5])
  assert.equal(entryPoints(s, [0.9, 2.5], [0.5, 2.7], '지정한 신호').length, 0)
})
test('재진입 · 같은 음 유지, 중복 프레임, 약한 음, 다른 음, 옥타브 응답', () => {
  const gate = new EntryGate({ at: 1, hz: freq(60) }, 1, frame(0.81))
  for (const t of [0.9, 1, 1.024, 1.05, 1.08, 1.11]) assert.equal(gate.accept(frame(t)), false)
  assert.equal(gate.ready, false)
  assert.equal(gate.accept(frame(1.14, 0)), false)
  assert.ok(gate.ready)
  for (const t of [1.16, 1.18, 1.21, 1.26]) assert.equal(gate.accept(frame(t, 61)), false)
  for (const t of [1.28, 1.3, 1.32, 1.35]) assert.equal(gate.accept({ ...frame(t), confidence: 0.32 }), false)
  for (const t of [1.37, 1.38, 1.38, 1.39, 1.5, 1.516, 1.532, 1.548])
    assert.equal(gate.accept(frame(t, 72)), false)
  assert.ok(gate.accept(frame(1.564, 72)))
})
test('추종 저장 · 목소리, 직접 진행, 한도 경과와 가이드·반주·가사 동기화', () => {
  const a = setup()
  a.render(0.58)
  const first = a.gate!.from
  const frozen = a.sourceAt(first + 0.08)
  for (let k = 0; k <= 6; k++) a.song.student!.frames.push(frame(first + 0.06 + step * k, 48))
  a.render(0.68)
  assert.equal(frozen, 0.245)
  assert.equal(Boolean(a.gate), false)
  a.render(2.21)
  assert.equal(a.gate?.point.at, 1.5)
  a.continue()
  a.render(8)
  a.seal(a.song.duration)
  const m = a.song.follow!,
    waits = m.waits!
  assert.ok(validMap(m))
  assert.equal(m.silent, true)
  assert.deepEqual(
    waits.map((w) => w.exit),
    ['voice', 'hand', 'limit'],
  )
  for (const w of waits) {
    const t = (w.from + w.to) / 2
    assert.ok(w.to - w.from <= 1)
    assert.equal(positionAt(m, t), w.at)
    assert.equal(rateAt(m, t), 0)
    assert.equal(positionAt({ ...m, speed: 1.2 }, t / 1.2), w.at)
    assert.equal(at(a.song.guide!.frames, t)?.hz, 0)
    const cue = a.song.lyrics!.cues.find((c) => Math.abs(c.t - w.to) < 0.001)
    assert.ok(cue && Math.abs(a.sourceAt(cue.t) - w.at) < 0.001)
    for (const c of a.channels)
      assert.ok(c.output.subarray(Math.round(w.from * SR), Math.round(w.to * SR)).every((x) => x === 0))
  }
  const guide = a.song.guide!
  assert.ok(guide.frames.every((f, i) => f.t === i * step))
  assert.ok(guide.samples.slice(0, Math.round(waits[0].to * SR)).every((x) => x === 0))
  assert.ok(guide.samples.some((x) => Math.abs(x) > 0.05))
  assert.ok(a.song.backing!.every((x, i) => x === -guide.samples[i] / 2))
  assert.ok(Math.abs(rateAt(m, 0.1) - 1) < 1e-6)
})
test('대기 중 중지 · 이후의 예정 가사와 대기는 남기지 않는다', () => {
  const a = setup()
  a.render(0.9)
  a.seal(0.69)
  const map = a.song.follow!
  assert.ok(validMap(map))
  assert.equal(map.waits?.length, 1)
  assert.equal(map.waits![0].exit, 'stop')
  assert.equal(map.waits![0].to, a.song.duration)
  assert.equal(a.song.lyrics!.cues.length, 0)
  assert.ok(a.song.guide!.frames.every((f) => f.hz === 0))
})
test('저장 자료 · 이전 시각표와 역행, 손상된 상태, 무효한 대기 구간 구별', () => {
  const old = { hop: 1024, positions: [1, 1.02, 1.04] }
  assert.ok(validMap(old))
  assert.equal(positionAt(old, -1), 1)
  assert.equal(positionAt(old, 9), 1.04)
  assert.ok(!validMap({ ...old, positions: [1, 0.8] }))
  assert.ok(!validMap({ ...old, states: [2] }))
  assert.ok(!validMap({ ...old, states: [1, 4] }))
  assert.ok(!validMap({ ...old, waits: [{ from: 0, to: 5, at: 1, hz: 440, exit: 'voice' }] }))
  assert.ok(!validMap({ ...old, speed: 0 }))
})
test('짧게 듣기 · 녹음과 반주의 서로 다른 시작점, 원본 불변', () => {
  const song = score()
  song.student = { start: 0.5, frames: [], samples: new Float32Array(SR).fill(0.25) }
  song.backing = new Float32Array(SR).fill(0.5)
  const mix = excerpt(song, 1, 0, 0.5, 0.75)
  assert.deepEqual(mix.range, [0, 2.75])
  for (const [t, x] of [
    [0.35, 0],
    [0.6, 0.25],
    [0.9, 0.5],
    [1.6, 0.25],
    [2, 0],
  ])
    assert.equal(mix.samples[Math.round(t * SR)], x)
  assert.equal(excerpt(song, 1, 0, 0).samples[SR], 0.25)
  assert.ok(song.backing.every((x) => x === 0.5))
})
