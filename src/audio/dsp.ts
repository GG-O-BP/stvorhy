import { rms, type AI, type Frame } from './core.ts'
import { swipe } from './swipe.ts'
import { resonanceEnergy, resonanceProfile, resonances, type ResonanceHistory } from './resonance.ts'
import { transform } from './fft.ts'
const window16 = new Float32Array(1024)
const power = new Float32Array(512)
const binHz = 16000 / window16.length
const inRange = (hz: number) => hz >= 46.875 && hz <= 2093.75

// One per input stream. A weak candidate can support the next frame, but is
// never copied into a gap or shared between recordings.
export class PitchState {
  candidate = 0
  resonance?: ResonanceHistory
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
  // Check waveform repetition at this specific period. The spectral candidate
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
  sample16From(wave, rate, mid - ((rate / 16000) * out.length) / 2, out)
  return out
}

// Pass the returned fractional position to the next chunk. Recomputing it
// from a frame index would round differently on long 44.1 kHz inputs.
export function sample16From(wave: Float32Array, rate: number, start: number, out: Float32Array) {
  const r = rate / 16000
  for (let i = 0; i < out.length; i++) {
    const end = start + r
    let total = 0
    let j = Math.floor(start)
    // In a complete interval only the two ends can have fractional weights.
    // Keep accumulating in sample order, with the original fractional phase.
    if (j >= 0 && end <= wave.length && end >= j + 1) {
      total += wave[j] * (j + 1 - start)
      j++
      while (j + 1 <= end) total += wave[j++]
      if (j < end) total += wave[j] * (end - j)
    } else {
      for (; j < end; j++) total += (wave[j] ?? 0) * (Math.min(j + 1, end) - Math.max(j, start))
    }
    out[i] = total / r
    start = end
  }
  return start
}

