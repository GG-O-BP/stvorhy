import { SR, clamp } from './core.ts'
import { transform } from './fft.ts'

// PQ-STFT settings of the M0TET transcriber bundled with VESPA.
// Reference implementations and checkpoint revisions are in docs/ensemble-models.md.
export const hop = 256,
  voices = 5,
  bins = 360,
  fftSize = 2048,
  frequencies = 1025
const hz = Float32Array.from({ length: bins }, (_, i) => 32.7 * 2 ** (i / 60))
const pi = Math.PI
function mirrored(x: Float32Array, pad: number) {
  const out = new Float32Array(x.length + 2 * pad)
  out.set(x, pad)
  for (let i = 1; i <= pad; i++) {
    out[pad - i] = x[i] ?? 0
    out[pad + x.length - 1 + i] = x[x.length - 1 - i] ?? 0
  }
  return out
}
export function multiScale(input: Float32Array) {
  const length = Math.floor(input.length / hop) + 1
  const features = new Float32Array(length * bins * 4)
  for (const [si, size] of [4096, 16384].entries()) {
    const fft = transform(size),
      x = mirrored(input, size / 2)
    const indices = Array.from(hz, (h) => 2 * Math.round((h * size) / SR))
    const phase = new Float64Array(bins)
    for (let t = 0; t < length; t++) {
      const z = fft.forward(x, t * hop)
      const offset = (si * 2 * length + t) * bins
      for (let k = 0; k < bins; k++) {
        const r = z[indices[k]],
          j = z[indices[k] + 1],
          a = Math.atan2(j, r)
        const d = (a - phase[k]) / pi
        features[offset + k] = Math.log1p(Math.hypot(r, j))
        features[offset + length * bins + k] = t ? d - 2 * Math.floor((d + 1) / 2) : 0
        phase[k] = a
      }
    }
  }
  return features
}
// Max-plus Viterbi. Sliding maxima on the two sides of the current bin
// give the exact bounded linear transition cost in O(T * V * K).
export function contours(logits: Float32Array, prob: Float32Array) {
  const len = prob.length / voices
  const out = new Float32Array(len * voices)
  for (let v = 0; v < voices; v++) {
    let prior = new Float64Array(bins),
      row = new Float64Array(bins)
    const trace = new Int16Array(len * bins),
      active = new Uint8Array(len),
      queue = new Int16Array(bins)
    let peak = 0
    for (let t = 0; t < len; t++) {
      const offset = (t * voices + v) * (bins + 1)
      let p = 0
      for (let j = 1; j <= bins; j++) if (logits[offset + j] > logits[offset + p]) p = j
      active[t] = Number(prob[t * voices + v] > 0.5 && p !== bins)
      row.fill(prior[peak] - 6)
      trace.fill(peak, t * bins, (t + 1) * bins)
      for (const dir of [1, -1]) {
        let a = 0,
          b = 0
        for (let n = 0; n < bins; n++) {
          const j = dir === 1 ? n : bins - 1 - n
          if (b > a && Math.abs(queue[a] - j) > 25) a++
          while (b > a && prior[queue[b - 1]] - Math.abs(j - queue[b - 1]) * 0.15 < prior[j]) b--
          queue[b++] = j
          const i = queue[a],
            value = prior[i] - Math.abs(j - i) * 0.15
          if (value > row[j]) {
            trace[t * bins + j] = i
            row[j] = value
          }
        }
      }
      peak = 0
      for (let j = 0; j < bins; j++) {
        if (active[t]) row[j] += logits[offset + j]
        if (row[j] > row[peak]) peak = j
      }
      const swap = prior
      prior = row
      row = swap
    }
    for (let t = len - 1; t >= 0; t--) {
      if (active[t]) out[v * len + t] = hz[peak]
      peak = trace[t * bins + peak]
    }
  }
  return out
}
export function harmonicMask(pitch: Float32Array) {
  const prior = new Float32Array(pitch.length * frequencies)
  const scale = fftSize / SR
  for (let i = 0; i < pitch.length; i++) {
    const h = pitch[i]
    if (!h) continue
    const offset = i * frequencies
    for (let j = 1; j <= 20; j++) {
      const center = j * h * scale,
        sigma = Math.max(30 * scale, center * 0.03)
      for (
        let k = Math.max(0, Math.floor(center - 8 * sigma));
        k <= Math.min(frequencies - 1, Math.ceil(center + 8 * sigma));
        k++
      )
        prior[offset + k] += Math.exp(-0.5 * ((k - center) / sigma) ** 2)
    }
  }
  return prior
}
export function resynthesize(input: Float32Array, masks: Float32Array) {
  const len = Math.floor(input.length / hop) + 1
  const fft = transform(fftSize),
    x = mirrored(input, fftSize / 2)
  const norm = new Float32Array(input.length)
  const output = Array.from({ length: voices }, () => new Float32Array(input.length))
  const wave = new Float32Array(frequencies * 2)
  for (let t = 0; t < len; t++) {
    wave.set(fft.forward(x, t * hop).subarray(0, wave.length))
    const start = t * hop - fftSize / 2
    const lo = Math.max(0, -start),
      hi = Math.min(fftSize, input.length - start)
    for (let i = lo; i < hi; i++) norm[start + i] += fft.window[i] ** 2
    for (let v = 0; v < voices; v++) {
      const off = (v * len + t) * frequencies
      for (let j = 0; j < frequencies; j++) {
        fft.bins[2 * j] = wave[2 * j] * masks[off + j]
        fft.bins[2 * j + 1] = wave[2 * j + 1] * masks[off + j]
      }
      const frame = fft.synthesize()
      for (let i = lo; i < hi; i++) output[v][start + i] += frame[i] * 1.5
    }
  }
  for (const x of output) for (let i = 0; i < x.length; i++) x[i] /= Math.max(1e-8, norm[i])
  return output
}
function unit(vec: Float32Array) {
  const length = Math.hypot(...vec)
  return vec.map((x) => x / (length || 1))
}
export function identities(timbre: Float32Array, prob: Float32Array) {
  const dim = timbre.length / prob.length
  return Array.from({ length: voices }, (_, v) => {
    const vector = new Float32Array(dim)
    for (let i = v; i < prob.length; i += voices) {
      for (let j = 0; j < dim; j++) vector[j] += timbre[i * dim + j] * Math.max(0.001, prob[i])
    }
    return unit(vector)
  })
}
// Five voices have 120 possible assignments. Enumerate all to avoid forcing
// any fixed soprano/alto/tenor identity when the harmonies cross.
export function link(previous: Float32Array[] | undefined, current: Float32Array[]) {
  let order = Array.from({ length: voices }, (_, i) => i),
    best = -Infinity
  if (previous) {
    const cost = previous.map((a) => current.map((b) => a.reduce((sum, x, i) => sum + x * b[i], 0)))
    const search = (path: number[], score: number) => {
      if (path.length === voices) {
        if (score > best) {
          order = path
          best = score
        }
        return
      }
      for (let i = 0; i < voices; i++)
        if (!path.includes(i)) search([...path, i], score + cost[path.length][i])
    }
    search([], 0)
  }
  const identity = order.map((k, i) => unit(current[k].map((x, j) => x + (previous?.[i][j] ?? 0))))
  return { order, identity }
}
export function createTracks(
  perf: Float32Array[],
  pitch: Float32Array[],
  confidence: Float32Array[],
  start: number,
) {
  return perf.flatMap((samples, v) => {
    const times = pitch[v],
      active = times.reduce((a, x) => a + Number(x > 0), 0)
    if (active < Math.max(6, times.length * 0.02)) return []
    const frames = Array.from(times, (hz, i) => {
      let peak = 0,
        power = 0
      for (let j = 0; j < hop; j++) {
        const x = samples[i * hop + j] ?? 0
        peak = Math.max(peak, Math.abs(x))
        power += x * x
      }
      return {
        t: start + (i * hop) / SR,
        hz,
        confidence: clamp(confidence[v][i], 0, 1),
        level: 10 * Math.log10(power / hop + 1e-12),
        peak: 20 * Math.log10(peak + 1e-6),
        clarity: 0,
        air: 0,
        center: 0,
        ring: 0,
      }
    })
    return [{ samples, frames, start }]
  })
}
