// RT-SWIPE, Meier & Strahl (CMMR 2025), adapted for the 64 ms microphone
// buffer. See public/NOTICE.txt. Fixed ERB grid and sparse prime-harmonic
// kernels, shared between channels. No state from a previous pitch decision.
import { transform } from './fft.ts'

const steps = 48
const pitch = Float32Array.from({ length: 276 }, (_, i) => 42 * 2 ** (i / steps))
const scores = new Float32Array(pitch.length)

function prepare() {
  const hz = Float32Array.from({ length: 164 }, (_, i) => 229 * (10 ** ((0.4 + 0.2 * i) / 21.4) - 1))
  const primes = new Uint8Array(220).fill(1)
  primes[0] = 0
  for (let i = 2; i * i < primes.length; i++)
    if (primes[i]) for (let j = i * i; j < primes.length; j += i) primes[j] = 0
  const kernels = Array.from(pitch, (f) => {
    const index: number[] = [],
      values: number[] = []
    let sum = 0
    for (let i = 0; i < hz.length; i++) {
      const q = hz[i] / f,
        h = Math.floor(q),
        r = q - h
      const w =
        (primes[h] && r < 0.75 ? (r < 0.25 ? 1 : 0.5) : 0) +
        (primes[h + 1] && r > 0.25 ? (r > 0.75 ? 1 : 0.5) : 0)
      if (!w) continue
      const v = (w * Math.cos(2 * Math.PI * q)) / Math.sqrt(q)
      if (v > 0) sum += v * v
      index.push(i)
      values.push(v)
    }
    return {
      index: Uint8Array.from(index),
      weights: Float32Array.from(values, (v) => v / Math.sqrt(sum || 1)),
    }
  })
  const filters = [1024, 512, 256, 128, 64].map((size) => {
    const bin = Float32Array.from(hz, (f) => (size * f) / 16000)
    const start = 512 - size / 2
    const erb = new Float32Array(hz.length),
      mag = new Float32Array(1 + size / 2)
    const mix = Float32Array.from(pitch, (f) => {
      const width = Math.max(64, Math.min(1024, 128000 / f))
      return Math.max(0, 1 - Math.abs(Math.log2(width / size)))
    })
    let gain = 0
    function apply(i: number) {
      if (!mix[i] || !gain) return
      const { index, weights } = kernels[i]
      let s = 0
      for (let j = 0; j < index.length; j++) s += weights[j] * erb[index[j]]
      scores[i] += s * gain * mix[i]
    }
    function analyze(pcm: Float32Array, full: Float32Array) {
      const z = size === 1024 ? full : transform(size).forward(pcm, start)
      for (let k = 0; k < mag.length; k++) mag[k] = Math.sqrt(z[2 * k] ** 2 + z[2 * k + 1] ** 2)
      let sum = 0
      for (let i = 0; i < bin.length; i++) {
        const k = bin[i] | 0,
          v = mag[k] + (mag[k + 1] - mag[k]) * (bin[i] - k)
        sum += v
        erb[i] = Math.sqrt(v)
      }
      gain = sum ? 1 / Math.sqrt(sum) : 0
    }
    return { analyze, apply }
  })
  return (pcm: Float32Array, full: Float32Array) => {
    scores.fill(0)
    for (const filter of filters) {
      filter.analyze(pcm, full)
      for (let i = 0; i < pitch.length; i += 3) filter.apply(i)
    }
    let peak = 0
    for (let i = 3; i < pitch.length; i += 3) if (scores[i] > scores[peak]) peak = i
    const end = Math.min(pitch.length - 1, peak + 3)
    for (let i = Math.max(0, peak - 3); i <= end; i++) {
      if (i % 3 === 0) continue
      for (const filter of filters) filter.apply(i)
      if (scores[i] > scores[peak]) peak = i
    }
    return peak
  }
}
let filters: ReturnType<typeof prepare> | undefined
const energy = new Float64Array(1025)
// Reuse the inverse FFT when the SWIPE candidate is weak. A different
// waveform period can corroborate a later F0 correction for timbre only.
// It must never replace the pitch, confidence or clarity of a frame.
function alternatePeriod(correlation: Float32Array) {
  let a = 0,
    b = 0,
    at = 0,
    best = 0.7
  let crossed = false
  for (let k = 1; k <= 268; k++) {
    const d = energy[1024] - energy[k] + energy[1024 - k]
    const c = (2 * correlation[k]) / (d || 1)
    if (c <= 0) crossed = true
    if (crossed && k > 16 && b > 0 && b >= a && b > c) {
      const delta = (0.5 * (c - a)) / (2 * b - a - c)
      const peak = b + 0.25 * (c - a) * delta
      if (peak > best) {
        best = peak
        at = k - 1 + delta
      }
    }
    a = b
    b = c
  }
  if (at) return { hz: 16000 / at, clarity: Math.min(1, best) }
}

export function swipe(pcm: Float32Array, full: Float32Array) {
  const peak = (filters ??= prepare())(pcm, full)
  const strength = scores[peak]
  if (strength < 0.12 || !peak || peak === scores.length - 1) return [0, 0] as const
  // Refine the winning spectral candidate locally using waveform periodicity.
  // The ERB spacing is deliberately coarser than the required cents accuracy.
  const lag = 16000 / pitch[peak]
  const radius = Math.max(2, Math.ceil(lag * (lag > 200 ? 0.22 : 0.075)))
  // Linear autocorrelation with zero padding. The denominator includes
  // exactly the overlapping samples at each lag, even during attacks.
  const { time, bins, fft } = transform(2048)
  time.set(pcm)
  time.fill(0, pcm.length)
  fft.realTransform(bins, time)
  for (let i = 0; i <= 2048; i += 2) {
    bins[i] = bins[i] * bins[i] + bins[i + 1] * bins[i + 1]
    bins[i + 1] = 0
  }
  fft.inverse(time, bins)
  for (let i = 0; i < pcm.length; i++) energy[i + 1] = energy[i] + pcm[i] * pcm[i]
  let best = 0,
    at = 0,
    a = 0,
    b = 0,
    c = 0
  for (let k = Math.max(1, Math.round(lag) - radius - 1); k <= Math.round(lag) + radius + 1; k++) {
    const xx = energy[pcm.length] - energy[k] + energy[pcm.length - k]
    a = b
    b = c
    c = (2 * time[k]) / (xx || 1)
    if (b > best && b >= a && b > c) {
      const d = (0.5 * (c - a)) / (2 * b - a - c)
      at = k - 1 + d
      best = b + 0.25 * (c - a) * d
    }
  }
  return [at ? 16000 / at : 0, Math.min(1, best), best <= 0.9 ? alternatePeriod(time) : undefined] as const
}
