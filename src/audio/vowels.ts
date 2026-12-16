// SPDX-License-Identifier: MPL-2.0
// For GPLv3 builds see public/NOTICE.txt and MPL 2.0 section 3.3.
import type { Engine } from './acoustics.ts'
import { SR, at, type Frame } from './core.ts'
import { wave } from './mix.ts'
export type Resonance = { t: number; f1: number; f2: number }
export type VowelPoint = Resonance & { hz: number; agreement: number }
export type VowelInput = { samples: Float32Array; frames: Frame[]; start: number; gate: number }
function candidate(engine: Engine, data: Float32Array, ceiling: number) {
  if ('analyzeFormants' in engine) {
    return engine
      .analyzeFormants(data, SR, {
        timeStep: 0.02,
        maxNumFormants: 5,
        maxFormantFreq: ceiling,
        windowLength: 0.025,
      })
      .frames.map((f) => ({
        t: f.time,
        f1: f.formants[0]?.frequency ?? NaN,
        f2: f.formants[1]?.frequency ?? NaN,
      }))
  }
  try {
    const sound = engine.readAudio(wave(data).buffer as ArrayBuffer)
    if (!sound) throw Error('분석할 소리를 읽지 못했습니다.')
    const contour = sound.toFormantBurg(0.02, 5, ceiling, 0.025, 50)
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
    const votes = candidates
      .map((c) => {
        const dist = candidates.map((v) => Math.hypot((v.f1 - c.f1) / 110, (v.f2 - c.f2) / 190))
        return {
          c,
          count: dist.filter((d) => d <= 1).length,
          cost: dist.reduce((s, d) => s + Math.min(d, 2), 0),
        }
      })
      .sort((a, b) => b.count - a.count || a.cost - b.cost)
    const best = votes[0]
    if (!best || best.count < 2) continue
    out.push({ t, hz: f.hz, f1: Math.round(best.c.f1), f2: Math.round(best.c.f2), agreement: best.count })
  }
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
  const sets = [5000, 5500, 6000].map((ceiling) => candidate(engine, samples, ceiling))
  return consensus(sets, frames, start, gate)
}
