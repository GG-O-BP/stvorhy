import test from 'node:test'
import assert from 'node:assert/strict'
import { at, SR, step, type Frame } from '../src/audio/core.ts'
import { Accompanist } from '../src/coach/follow.ts'
import { piano } from '../src/coach/piano.ts'

const notes = [60, 63, 65, 67, 69, 65, 67, 63, 60, 62, 60, 67, 66, 69, 71, 69, 67, 69, 66, 64, 60, 62, 60]
function melody() {
  return piano(
    notes.map((note, i) => ({ note, start: i * 0.4 + 0.24, end: i * 0.4 + 0.64 })),
    '추종',
    440,
  )
}
function perform(rate: number) {
  const song = melody()
  song.backing = Float32Array.from(song.guide!.samples, (x) => 0.5 * x)
  const a = new Accompanist(song, [0, song.duration])
  const input = (a.song.student = { frames: [] as Frame[], samples: new Float32Array(), start: 0 })
  const errors: number[] = []
  for (let i = 0; !a.finished && i < 1000; i++) {
    const t = i * step
    const f = at(song.guide!.frames, t * rate)
    if (f) input.frames.push({ ...f, t })
    a.render(t + 0.18)
    if (t > 2 && f) errors.push(Math.abs(a.sourceAt(t) - t * rate))
  }
  a.seal(a.song.duration)
  return { a, song, error: errors.reduce((x, y) => x + y, 0) / errors.length }
}
for (const rate of [0.86, 1, 1.15])
  test('실시간 추종 · ' + rate + '× 속도', () => {
    const { a, song, error } = perform(rate)
    console.log({ rate, error, duration: a.song.duration })
    assert.ok(error < 0.145)
    assert.ok(Math.abs(a.song.duration - song.duration / rate) < 0.32)
    assert.ok(a.finished)
    assert.equal(a.song.guide!.samples.length, a.song.backing!.length)
    for (let i = 10; i < a.song.backing!.length; i += 50)
      assert.equal(a.song.guide!.samples[i] * 0.5, a.song.backing![i])
    for (const [i, c] of a.song.lyrics!.cues.entries()) {
      assert.ok(Math.abs(a.sourceAt(c.t) - song.lyrics!.cues[i].t) < 0.001)
    }
    const f = a.song.guide!.frames
    assert.ok(f.every((x, i) => !i || x.t > f[i - 1].t))
  })
test('추종 신호가 없으면 원래 속도 · 구간 시작과 반주 지연 보존', () => {
  const song = melody()
  song.backing = song.guide!.samples
  const a = new Accompanist(song, [1, 4], 0.2)
  a.render(4)
  a.seal(3)
  assert.equal(a.song.duration, 3)
  assert.deepEqual(a.song.backing, song.backing.slice(Math.round(SR * 0.8), Math.round(SR * 3.8)))
  assert.equal(a.follower.state, '입력 대기')
  assert.equal(song.guide!.frames[0].t, 0)
})
