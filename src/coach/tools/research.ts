import { SR, step, midi, clamp, type Frame, type Segment, type Track } from '../../audio/core.ts'
import { modulation, percentile, centralSpread, voiced, selectedFrames } from '../analysis.ts'
import type { NganEngine } from '@wrinh/ngan'
export function cycles(frames: Frame[]) {
  const peaks = frames.flatMap((p, i) =>
    i &&
    voiced(p) &&
    voiced(frames[i - 1]) &&
    voiced(frames[i + 1]) &&
    p.hz > frames[i - 1].hz &&
    p.hz >= frames[i + 1].hz
      ? [i]
      : [],
  )
  const result = []
  for (let k = 1; k < peaks.length; k++) {
    const a = peaks[k - 1],
      b = peaks[k],
      slice = frames.slice(a, b + 1),
      seconds = frames[b].t - frames[a].t
    if (
      seconds < 0.1 ||
      seconds > 0.32 ||
      slice.some((f, i) => !voiced(f) || (i && f.t - slice[i - 1].t > 0.035))
    )
      continue
    const pitches = slice.map((f) => midi(f.hz)),
      levels = slice.map((f) => f.level)
    const width = (Math.max(...pitches) - Math.min(...pitches)) * 100
    if (width < 15 || width > 250) continue
    result.push({
      t: slice[0].t,
      rate: 1 / seconds,
      width,
      center: percentile(pitches),
      level: Math.max(...levels) - Math.min(...levels),
    })
  }
  return result.length >= 3 ? result : []
}
export type Pole = { frequency: number; bandwidth: number }
// Ratio of a two-pole resonator at H1 and H2. Use the measured
// bandwidths, keep the original harmonic difference for comparison.
export function correction(f0: number, formants: Pole[]) {
  const response = (f: number) =>
    formants.reduce((db, p) => {
      const r = Math.exp((-Math.PI * p.bandwidth) / SR)
      for (const sign of [-1, 1]) {
        const a = (2 * Math.PI * (f + sign * p.frequency)) / SR
        db -= 10 * Math.log10((1 - r) ** 2 + 4 * r * Math.sin(a / 2) ** 2)
      }
      return db
    }, 0)
  return response(f0) - response(f0 * 2)
}
export function harmonicDb(pcm: Float32Array, f: number) {
  const n = pcm.length
  let re = 0,
    im = 0
  for (let i = 0; i < n; i++) {
    const v = pcm[i] * (1 - Math.cos((2 * Math.PI * i) / (n - 1)))
    const x = (2 * Math.PI * f * i) / SR
    re += v * Math.cos(x)
    im += v * Math.sin(x)
  }
  return 20 * Math.log10(Math.hypot(re, im) / n + 1e-12)
}
// Jitter and shimmer compare the selected, unpadded PCM. Listening fades
// must never alter the first or last measured cycles.
export function available(track: Track, [lo, hi]: Segment): Segment {
  const start = clamp(lo, track.start, track.start + track.samples.length / SR)
  return [start, clamp(hi, start, track.start + track.samples.length / SR)]
}
export function pcm(track: Track, r: Segment) {
  const a = clamp(Math.round((r[0] - track.start) * SR), 0, track.samples.length),
    b = clamp(Math.round((r[1] - track.start) * SR), 0, track.samples.length)
  return track.samples.slice(a, b)
}

export const pulseSettings = {
  pitchFloor: 60,
  pitchCeiling: 450,
  maxPeriodFactor: 1.3,
  maxAmplitudeFactor: 1.6,
}

