import { at, SR, step, midi, type Frame, type Segment, type Track } from '../../audio/core.ts'
import { selectedFrames } from '../analysis.ts'
// Independent normalised square difference, on decimated mono PCM.
// Pick the first strong peak after a zero crossing to avoid period multiples.
export function secondPitch(samples: Float32Array, center: number, gate: number) {
  const hop = 5,
    rate = SR / hop,
    n = 512,
    x = new Float64Array(n)
  let mean = 0,
    energy = 0
  for (let i = 0; i < n; i++) {
    const j = center + hop * (i - n / 2)
    for (let k = 0; k < hop; k++) x[i] += (samples[j + k] ?? 0) / hop
    mean += x[i] / n
  }
  for (let i = 0; i < n; i++) {
    x[i] -= mean
    energy += x[i] * x[i]
  }
  if (energy / n < 10 ** (gate / 10)) return 0
  const corr = new Float64Array(164)
  let best = 0,
    negative = false
  const peaks: number[] = []
  for (let lag = 1; lag < corr.length; lag++) {
    let d = 0,
      m = 0
    for (let i = 0; i < n - lag; i++) {
      const a = x[i],
        b = x[i + lag]
      d += a * b
      m += a * a + b * b
    }
    corr[lag] = (2 * d) / (m || 1)
    if (corr[lag] < 0) negative = true
    const k = lag - 1
    if (negative && k >= 6 && corr[k] > corr[k - 1] && corr[k] >= corr[lag]) {
      peaks.push(k)
      best = Math.max(best, corr[k])
    }
  }
  const k = peaks.find((i) => corr[i] >= Math.max(0.72, best * 0.92))
  if (!k) return 0
  return rate / (k + (0.5 * (corr[k + 1] - corr[k - 1])) / (2 * corr[k] - corr[k - 1] - corr[k + 1] || 1))
}
export async function crossCheck(track: Track, r: Segment, gate: number, signal: AbortSignal) {
  const frames: Frame[] = []
  const base = selectedFrames(track.frames, r)
  for (const f of base) {
    if (frames.length % 48 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
    }
    const hz = secondPitch(track.samples, Math.round((f.t - track.start) * SR), gate)
    frames.push({ ...f, hz, harmonic: false, confidence: Number(!!hz) })
  }
  return frames
}
export function changes(lines: Frame[][], range: Segment) {
  const rows: { range: Segment; values: number[]; kind: 'octave' | 'missing' | 'pitch' | 'boundary' }[] = []
  const ts = new Set<number>()
  for (const line of lines) for (const f of selectedFrames(line, range)) ts.add(Math.round(f.t * 1000))
  for (const ms of Array.from(ts).sort((a, b) => a - b)) {
    const t = ms / 1000
    const frames = lines.map((l) => {
      const f = at(l, t)
      return f && Math.abs(f.t - t) < step * 0.55 ? f : undefined
    })
    const values = frames.map((f) => f?.hz ?? 0),
      p = values.filter(Boolean).map((v) => midi(v))
    const gap = Math.max(...p) - Math.min(...p)
    const kind =
      gap > 10
        ? 'octave'
        : p.length && p.length < lines.length
          ? 'missing'
          : gap > 0.5
            ? 'pitch'
            : new Set(frames.map((f) => f?.boundary)).size > 1
              ? 'boundary'
              : undefined
    if (!kind) continue
    const prev = rows.at(-1)
    if (prev && prev.kind === kind && t - prev.range[1] < step * 0.8) prev.range[1] = t + step
    else rows.push({ range: [t, t + step], values, kind })
  }
  return rows.sort(
    (a, b) =>
      Number(b.kind === 'octave') - Number(a.kind === 'octave') ||
      Number(b.kind === 'boundary') - Number(a.kind === 'boundary'),
  )
}
