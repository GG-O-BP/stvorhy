import { percentile } from '../analysis.ts'
import { SR, clamp } from '../../audio/core.ts'
import { spectrum, transform } from '../../audio/fft.ts'
export type RoomSample = { tone: Float32Array; quiet: Float32Array }
export const centers = [125, 250, 500, 1000, 2000, 4000, 8000]
export function levels(samples: Float32Array) {
  const n = 4096
  // A reference is a sustained sound. Isolated discontinuities when the
  // microphone starts or stops must not turn into broadband room EQ.
  const windows = centers.map((): number[] => [])
  for (let i = n / 2; i < samples.length - n / 2; i += n / 2) {
    const bins = spectrum(samples, i, n)
    centers.forEach((f, j) => {
      const a = Math.round(((f / Math.SQRT2) * n) / SR),
        b = Math.round((f * Math.SQRT2 * n) / SR)
      let energy = 0
      for (let k = a; k < b; k++) energy += 10 ** (bins[k] / 10)
      windows[j].push(energy)
    })
  }
  const out = windows.map((row) => (row.length ? percentile(row) : 0))
  const db = out.map((x) => 10 * Math.log10(1e-14 + x))
  const total = 10 * Math.log10(1e-14 + out.reduce((a, b) => a + b, 0))
  return { db, total }
}
export function roomDifference(a: RoomSample, b: RoomSample, threshold = 4) {
  const old = levels(a.tone),
    next = levels(b.tone),
    floor = levels(a.quiet),
    after = levels(b.quiet)
  const bands = centers.map((hz, i) => {
    const noise = after.db[i] - floor.db[i]
    const delta = next.db[i] - next.total - (old.db[i] - old.total)
    const clear = old.db[i] > Math.max(-77, floor.db[i] + 6) && next.db[i] > Math.max(-77, after.db[i] + 6)
    const audible = Math.abs(delta) >= threshold && clear
    const noiseChange = Math.max(floor.db[i], after.db[i]) > -88 && Math.abs(noise) >= threshold
    return { hz, delta, noise, clear, audible, noiseChange }
  })
  return { bands, level: next.total - old.total, noise: after.total - floor.total }
}
// Analysis always receives the original buffer. This separate overlap-add
// render only feeds a local audition. Gains are smoothed between band centers.
function audition(samples: Float32Array, gain: (hz: number) => number, n = 4096) {
  const fft = transform(n)
  const result = new Float32Array(samples.length)
  const gains = Float32Array.from({ length: n / 2 + 1 }, (_, i) => gain((i * SR) / n))
  for (let k = (-3 * n) / 4; k < samples.length; k += n / 4) {
    const buf = fft.forward(samples, k)
    for (let i = 0; i <= n / 2; i++) {
      buf[2 * i] *= gains[i]
      buf[2 * i + 1] *= gains[i]
    }
    const chunk = fft.synthesize()
    for (let j = Math.max(0, -k); j < Math.min(n, samples.length - k); j++) result[k + j] += chunk[j]
  }
  let peak = 1
  for (const x of result) peak = Math.max(peak, Math.abs(x))
  return result.map((x) => x / peak)
}
export function referenceMonitor(x: Float32Array, diff: ReturnType<typeof roomDifference>) {
  const amps = diff.bands.map((b) => (b.audible ? clamp(-b.delta, -6, 6) : 0))
  return audition(x, (f) => {
    const pos = Math.log2(Math.max(f, 1) / centers[0]),
      k = Math.floor(pos),
      a = pos - k
    return 10 ** (((amps[k] ?? 0) * (1 - a) + (amps[k + 1] ?? 0) * a) / 20)
  })
}
export function narrowAudition(x: Float32Array, hz: number) {
  const w = clamp(hz * 0.012, 12, 55)
  return audition(x, (f) => Math.exp(-0.5 * ((f - hz) / w) ** 2), 8192)
}
export function stablePeaks(samples: Float32Array) {
  const n = 8192,
    count = Math.min(Math.floor(samples.length / (n / 2)) - 1, 60)
  if (count < 4) return []
  const rows: { hz: number; db: number; hit: number; best: number }[] = []
  for (let k = 0; k < count; k++) {
    const bins = spectrum(samples, ((k + 1) * n) / 2, n)
    for (let j = 7; j < Math.min(bins.length - 7, Math.round((12000 * n) / SR)); j++) {
      const peak = bins[j]
      if (
        peak < -82 ||
        peak < bins[j - 1] ||
        peak <= bins[j + 1] ||
        peak < Math.max(bins[j - 4], bins[j + 4]) + 12
      )
        continue
      const pos =
        j + clamp((0.5 * (bins[j - 1] - bins[j + 1])) / (bins[j - 1] + bins[j + 1] - 2 * peak), -0.5, 0.5)
      const hz = (pos * SR) / n
      const match = rows.find((v) => Math.abs(v.hz - hz) < (SR / n) * 0.8 && v.hit !== k)
      if (match) {
        match.hz += (hz - match.hz) / (match.best + 1)
        match.db += (peak - match.db) / (match.best + 1)
        match.hit = k
        match.best++
      } else if (rows.length < 2000) rows.push({ hz, db: peak, hit: k, best: 1 })
    }
  }
  return rows
    .filter((x) => x.best / count >= 0.7)
    .sort((a, b) => b.db - a.db)
    .slice(0, 40)
}
export function remaining(quiet: Float32Array, voice: Float32Array) {
  const a = stablePeaks(quiet),
    b = stablePeaks(voice)
  return a
    .flatMap((x) => {
      const y = b.find((z) => Math.abs(z.hz - x.hz) < SR / 8192)
      return y ? [{ hz: (x.hz + y.hz) / 2, db: x.db, sung: y.db }] : []
    })
    .slice(0, 10)
}