// Same stability check in the single-engine report and the paired comparison.
// Reject at the first actionable reason. A valid frame window alone never
// implies valid pulse measurements or that the singer sustained one vowel.
export function frameHold(samples: number, frames: Frame[]) {
  if (samples < 0.8 * SR || samples > 6 * SR) return 'length'
  if (frames.length < 45 || frames.length * step < (samples / SR) * 0.9) return 'coverage'
  if (frames.some((f) => f.leak)) return 'bleed'
  if (frames.some((f) => f.peak >= -0.2)) return 'peak'
  if (
    frames.some((f, i) => !voiced(f) || (i && (f.t <= frames[i - 1].t || f.t - frames[i - 1].t > 1.5 * step)))
  )
    return 'gap'
  if (frames.some((f) => f.hz > 400 || f.hz < 70)) return 'pitch'
  if (frames.some((f) => (f.ai?.rough ?? 0) > 0.5)) return 'rough'
  if (frames.some((f) => f.vibrato) || modulation(frames)) return 'modulation'
  if (centralSpread(frames.map((f) => midi(f.hz))) > 0.32) return 'spread'
}
export function pulseHold(report: ReturnType<NganEngine['analyzeVoiceReport']>, frames: Frame[]) {
  const f0 = report.meanPitchHz
  if (
    !f0 ||
    !Number.isFinite(f0) ||
    !Number.isFinite(report.jitter.localRel) ||
    !Number.isFinite(report.shimmer.localRel) ||
    report.pulses.length < 35
  )
    return 'pulses'
  if (report.numberOfVoiceBreaks || report.fractionLocallyUnvoiced > 0.03) return 'breaks'
  if ((report.meanHnrDb ?? 0) < 15) return 'noise'
  if (Math.abs(1200 * Math.log2(f0 / percentile(frames.map((f) => f.hz)))) > 40) return 'disagreement'
}
export type MicroHold =
  NonNullable<ReturnType<typeof frameHold> | ReturnType<typeof pulseHold>> | 'unavailable'

// First candidate on a 100 ms grid *inside* the selected take. The search
// uses pitch frames only and never picks by agreement between the engines.
export function steadyWindow(frames: Frame[], [lo, hi]: Segment): Segment | undefined {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return
  const limit = Math.min(30, hi - lo)
  for (let j = 0; j + 10 <= 10 * limit + 1e-8; j++) {
    const a = lo + j / 10,
      b = Math.min(hi, a + 1)
    const f = selectedFrames(frames, [a, b])
    if (!f.length || f[0].t - a > step + 1e-8 || b - f[f.length - 1].t > step + 1e-8) continue
    if (!frameHold(SR, f)) return [a, b]
  }
}
export function micro(
  engine: NganEngine,
  x: Float32Array,
  frames: Frame[],
  decline?: (why: MicroHold) => void,
) {
  const why = frameHold(x.length, frames)
  if (why) {
    decline?.(why)
    return
  }
  engine.writeSamples(x)
  const report = engine.analyzeActiveVoiceReport(SR, pulseSettings)
  const reason = pulseHold(report, frames)
  if (reason) {
    decline?.(reason)
    return
  }
  const f0 = report.meanPitchHz!
  const jitter = report.jitter.localRel!,
    shimmer = report.shimmer.localRel!
  const track = engine.analyzeActiveFormants(SR, {
    timeStep: 0.02,
    windowLength: 0.025,
    maxFormantFreq: 5500,
    maxNumFormants: 5,
  })
  const corrections: number[] = [],
    raw: number[] = []
  for (const f of track.frames) {
    const poles = f.formants.slice(0, 3)
    if (
      poles.length < 3 ||
      poles.some((p) => !(p.bandwidth > 15 && p.bandwidth < 650)) ||
      poles[0].frequency < 200
    )
      continue
    const at = Math.round(f.time * SR),
      half = Math.round((SR * 5) / f0)
    if (at < half || at + half > x.length) continue
    const sub = x.subarray(at - half, at + half)
    const h2 = harmonicDb(sub, f0 * 2)
    if (h2 < -65) continue
    corrections.push(correction(f0, poles))
    raw.push(harmonicDb(sub, f0) - h2)
  }
  const corrected =
    corrections.length >= 10 && centralSpread(corrections) < 3
      ? percentile(corrections.map((v, i) => raw[i] - v))
      : undefined
  return {
    jitter: jitter * 100,
    shimmer: shimmer * 100,
    raw: raw.length ? percentile(raw) : undefined,
    corrected,
    pulses: report.pulses.length,
  }
}
export function harmonicDistance(f: number, f0: number) {
  const k = Math.max(1, Math.round(f / f0))
  return { k, delta: f - k * f0 }
}
