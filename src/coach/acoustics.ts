import { SR, clamp, step, type Frame, type Segment, type Track } from '../audio/core.ts'
import { voiced, modulation, selectedFrames, percentile } from './analysis.ts'

export type Source = { pitch: number; vibrato: number; width: number; tilt: number; f1: number; f2: number }
export const source: Source = { pitch: 160, vibrato: 5.5, width: 18, tilt: 10, f1: 700, f2: 1150 }
// Two explicit spectral peaks and a fixed upper resonance. Track harmonic
// frequency through modulation and interpolate amplitude in short blocks.
export function spectrum(p: Source, hz = p.pitch) {
  const peak = (f: number, x: number, b: number) => 1 / Math.hypot(1, (2 * (f - x)) / b)
  return Array.from({ length: Math.min(72, Math.floor(9000 / hz)) }, (_, i) => {
    const f = (i + 1) * hz
    const form = 0.06 + peak(f, p.f1, 90) + 0.7 * peak(f, p.f2, 120) + 0.3 * peak(f, 3020, 250)
    return form * 10 ** ((-p.tilt * Math.log2(i + 1)) / 20)
  })
}
export function synth(p: Source) {
  const out = new Float32Array(Math.round(1.9 * SR)),
    stride = 100
  let phase = 0,
    power = 0,
    peak = 0
  const fund = (i: number) => p.pitch * 2 ** ((p.width * Math.sin((2 * Math.PI * p.vibrato * i) / SR)) / 1200)
  let start = spectrum(p)
  for (let i = 0; i < out.length; i += stride) {
    const end = spectrum(p, fund(i + stride))
    for (let j = 0; j < stride && i + j < out.length; j++) {
      const n = i + j
      phase = (phase + (2 * Math.PI * fund(n)) / SR) % (Math.PI * 2)
      const twice = 2 * Math.cos(phase)
      let prev = 0,
        curr = Math.sin(phase),
        sample = 0
      for (let h = 0; h < Math.max(start.length, end.length); h++) {
        sample += curr * ((start[h] ?? 0) * (1 - j / stride) + (end[h] ?? 0) * (j / stride))
        const next = twice * curr - prev
        prev = curr
        curr = next
      }
      const value =
        sample * Math.sin(Math.PI * 0.5 * clamp(Math.min(n, out.length - 1 - n) / (0.07 * SR), 0, 1)) ** 2
      out[n] = value
      peak = Math.max(peak, Math.abs(value))
      power += value * value
    }
    start = end
  }
  const gain = Math.min(0.82 / peak, 0.125 / Math.sqrt(power / out.length))
  for (let i = 0; i < out.length; i++) out[i] *= gain
  return out
}
export type Speech = { hz: Segment; level: Segment }
export const startingSpeech: Speech = { hz: [115, 215], level: [-42, -18] }
export function validSpeech(p: Speech) {
  const ok = (x: Segment, a: number, z: number) =>
    Array.isArray(x) && x.length === 2 && x.every(Number.isFinite) && x[0] >= a && x[1] > x[0] && x[1] <= z
  return ok(p.hz, 50, 1200) && ok(p.level, -60, 0)
}
export const inside = (n: number, [a, z]: Segment) => n >= a && n <= z
export function speechStats(frames: Frame[], range: Segment, goals: Speech) {
  const observed = selectedFrames(frames, range)
  const values = observed.filter((f) => voiced(f) && Number.isFinite(f.level))
  if (!values.length) return []
  const clipped = observed.filter((f) => f.peak >= -0.2).length >= Math.max(2, observed.length * 0.02)
  return (['hz', 'level'] as const).map((key) => {
    let min = Infinity,
      max = -Infinity,
      total = 0,
      n = 0
    for (const f of values) {
      const v = f[key]
      min = Math.min(min, v)
      max = Math.max(max, v)
      total += v
      n += +inside(v, goals[key])
    }
    const row = values.map((v) => v[key])
    return {
      min,
      max,
      mean: total / values.length,
      fraction: n / values.length,
      count: values.length,
      observed: observed.length,
      median: percentile(row),
      lower: percentile(row, 0.1),
      upper: percentile(row, 0.9),
      reason: clipped ? '입력 과다' : values.length < 5 ? '유성음 부족' : undefined,
    }
  })
}

