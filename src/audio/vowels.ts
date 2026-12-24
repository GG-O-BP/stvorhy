// SPDX-License-Identifier: MPL-2.0
// For GPLv3 builds see public/NOTICE.txt and MPL 2.0 section 3.3.
import type { Engine } from './acoustics.ts'
import { SR, at, type Frame } from './core.ts'
import { wave } from './mix.ts'
export type Resonance = { t: number; f1: number; f2: number }
export type VowelPoint = Resonance & { hz: number; agreement: number }
export type VowelInput = { samples: Float32Array; frames: Frame[]; start: number; gate: number }
export const ceilings = [4750, 5000, 5250, 5500, 5750, 6000, 6250] as const
export function activeCandidate(
  engine: import('@wrinh/ngan').NganEngine,
  ceiling: number,
  windowLength = 0.025,
) {
  return engine
    .analyzeActiveFormants(SR, { timeStep: 0.02, maxNumFormants: 5, maxFormantFreq: ceiling, windowLength })
    .frames.map((f) => ({
      t: f.time,
      f1: f.formants[0]?.frequency ?? NaN,
      f2: f.formants[1]?.frequency ?? NaN,
    }))
}
export function candidate(engine: Engine, data: Float32Array, ceiling: number, windowLength = 0.025) {
  if ('analyzeFormants' in engine) {
    engine.writeSamples(data)
    return activeCandidate(engine, ceiling, windowLength)
  }
  try {
    const sound = engine.readAudio(wave(data).buffer as ArrayBuffer)
    if (!sound) throw Error('분석할 소리를 읽지 못했습니다.')
    const contour = sound.toFormantBurg(0.02, 5, ceiling, windowLength, 50)
    const points: Resonance[] = []
    for (let t = 0.035; t < data.length / SR - 0.025; t += 0.02) {
      points.push({ t, f1: contour.getValueAtTime(1, t), f2: contour.getValueAtTime(2, t) })
    }
    return points
  } finally {
    engine.removeAll()
  }
}
// Keep an observed pair supported by a second ceiling. Never splice F1 from one
// analysis to F2 from another, or fill gaps with interpolated measurements.
export function consensus(tracks: Resonance[][], frames: Frame[], start: number, gate: number) {
  const out: VowelPoint[] = []
  // FormantPath-style dynamic programming across Burg ceilings. A local
  // disagreement costs less than an implausible jump in a sustained vowel.
  type State = { point: VowelPoint; score: number; prev?: State }
  const counts = new Uint8Array(tracks.length)
  const costs = new Float64Array(tracks.length)
  let frontier: State[] = []
  function flush() {
    const path: VowelPoint[] = []
    let node: State | undefined = frontier.sort((a, b) => a.score - b.score)[0]
    while (node) {
      path.push(node.point)
      node = node.prev
    }
    for (let i = path.length - 1; i >= 0; i--) out.push(path[i])
    frontier = []
  }
  for (const first of tracks[0] ?? []) {
    const t = first.t + start,
      f = at(frames, t)
    if (
      !f ||
      Math.abs(f.t - t) > 0.024 ||
      f.level < gate ||
      f.harmonic ||
      f.hz < 55 ||
      f.hz > 500 ||
      (f.confidence ?? 1) < 0.5
    )
      continue
    const candidates = tracks
      .map((tr) => atPoint(tr, first.t))
      .filter(
        (v): v is Resonance =>
          !!v && v.f1 >= 150 && v.f1 <= 1350 && v.f2 >= 490 && v.f2 <= 3800 && v.f1 + 140 < v.f2,
      )
    // A pair casts the same vote in both directions. Visit pairs in index
    // order so the floating point sums and stable tie-breaking stay identical.
    counts.fill(1)
    costs.fill(0)
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]
      for (let j = i + 1; j < candidates.length; j++) {
        const v = candidates[j]
        const d = Math.hypot((v.f1 - c.f1) / 110, (v.f2 - c.f2) / 190)
        if (d <= 1) {
          counts[i]++
          counts[j]++
        }
        const penalty = Math.min(d, 2)
        costs[i] += penalty
        costs[j] += penalty
      }
    }
    const votes = candidates
      .map((c, i) => ({ c, count: counts[i], cost: costs[i] }))
      .sort((a, b) => b.count - a.count || a.cost - b.cost)
    if (frontier.length && t - frontier[0].point.t > 0.031) flush()
    const next: State[] = []
    for (const { c, count, cost } of votes) {
      if (count < 2) continue
      let prev: State | undefined,
        best = Infinity
      for (const prior of frontier) {
        const step = Math.hypot((c.f1 - prior.point.f1) / 90, (c.f2 - prior.point.f2) / 150)
        const score = prior.score + Math.min(4, step ** 2)
        if (score < best) {
          prev = prior
          best = score
        }
      }
      next.push({
        prev,
        score: (prev ? best : 0) + cost / tracks.length + 0.35 * (votes[0].count - count),
        point: { t, hz: f.hz, f1: Math.round(c.f1), f2: Math.round(c.f2), agreement: count },
      })
    }
    if (!next.length) flush()
    else frontier = next
  }
  flush()
  return out
}
function atPoint(series: Resonance[], t: number) {
  if (!series.length) return
  const p = series[Math.round((t - series[0].t) / 0.02)]
  return p && Math.abs(p.t - t) < 0.011 ? p : undefined
}
export function vowelPath(engine: Engine, input: VowelInput) {
  const { samples, frames, start, gate } = input
  if (samples.length < 0.12 * SR || !frames.length) return []
  if ('analyzeFormants' in engine) engine.writeSamples(samples)
  const sets = ceilings.map((ceiling) =>
    'analyzeFormants' in engine ? activeCandidate(engine, ceiling) : candidate(engine, samples, ceiling),
  )
  return consensus(sets, frames, start, gate)
}
