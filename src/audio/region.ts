import { at, clamp, SR, type Segment, type Track } from './core.ts'
import { spectrum, transform } from './fft.ts'
export type RegionSetting = { n: number; low: number; high: number; partial: number; gate: number }
export function measureRegion(track: Track, [from, to]: Segment, cfg: RegionSetting) {
  const { n, gate, low, high } = cfg
  const energy = new Float64Array(n / 2)
  const points: { t: number; f0: number; harmonics: number[]; band: number }[] = []
  const step = Math.max(0.02, (to - from) / 480)
  for (let t = from; t < to; t += step) {
    const ref = at(track.frames, t),
      mid = Math.round((t - track.start) * SR)
    if (mid < 0 || mid >= track.samples.length || !ref || ref.level < gate) continue
    const bins = spectrum(track.samples, mid, n)
    const f0 = ref.harmonic || (ref.confidence ?? 1) < 0.5 ? 0 : ref.hz
    let power = 0
    for (let j = 0; j < bins.length; j++) {
      const p = 10 ** (bins[j] / 10)
      energy[j] += p
      if ((j * SR) / n >= low && (j * SR) / n <= high) power += p
    }
    const harmonics = f0
      ? Array.from({ length: 16 }, (_, i) => {
          const bin = Math.round((f0 * (i + 1) * n) / SR)
          if (bin >= bins.length || !bin) return NaN
          let db = -140
          const margin = Math.max(1, Math.round(Math.min(0.02 * bin, (0.24 * f0 * n) / SR)))
          for (let j = Math.max(1, bin - margin); j <= Math.min(bins.length - 1, bin + margin); j++)
            db = Math.max(db, bins[j])
          return db
        })
      : []
    points.push({ t, f0, harmonics, band: 10 * Math.log10(1e-14 + power / 3) })
  }
  const levels = Array.from(energy, (v) => (points.length ? 10 * Math.log10(v / points.length) : NaN))
  return { points, levels, step }
}
export function isolate(track: Track, [from, to]: Segment, cfg: RegionSetting, follow: boolean) {
  const n = cfg.n,
    fft = transform(n),
    hop = n / 4
  const len = Math.round((to - from) * SR)
  if (!(len > 0 && len <= SR * 45)) throw Error('필터로 들을 구간을 45초 이내로 선택하세요.')
  const samples = new Float32Array(len)
  let active = 0
  for (let pos = -n / 2; pos < len + n / 2; pos += hop) {
    const t = from + pos / SR
    const f = at(track.frames, t)
    if (follow && (!f?.hz || f.harmonic || (f.confidence ?? 1) < 0.5 || f.level < cfg.gate)) continue
    const center = follow ? cfg.partial * f!.hz : 0
    const half = follow ? Math.min(f!.hz * 0.36, Math.max(35, (2 * SR) / n)) : 0
    const low = follow ? center - half : cfg.low,
      high = follow ? center + half : cfg.high
    const bins = fft.forward(track.samples, Math.round((t - track.start) * SR) - n / 2)
    const transition = follow ? half / 2 : 80
    for (let j = 0; j <= n / 2; j++) {
      const hz = (j * SR) / n
      const u = clamp(Math.min(hz - low, high - hz) / transition + 1, 0, 1)
      const gain = 0.5 - 0.5 * Math.cos(Math.PI * u)
      bins[j * 2] *= gain
      bins[j * 2 + 1] *= gain
    }
    const x = fft.synthesize()
    for (let i = 0; i < n; i++) {
      const k = pos + i - n / 2
      if (k >= 0 && k < samples.length) samples[k] += x[i]
    }
    active++
  }
  if (!active || !samples.some((x) => Math.abs(x) > 1e-6))
    throw Error('선택한 대역에 분석할 소리가 없습니다.')
  for (let i = 0; i < len; i++) samples[i] *= Math.min(1, i / 220, (len - i) / 220)
  return samples
}
