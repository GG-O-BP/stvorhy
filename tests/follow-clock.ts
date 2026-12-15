// Deterministic score clock and delayed input. This reproduces a synthetic
// musician, never a recording of someone responding to the accompaniment.
import assert from 'node:assert/strict'
import { Accompanist } from '../src/coach/follow.ts'
import { step, at, type Frame } from '../src/audio/core.ts'
import { piano } from '../src/coach/piano.ts'

const melodies = [
  [60, 64, 67, 72, 67, 64, 60, 57, 60, 65, 69, 65, 60, 65, 69, 72, 65, 60],
  [60, 62, 64, 65, 67, 69, 71, 72, 74, 72, 71, 69, 67, 65, 64, 62, 60, 60],
  [67, 67, 65, 64, 67, 72, 69, 65, 60, 60, 62, 65, 64, 60, 67, 71, 72, 67],
]
const tempi: Record<string, (t: number) => number> = {
  steady: () => 1,
  slow: () => 0.88,
  fast: () => 1.12,
  rubato: (t) => 1 + 0.115 * Math.sin((2 * Math.PI * t) / 5),
  ritardando: (t) => 1.11 - 0.2 * Math.min(1, t / 8),
}
const rows: { series: number; name: string; delay: number; error: number; fixed: number }[] = []
for (const [series, notes] of melodies.entries()) {
  const song = piano(
    notes.map((note, i) => ({ note, start: 0.24 + 0.51 * i, end: 0.24 + 0.51 * (i + 1) })),
    '검사용 악보',
    440,
  )
  for (const [name, speed] of Object.entries(tempi)) {
    for (const lag of [2, 6]) {
      const a = new Accompanist(song, [0, song.duration])
      const stream = (a.song.student = { start: 0, frames: [] as Frame[], samples: new Float32Array(0) })
      const source: number[] = [0]
      let elapsed = 0,
        fixed = 0,
        error = 0,
        n = 0
      for (let i = 0; i < 1000; ++i) {
        const t = i * step
        if (elapsed > song.duration - 0.38 || a.finished) break
        if (i >= lag) {
          const stamp = (i - lag) * step
          const ref = at(song.guide!.frames, source[i - lag])!
          const vibrato = 2 ** ((0.3 * Math.sin(2 * Math.PI * 5.35 * stamp)) / 12)
          stream.frames.push({
            ...ref,
            t: stamp,
            hz: ref.hz * vibrato,
            confidence: i % 19 === 0 ? 0.1 : ref.confidence,
          })
        }
        // A pair of 16 ms microphone frames per render, with the same
        // scheduling lookahead the app uses in a live take.
        if (i % 2 === 0) a.render(t + 0.18)
        if (elapsed > 0.4) {
          error += Math.abs(a.sourceAt(t) - elapsed)
          fixed += Math.abs(t - elapsed)
          n++
        }
        elapsed += speed(t) * step
        source.push(elapsed)
      }
      assert.ok(n > 300)
      rows.push({ series, name, delay: lag * 16, error: (error * 1000) / n, fixed: (fixed * 1000) / n })
    }
  }
}
for (const name of [...Object.keys(tempi), 'all']) {
  const set = rows.filter((r) => name === 'all' || name === r.name)
  const mean = (key: 'error' | 'fixed') => set.reduce((x, y) => x + y[key], 0) / set.length
  console.log(
    name,
    set.length,
    'clock/fixed ms',
    mean('error').toFixed(2),
    mean('fixed').toFixed(2),
    'improved',
    set.filter((r) => r.error < r.fixed).length,
  )
  if (name === 'all') assert.ok(mean('error') < mean('fixed') * 0.5)
}
