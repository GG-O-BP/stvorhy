import { rms, type Frame } from './core.ts'
import { PitchDetector } from 'pitchy'
import { transform } from './fft.ts'
const detector = PitchDetector.forFloat32Array(1024)
const window16 = new Float32Array(1024)
const power = new Float32Array(512)
const binHz = 16000 / window16.length
const inRange = (hz: number) => hz >= 46.875 && hz <= 2093.75

// One per input stream. A weak candidate can support the next frame, but is
// never copied into a gap or shared between recordings.
export class PitchState {
  candidate = 0
  time = -Infinity
}

function harmonicPitch(total: number, previous: number) {
  // Interpolate peaks on the log power spectrum. Include sub-47 Hz energy
  // in the denominator so rumble cannot inflate the harmonic scores.
  const peaks = []
  for (let i = 3; i <= 384; i++) {
    const p = power[i]
    if (p < total * 0.008 || p <= power[i - 1] || p <= power[i + 1]) continue
    const l = Math.log(power[i - 1] + 1e-15),
      r = Math.log(power[i + 1] + 1e-15)
    const hz = binHz * (i + (0.5 * (l - r)) / (l + r - 2 * Math.log(p)))
    peaks.push({ hz, share: p / total })
  }
  // A strong partial can be H2, H3, etc. Score distinct harmonics, allowing
  // a missing fundamental but never accepting a single noisy resonance.
  let best = 0,
    pitch = 0,
    strong = false
  for (const anchor of peaks) {
    if (anchor.share < 0.025) continue
    for (let n = 1; n <= 8; n++) {
      const hz = anchor.hz / n
      if (!inRange(hz)) continue
      const linked = Math.abs(hz - previous) < hz * 0.05
      let score = 0,
        energy = 0,
        sum = 0,
        count = 0,
        first = 0,
        last = 0
      for (const peak of peaks) {
        const h = Math.round(peak.hz / hz)
        if (h <= last || h > 10) continue
        const tolerance = Math.min(0.21 * hz, Math.max(0.8 * binHz, peak.hz * 0.023))
        const delta = Math.abs(peak.hz - h * hz) / tolerance
        if (delta >= 1) continue
        first ||= h
        last = h
        count++
        const weight = Math.sqrt(peak.share / h) * (1 - delta * delta)
        score += weight
        energy += peak.share
        sum += (weight * peak.hz) / h
      }
      if (count < 2 || first > 4 || last * hz < 155 || energy < (linked ? 0.12 : 0.18)) continue
      if (count === 2 && first > 1 && !linked && (last > 3 || energy < 0.25)) continue
      const rank = score * (linked ? 1.35 : 1)
      if (rank > best) {
        best = rank
        pitch = sum / score
        strong = count >= 3 && energy > 0.26
      }
    }
  }
  if (!inRange(pitch)) return
  // Check waveform repetition at this specific period. Pitchy's clarity
  // may describe a completely different, out-of-range lag.
  const lag = Math.round(16000 / pitch)
  let cross = 0,
    energy = 0
  for (let i = lag; i < window16.length; i++) {
    const a = window16[i],
      b = window16[i - lag]
    cross += 2 * a * b
    energy += a * a + b * b
  }
  const clarity = cross / (energy || 1)
  const stable = Math.abs(pitch - previous) < 0.05 * pitch
  if (clarity < (stable ? 0.16 : 0.24)) return
  return { pitch, clarity, accept: stable || (strong && clarity > 0.42) }
}

// Area resampling to 16 kHz. Use the original PCM (before resampling) for dBFS.
export function sample16(wave: Float32Array, rate: number, mid: number, out: Float32Array) {
  const r = rate / 16000
  let start = mid - (r * out.length) / 2
  for (let i = 0; i < out.length; i++) {
    const end = start + r
    let total = 0
    for (let j = Math.floor(start); j < end; j++)
      total += (wave[j] ?? 0) * (Math.min(j + 1, end) - Math.max(j, start))
    out[i] = total / r
    start = end
  }
  return out
}
export function frame(
  wave: Float32Array,
  rate: number,
  mid: number,
  t: number,
  gate: number,
  state?: PitchState,
): Frame {
  const half = rate * 0.025
  const meter = rms(wave.subarray(Math.max(0, mid - half), mid + half))
  const base = { t, ...meter, clarity: 0, ring: 0, air: 0, center: 0, hz: 0 }
  const previous = state && t > state.time && t - state.time < 0.06 ? state.candidate : 0
  if (state) {
    state.time = t
    state.candidate = 0
  }
  if (meter.level < gate) return base
  sample16(wave, rate, mid, window16)
  const [pitch, clarity] = detector.findPitch(window16, 16000)
  const hz = clarity >= 0.8 && inRange(pitch) ? pitch : 0
  const bins = transform(1024).forward(window16, 0)
  let total = 1e-12,
    ring = 0,
    air = 0,
    center = 0
  for (let i = 0; i < power.length; i++) {
    const p = (power[i] = bins[2 * i] ** 2 + bins[2 * i + 1] ** 2)
    if (i < 3) continue
    total += p
    center += i * p
    if (i >= 256) air += p
    else if (i >= 128) ring += p
  }
  // Require headroom above the noise gate for the less periodic path.
  const fallback =
    !hz && meter.level >= Math.min(gate + 15, -40)
      ? harmonicPitch(total + power[0] / 2 + power[1] + power[2], previous)
      : undefined
  if (state) state.candidate = hz || fallback?.pitch || 0
  return {
    ...base,
    hz: fallback?.accept ? fallback.pitch : hz,
    harmonic: fallback?.accept,
    clarity: fallback?.accept ? fallback.clarity : clarity,
    ring: ring / total,
    air: air / total,
    center: (center * 16000) / (1024 * total),
  }
}
export function refine(f: Frame, pitch: number, confidence: number) {
  f.confidence = confidence
  const difference = Math.abs(1200 * Math.log2(f.hz / pitch))
  if (!inRange(pitch) || !(confidence >= 0.5)) {
    // A low voicing score alone is inconclusive on a distorted voice.
    // Keep only a measured harmonic estimate with independent support.
    const agrees = inRange(pitch) && confidence >= 0.25 && difference < 100
    const supported = f.ai ? f.ai.rough > 0.7 && (agrees || f.clarity >= 0.35) : agrees
    if (f.harmonic && supported) return
    f.hz = 0
  } else if (f.harmonic || f.clarity < 0.91 || !f.hz || difference > 35) {
    f.hz = pitch
  }
  f.harmonic = false
}