// Recheck an ambiguous long-window lag at the analysis instant. An equal
// number of sample pairs on either side of the center for every trial lag
// avoids the high correlations at nearly empty tails of a full NSDF.
const scores = new Float64Array(202)
const halfPairs = 112
// Score at a fractional lag. At high pitches even half a sample can be a
// large shift for the upper partials, favouring a multiple of the period.
const smooth = new Float32Array(1024)
function fractionalClarity(lag: number) {
  const pos = Math.floor(lag),
    u = lag - pos
  const a = (-u * (1 - u) * (2 - u)) / 6,
    b = ((1 + u) * (1 - u) * (2 - u)) / 2,
    c = ((1 + u) * u * (2 - u)) / 2,
    d = (-(1 + u) * u * (1 - u)) / 6
  const start = 512 - halfPairs - (pos >> 1)
  let cross = 0,
    energy = 0
  for (let j = start; j < start + 2 * halfPairs; j++) {
    const i = j + pos
    const x = smooth[j],
      y = a * smooth[i - 1] + b * smooth[i] + c * smooth[i + 1] + d * smooth[i + 2]
    cross += x * y
    energy += x * x + y * y
  }
  return (2 * cross) / (energy || 1)
}
// Confirm both a fundamental peak and a harmonic spectrum on the longer
// window. A short local repetition by itself is ambiguous in accompaniment.
function fundamental(hz: number, total: number) {
  const bin = hz / binHz
  const center = Math.round(bin)
  let found = false
  for (let i = center - 1; i <= center + 1; i++)
    if (power[i] > total * 0.004 && power[i] >= power[i - 1] && power[i] >= power[i + 1]) found = true
  if (!found) return false
  let harmonic = 0,
    count = 0
  for (let i = 3; i < power.length; i++) {
    const n = Math.round(i / bin)
    if (n >= 1 && n <= 16 && Math.abs(i - n * bin) < Math.min(bin * 0.28, 1.55 + i * 0.02)) {
      harmonic += power[i]
      if (
        i + 1 < power.length &&
        power[i] > 0.006 * total &&
        power[i] > power[i - 1] &&
        power[i] > power[i + 1]
      )
        count++
    }
  }
  return count >= 2 && harmonic >= total * 0.9
}
function centeredPeriod() {
  for (let i = 256; i < 768; i++)
    smooth[i] =
      window16[i - 2] + 4 * window16[i - 1] + 6 * window16[i] + 4 * window16[i + 1] + window16[i + 2]
  let best = 0,
    first = 0
  for (let lag = 1; lag <= 201; lag++) {
    const start = 512 - halfPairs - (lag >> 1)
    let ab = 0,
      energy = 0
    for (let i = start; i < start + 2 * halfPairs; i++) {
      const a = smooth[i],
        b = smooth[i + lag]
      ab += a * b
      energy += a * a + b * b
    }
    const v = (scores[lag] = (2 * ab) / (energy || 1))
    if (!first && v <= 0) first = lag
    if (first && v > best && lag >= 8) best = v
  }
  if (best < 0.57 || !first) return
  let accepted
  let quality = 0.9
  for (let i = first + 1; i <= 200; i++) {
    const a = scores[i - 1],
      b = scores[i],
      c = scores[i + 1]
    if (b < best * 0.65 || b < a || b <= c) continue
    const offset = (0.5 * (c - a)) / (2 * b - a - c)
    const hz = 16000 / (i + offset)
    const q = fractionalClarity(i + offset)
    if (q >= quality) {
      accepted = inRange(hz) ? { hz, clarity: q } : undefined
      quality = q + 0.035
      if (quality >= 1) break
    }
  }
  return accepted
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
  const elapsed = state ? t - state.time : Infinity
  const previous = state && elapsed > 0 && elapsed < 0.06 ? state.candidate : 0
  const prior = state?.resonance
  if (state) {
    state.time = t
    state.candidate = 0
    state.resonance = undefined
  }
  // Every timestamp gets its own estimate, even before voicing, level and
  // spectral checks. A quiet frame cannot seed the next note's history.
  sample16(wave, rate, mid, window16)
  const peaks = resonances(window16) ?? null
  if (meter.level < gate) return { ...base, resonance: peaks }
  const bins = transform(1024).forward(window16, 0)
  const [pitch, longClarity, alternatePeriod] = swipe(window16, bins)
  const initial = longClarity >= (pitch > 900 ? 0.86 : 0.8) && inRange(pitch) ? pitch : 0
  let total = 1e-12,
    midBand = 0,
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
    else if (i >= 64) midBand += p
  }
  const candidate =
    previous > 0 && !initial && pitch < 2094 && meter.level >= Math.min(gate + 15, -40)
      ? centeredPeriod()
      : undefined
  // Never borrow a frequency from the preceding frame. It can only reject a candidate.
  const short =
    candidate && Math.abs(candidate.hz - previous) < candidate.hz * 0.11 && fundamental(candidate.hz, total)
      ? candidate
      : undefined
  const hz = short?.hz ?? initial
  const clarity = short?.clarity ?? longClarity
  // Require headroom above the noise gate for the less periodic path.
  const fallback =
    !hz && meter.level >= Math.min(gate + 15, -40)
      ? harmonicPitch(total + power[0] / 2 + power[1] + power[2], previous)
      : undefined
  const candidateHz = hz || fallback?.pitch || 0
  if (state) state.candidate = candidateHz
  const periodicity = fallback?.accept ? fallback.clarity : clarity
  const alternate = alternatePeriod && alternatePeriod.clarity > periodicity ? alternatePeriod : undefined
  ring /= total
  air /= total
  const continuous = previous > 0 && Math.abs(candidateHz - previous) <= 0.12 * previous
  const energy =
    peaks && resonanceEnergy(peaks, power, total, ring, air, continuous ? prior : undefined, elapsed)
  if (state && energy) state.resonance = energy
  return {
    ...base,
    hz: fallback?.accept ? fallback.pitch : hz,
    harmonic: fallback?.accept,
    clarity: periodicity,
    alternatePeriod: alternate,
    resonance: (energy && resonanceProfile(energy, ring, air)) ?? peaks,
    midBand: midBand / total,
    ring,
    air,
    center: (center * 16000) / (1024 * total),
  }
}
export type Refinement = Pick<Frame, 't' | 'hz' | 'clarity' | 'harmonic' | 'confidence'> & {
  ai?: Pick<AI, 'rough'>
}

export function refine(f: Refinement, pitch: number, confidence: number) {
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
