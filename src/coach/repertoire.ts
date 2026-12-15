import { midi, step, type Frame, type Segment } from '../audio/core.ts'
import { recommend, voiced } from './analysis.ts'
import { sequence } from './piano.ts'
import type { Pattern } from './book.ts'

export const aims = ['음역 우선', '긴 음', '도약', '빠른 음 전환']
type Snippet = { range: Segment; why: string; strength: number }
export type Choice = NonNullable<ReturnType<typeof recommend>> & { snippet?: Snippet }
type Note = { n: number; t: number; end: number }
function runs(frames: Frame[], tuning: number) {
  const list: Note[] = []
  let run: Note | undefined
  for (const f of frames) {
    if (!voiced(f)) continue
    const n = midi(f.hz, tuning)
    if (run && Math.abs(run.n - n) < 0.78 && f.t - run.end <= 0.055) {
      run.n += ((n - run.n) * step) / (f.t + step - run.t)
      run.end = f.t + step
    } else {
      if (run && run.end - run.t >= 0.072) list.push(run)
      run = { n, t: f.t, end: f.t + step }
    }
  }
  if (run && run.end - run.t >= 0.072) list.push(run)
  return list
}
export function chooseSong(
  frames: Frame[],
  duration: number,
  current: number,
  bounds: Segment,
  tuning: number,
  aim: number,
  pattern?: Pattern,
): Choice | undefined {
  const rec = recommend(frames, bounds, tuning, current)
  if (!rec) return
  const notes = runs(frames, tuning)
  let snippet: Snippet | undefined
  function candidate(start: number, end: number, strength: number, why: string) {
    if (snippet && strength <= snippet.strength) return
    snippet = { range: [Math.max(0, start - 0.6), Math.min(duration, end + 0.58)], why, strength }
  }
  const target = pattern ? sequence({ ...pattern, rounds: 1 }) : undefined
  for (let i = 0; i < notes.length; i++) {
    const a = notes[i],
      d = a.end - a.t
    if (target) {
      const last = notes[i + target.length - 1]
      if (!last) break
      const ratio = (last.end - a.t) / (target.at(-1)!.end - target[0].start)
      let error = 0
      for (let j = 1; j < target.length; j++) {
        const n = notes[i + j],
          p = target[j]
        const delta = n.n - a.n - (p.note - target[0].note)
        if (Math.abs(delta) > 1.2) {
          error = Infinity
          break
        }
        const onset = (((n.t - a.t) / ratio - (p.start - target[0].start)) * pattern!.bpm) / 60
        error += delta ** 2 + onset ** 2
      }
      if (error / target.length < 0.65)
        candidate(a.t, last.end, 1 / (1 + error), pattern!.name + ' · 상대음과 리듬 유사')
    } else if (aim === 1 && d >= 0.85) candidate(a.t, a.end, d, '긴 음 ' + d.toFixed(1) + '초')
    else if (aim === 2 && i && a.t - notes[i - 1].end < 0.35) {
      const delta = Math.round(a.n - notes[i - 1].n)
      if (Math.abs(delta) >= 4 && Math.abs(delta) <= 16)
        candidate(
          notes[i - 1].t,
          a.end,
          Math.abs(delta),
          Math.abs(delta) + '반음 ' + (delta > 0 ? '상행' : '하행'),
        )
    } else if (aim === 3 && i >= 3) {
      const start = notes[i - 3].t
      if (a.end - start < 1.15 && notes.slice(i - 3, i).every((n, j) => notes[i - 2 + j].t - n.end < 0.16))
        candidate(start, a.end, 1 / (a.end - start), '네 음 전환 ' + (a.end - start).toFixed(2) + '초')
    }
  }
  if (!aim) {
    if (rec.longest > 0) candidate(rec.t, rec.t + rec.longest, 1, '음역 밖 ' + rec.longest.toFixed(2) + '초')
    else if (notes.length) candidate(notes[0].t, Math.min(notes[0].t + 6, notes.at(-1)!.end), 1, '첫 구절')
  }
  return { ...rec, snippet }
}