export type Gesture = { name: string; from: number; end: number; value: string }
export function contour(w: Frame[]): Gesture | undefined {
  if (w.length === 13) return contourAt(w, 0)
}
function contourAt(frames: Frame[], from: number): Gesture | undefined {
  const start = frames[from],
    last = frames[from + 12]
  if (!voiced(start) || last.t - start.t > 0.235 || last.t - start.t < 0.16) return
  let at = 0,
    z = 0,
    change = 0,
    tail = 0
  for (let j = 1; j <= 12; j++) {
    const frame = frames[from + j]
    if (!voiced(frame)) return
    const next = 1200 * Math.log2(frame.hz / start.hz)
    const delta = Math.abs(next - z)
    if (delta > 96) return
    change += delta
    if (j > 9) tail += delta
    if (j === 6) at = next
    z = next
  }
  if (
    Math.abs(at) > 64 &&
    Math.abs(at) < 260 &&
    Math.abs(z) < Math.abs(at) * 0.44 &&
    change < Math.abs(at) * 2.85
  )
    return {
      name: at > 0 ? '위로 굴림' : '아래로 굴림',
      from: start.t,
      end: last.t,
      value: Math.round(Math.abs(at)) + ' ct',
    }
  if (
    Math.abs(z) >= 88 &&
    Math.abs(z) < 390 &&
    change < Math.abs(z) * 1.24 &&
    Math.abs(at) > 0.18 * Math.abs(z) &&
    tail < 0.15 * Math.abs(z)
  )
    return {
      name: z > 0 ? '올려 붙임' : '내려 붙임',
      from: start.t,
      end: last.t,
      value: Math.round(z) + ' ct',
    }
}
export function gestures(frames: Frame[], range: Segment) {
  const events: Gesture[] = []
  const group = selectedFrames(frames, range)
  for (let i = 0; i < group.length - 12;) {
    const vib =
      (i % 4 === 0 || i === group.length - 45) && i + 45 <= group.length
        ? modulation(group, i, i + 45)
        : undefined
    if (vib) {
      const last = events.at(-1)
      if (last?.name === '주기 진동' && last.end >= vib.onset - 0.1) last.end = group[i + 44].t
      else
        events.push({
          name: '주기 진동',
          from: vib.onset,
          end: group[i + 44].t,
          value: vib.rate.toFixed(1) + ' Hz · ' + Math.round(vib.width) + ' ct',
        })
      if (i === group.length - 45) break
      i = Math.min(i + 20, group.length - 45)
      continue
    }
    const m = contourAt(group, i)
    if (m && m.from >= (events.at(-1)?.end ?? -1)) {
      events.push(m)
      i += 13
    } else i++
  }
  return events.filter(
    (g, i) =>
      g.name === '주기 진동' || events[i + 1]?.name !== '주기 진동' || events[i + 1].from > g.end + step,
  )
}

// Look for repeated, distinctive delayed copies. Periodic notes can
// correlate strongly at *many* delays, so require an isolated peak.
export function leakage(track: Track, reference: Float32Array, offset: number) {
  const length = track.samples.length,
    stride = 8,
    window = 2560,
    max = 8192
  if (length < SR * 0.65 || reference.length < SR * 0.65) return
  const shift = Math.round((track.start - offset) * SR)
  const low = Math.max(window, 1 - shift),
    hi = Math.min(length - max - window, reference.length - shift - window)
  if (hi - low < SR * 0.25) return
  const matches: { lag: number; quality: number }[] = []
  for (let j = 0; j < 7; j++) {
    const at = low + Math.floor(((hi - low) * j) / 6)
    const voice = track.samples
    const sample = (s: Float32Array, i: number) => s[i] - 0.8 * s[i - 1]
    const raw = at + shift
    let xx = 0
    const x = new Float32Array(window / stride)
    for (let n = 0; n < window; n += stride) {
      const v = sample(reference, raw + n)
      x[n / stride] = v
      xx += v * v
    }
    if (xx < 0.00001) continue
    function quality(lag: number) {
      let yy = 0,
        xy = 0
      for (let n = 0; n < window; n += stride) {
        const v = sample(voice, at + lag + n)
        xy += v * x[n / stride]
        yy += v * v
      }
      return yy < 0.00001 ? 0 : Math.abs(xy) / Math.sqrt(yy * xx)
    }
    let lag = 0,
      best = 0
    const candidates = []
    for (let k = -2048; k <= max; k += stride) {
      const q = quality(k)
      candidates.push(q)
      if (q > best) {
        lag = k
        best = q
      }
    }
    if (best < 0.43) continue
    const center = lag
    for (let k = center - 7; k <= center + 7 && k <= max; k++)
      if (quality(k) > best) {
        lag = k
        best = quality(k)
      }
    if (best < 0.65 || candidates.some((v, k) => Math.abs(k * stride - 2048 - lag) > 100 && v > best * 0.86))
      continue
    matches.push({ lag, quality: best })
  }
  for (const v of matches) {
    const cluster = matches.filter((x) => Math.abs(x.lag - v.lag) < 44)
    if (cluster.length >= 3) return { ms: Math.round((1000 * v.lag) / SR), count: cluster.length }
  }
}
