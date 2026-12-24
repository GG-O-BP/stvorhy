import type { NganEngine } from '@wrinh/ngan'
import type { PraatWasmInstance } from 'praat-wasm'
import { SR, type Frame } from '../../audio/core.ts'
import { wave } from '../../audio/mix.ts'
import { frameHold, pulseHold, pulseSettings, type MicroHold } from '../tools/research.ts'
import { percentile, voiced, centralSpread } from '../analysis.ts'
import { activeCandidate, type Resonance } from '../../audio/vowels.ts'
export const protocol = pulseSettings
// Thresholds are fixed before seeing either result. They define a technical
// difference for this check, not a clinical assessment or human target.
export const margins = { jitter: 0.01, shimmer: 0.1 }
export const versions = { methodA: '0.4.0', methodB: '6.4.6200' }
// Use the same precision in the open result and saved lesson entry.
// Never display a small nonzero delta as exact agreement.
export function formatDifference(n?: number) {
  if (n == null || !Number.isFinite(n)) return '—'
  const small = n !== 0 && Math.abs(n) < 0.00001
  return (n > 0 ? '+' : '') + (small ? n.toExponential(1) : n.toFixed(5)) + ' %p'
}
export function pulseStats(points: number[]) {
  const intervals = points.slice(1).map((t, i) => t - points[i])
  const count = Math.max(0, intervals.length - 1)
  const accepted = intervals.slice(1).filter((a, i) => {
    const b = intervals[i]
    return Math.min(a, b) >= 0.0001 && Math.max(a, b) <= 0.02 && Math.max(a, b) <= 1.3 * Math.min(a, b)
  }).length
  return {
    pulses: points.length,
    pairs: count,
    excluded: count - accepted,
    refused: count ? (count - accepted) / count : undefined,
  }
}
export type Measure = ReturnType<typeof pulseStats> & { jitter?: number; shimmer?: number; held: boolean }
export const compareMicro = (a: Measure, b: Measure) => {
  const jitter = a.jitter != null && b.jitter != null ? a.jitter - b.jitter : undefined
  const shimmer = a.shimmer != null && b.shimmer != null ? a.shimmer - b.shimmer : undefined
  return {
    jitter,
    shimmer,
    pass:
      a.held || b.held || jitter == null || shimmer == null
        ? undefined
        : Math.abs(jitter) <= margins.jitter && Math.abs(shimmer) <= margins.shimmer,
  }
}
const pct = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? undefined : 100 * Number(x))
export function compareReports(
  engine: NganEngine,
  p: PraatWasmInstance,
  input: Float32Array,
  frames: Frame[],
) {
  if (input.length < 0.8 * SR || input.length > 6 * SR) throw Error('0.8 – 6 s')
  // Decode the 16-bit WAV back into floats so both paths see identical quantisation.
  const encoded = wave(input)
  const source = new DataView(encoded.buffer)
  const x = Float32Array.from({ length: input.length }, (_, i) => source.getInt16(44 + i * 2, true) / 32768)
  let a: Measure = { ...pulseStats([]), held: true },
    b: Measure = { ...pulseStats([]), held: true }
  let why: MicroHold | undefined = 'unavailable'
  try {
    const raw = engine.analyzeVoiceReport(x, SR, protocol)
    why = frameHold(x.length, frames) ?? pulseHold(raw, frames)
    a = {
      ...pulseStats(raw.pulses),
      jitter: pct(raw.jitter.localRel),
      shimmer: pct(raw.shimmer.localRel),
      held: !!why,
    }
  } catch {
    /* Missing reports remain unmeasured. */
  }
  try {
    const sound = p.readAudio(encoded.buffer as ArrayBuffer)
    if (!sound) throw Error('PCM')
    const pp = p.call(sound, 'To PointProcess (periodic, cc)', protocol.pitchFloor, protocol.pitchCeiling)
    // Export the points once in the in-memory Praat filesystem. Individual
    // queries can otherwise write thousands of pulse timestamps to the console.
    const path = '/stvorhy.PointProcess'
    pp.saveAsTextFile(path)
    const raw = new TextDecoder().decode(p.getFile(path))
    p.FS.unlink(path)
    const times = Array.from(raw.matchAll(/t\s*\[\d+\]\s*=\s*([-0-9.eE+]+)/g), (m) => Number(m[1]))
    if (times.length !== Number(p.call(pp, 'Get number of points'))) throw Error('PointProcess')
    const jitter = pct(p.call(pp, 'Get jitter (local)', 0, 0, 0.0001, 0.02, 1.3))
    const shimmer = pct(p.call([sound, pp], 'Get shimmer (local)', 0, 0, 0.0001, 0.02, 1.3, 1.6))
    b = { ...pulseStats(times), jitter, shimmer, held: jitter == null || shimmer == null }
  } catch {
    /* Some Praat versions signal an empty point process via an exception. */
  } finally {
    p.removeAll()
  }
  return {
    methodA: a,
    methodB: b,
    reason: why,
    ...compareMicro(a, b),
    protocol,
    versions,
    margins,
    samples: x.length,
  }
}
export type Report = ReturnType<typeof compareReports>
export type Profile = { ceiling: number; window: number }
export function profiles(ceiling: number, window: number) {
  return [ceiling - 400, ceiling, ceiling + 400].flatMap((c) =>
    [window, window + 10].map((w) => ({ ceiling: c, window: w })),
  )
}
export function agreement(choices: Resonance[], f?: Frame) {
  const valid = choices.filter(
    (x) => x.f1 >= 150 && x.f1 <= 1400 && x.f2 >= 450 && x.f2 <= 4100 && x.f1 + 120 < x.f2,
  )
  const f1 = valid.map((x) => x.f1),
    f2 = valid.map((x) => x.f2)
  if (!valid.length) return
  const high = !voiced(f) || f.hz >= 450 || f.peak >= -0.2 || f.leak
  const uncertain = high || valid.length < 3 || centralSpread(f1) > 130 || centralSpread(f2) > 220
  return {
    uncertain,
    lo: Math.min(...f1),
    hi: Math.max(...f1),
    low2: Math.min(...f2),
    high2: Math.max(...f2),
    f1: uncertain ? undefined : percentile(f1),
    f2: uncertain ? undefined : percentile(f2),
    count: valid.length,
  }
}
export function variantFormants(engine: NganEngine, x: Float32Array, ceiling: number, window: number) {
  if (x.length < 0.15 * SR || x.length > 6 * SR) throw Error('0.15 – 6 s')
  engine.writeSamples(x)
  return profiles(ceiling, window).map((p) => ({
    ...p,
    points: activeCandidate(engine, p.ceiling, p.window / 1000),
  }))
}
export type Variants = ReturnType<typeof variantFormants>
export function closestResonance(row: Resonance[], t: number) {
  const first = row[0]?.t
  if (first == null) return
  const point = row[Math.round((t - first) / 0.02)]
  return point && Math.abs(point.t - t) < 0.011 ? point : undefined
}
