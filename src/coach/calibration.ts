import { Correlation } from '../audio/correlation.ts'
import { SR, type Song } from '../audio/core.ts'
import { percentile } from './analysis.ts'

// Three short, tapered sweeps. Correlation is normalized to ignore playback gain.
// The normal capture path has already removed estimated output delay and the previous offset.
const positions = [0.95, 2.05, 3.15]
const sweep = Float32Array.from({ length: Math.round(0.045 * SR) }, (_, i) => {
  const t = i / SR
  return 0.15 * Math.sin(2 * Math.PI * (480 * t + 20500 * t * t)) * Math.sin((Math.PI * t) / 0.045) ** 2
})
export function probe(): Song {
  const samples = new Float32Array(SR * 4)
  for (const t of positions) samples.set(sweep, Math.round(t * SR))
  return { name: '스피커와 마이크 시간 확인', kind: '입력 점검', duration: 4, backing: samples }
}

export type Arrival = {
  lag?: number
  later?: number
  clipped?: boolean
}
export type DelayReport = {
  attempts: Arrival[]
  spread?: number
  delay?: number
  reason?: 'clipped' | 'missing' | 'unstable' | 'outside'
}
const ms = SR / 1000
const min = -200,
  max = 600
const guard = 6
const width = Math.ceil((max - min + 2 * guard) * ms) + 1

function arrival(corr: Correlation, samples: Float32Array, base: number, prior: number): Arrival {
  const start = Math.max(0, base + Math.round((min - prior - guard) * ms))
  const input = samples.subarray(start, start + width + sweep.length)
  const end = input.length - sweep.length
  if (end < 0) return {}
  corr.compute(sweep, input)
  const time = (i: number) => (start + i - base) / ms + prior

  // A loud reflection can dominate normalized correlation. Require both a
  // genuine matched-filter peak above the background and a good local fit.
  const floor: number[] = []
  let largest = 0,
    strongestFit = 0
  for (let i = 0; i <= end; i++) {
    const v = Math.abs(corr.raw(i))
    if (i % 43 === 0) floor.push(v)
    largest = Math.max(largest, v)
    strongestFit = Math.max(strongestFit, Math.abs(corr.fit(i, 1e-7)))
  }
  if (!(strongestFit >= 0.43)) return {}
  const threshold = Math.max(0.16 * largest, 8 * percentile(floor))
  const peaks: number[] = []
  // Merge side lobes of the short chirp before selecting the first path.
  const span = Math.ceil(2.5 * ms)
  for (let i = 0; i <= end; i++) {
    if (Math.abs(corr.raw(i)) < threshold || Math.abs(corr.fit(i, 1e-7)) < 0.18) continue
    let peak = i
    for (let j = i + 1; j <= Math.min(end, i + span); j++)
      if (Math.abs(corr.raw(j)) > Math.abs(corr.raw(peak))) peak = j
    peaks.push(peak)
    i = peak + span
  }
  if (!peaks.length) return {}
  let overload = 0
  for (const i of peaks) {
    for (const v of input.subarray(i, i + sweep.length)) {
      overload = Math.abs(v) >= 0.995 ? overload + 1 : 0
      if (overload >= 3) return { clipped: true }
    }
    overload = 0
  }
  const [first] = peaks
  const later = peaks.slice(1).find((i) => Math.abs(corr.raw(i)) > Math.abs(corr.raw(first)))
  return { lag: time(first), later: later == null ? undefined : time(later) }
}

export function measureDelay(samples: Float32Array, prior: number): DelayReport {
  const corr = new Correlation(sweep.length, width + sweep.length)
  const attempts = positions.map((t) => arrival(corr, samples, Math.round(t * SR), prior))
  if (attempts.some((a) => a.clipped)) return { attempts, reason: 'clipped' }
  const lags = attempts.flatMap((a) => (a.lag == null ? [] : [a.lag]))
  if (lags.length !== 3) return { attempts, reason: 'missing' }
  const spread = Math.max(...lags) - Math.min(...lags)
  if (lags.some((d) => Math.round(d) < min || Math.round(d) > max))
    return { attempts, spread, reason: 'outside' }
  if (spread > 8) return { attempts, spread, reason: 'unstable' }
  return { attempts, spread, delay: Math.round(percentile(lags)) || 0 }
}

export function estimate(samples: Float32Array, prior: number) {
  return measureDelay(samples, prior).delay
}
