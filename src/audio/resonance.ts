// Local estimates for the twang detector, independent of lyrics and vowel labels.
// All scratch space is worker-local. The 40 ms fit is inside the existing 64 ms
// pitch window. No future frames or additional recording buffers are required.
import { transform } from './fft.ts'

const samples = 320
const order = 10
const nfft = 512
const spacing = 8000 / nfft
const signal = new Float64Array(samples + order)
const weights = Float64Array.from(
  { length: samples },
  (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (samples - 1)),
)
const errors = new Float64Array(samples + 2)
const scaled = new Float64Array(samples)
const column = new Float64Array(samples)
const gram = new Float64Array(order * order)
const coefficients = new Float64Array(order)
const first = new Float64Array(3)
const second = new Float64Array(3)

// 31-tap symmetric Hamming-windowed half-band filter. The even sidelobes
// are zero. Decimate to 8 kHz before pre-emphasis and covariance analysis.
const taps = Float64Array.from({ length: 8 }, (_, i) => {
  const k = i * 2 + 1
  return (Math.sin((Math.PI * k) / 2) * (0.54 + 0.46 * Math.cos((Math.PI * k) / 15))) / (Math.PI * k)
})
function prepare(pcm: Float32Array) {
  let last = 0
  for (let i = -1; i < signal.length; i++) {
    const mid = 512 - samples - 2 * order + 2 * i
    let y = 0.5 * pcm[mid]
    for (let j = 0; j < taps.length; j++) {
      const k = 2 * j + 1
      y += taps[j] * (pcm[mid - k] + pcm[mid + k])
    }
    if (i >= 0) signal[i] = y - 0.96 * last
    last = y
  }
}

// Regularized weighted least squares for x[n] + sum(a[j] * x[n-j-1]).
// A second fit limits the influence of large, clustered excitation residuals.
function fit(p: number, scale: number) {
  coefficients.fill(0, p) // peaks() always transforms the full order.
  let window = weights
  if (scale > 0) {
    for (let n = 0; n < samples; n++)
      scaled[n] = weights[n] * (scale / (scale + errors[n] + 2 * errors[n + 1] + errors[n + 2]))
    window = scaled
  }
  // Accumulate in sample order, keeping the active sums in registers.
  // Reuse the weighted column in the normal equations and right-hand side.
  for (let i = 0; i < p; i++) {
    let rhs = 0
    for (let n = 0; n < samples; n++) {
      const v = window[n] * signal[n + order - 1 - i]
      column[n] = v
      rhs -= v * signal[n + order]
    }
    coefficients[i] = rhs
    const row = i * order
    for (let j = 0; j <= i; j += 2) {
      let a = 0,
        b = 0
      for (let n = 0, k = order - 1 - j; n < samples; n++, k++) {
        const v = column[n]
        a += v * signal[k]
        b += v * signal[k - 1]
      }
      gram[row + j] = a
      if (j < i) gram[row + j + 1] = b
    }
  }
  const ridge = gram[0] * 1e-4
  if (!(ridge > 0)) return false
  // In-place Cholesky and forward substitution.
  for (let i = 0; i < p; i++) {
    const row = i * order
    for (let j = 0; j <= i; j++) {
      let v = gram[row + j]
      for (let k = 0; k < j; k++) v -= gram[row + k] * gram[j * order + k]
      gram[row + j] = i === j ? Math.sqrt(v + ridge) : v / gram[j * order + j]
      if (j < i) coefficients[i] -= gram[row + j] * coefficients[j]
    }
    coefficients[i] /= gram[row + i]
  }
  for (let i = p - 1; i >= 0; i--) {
    for (let j = i + 1; j < p; j++) coefficients[i] -= gram[j * order + i] * coefficients[j]
    coefficients[i] /= gram[i * order + i]
  }
  return true
}

// Resonances are minima in the prediction filter's power response.
function peaks(out: Float64Array) {
  const { time, bins, fft } = transform(nfft)
  time.fill(0)
  time[0] = 1
  time.set(coefficients, 1)
  fft.realTransform(bins, time)
  let count = 0,
    a = 0,
    b = 0
  for (let k = 5; k <= 240; k++) {
    const c = bins[2 * k] ** 2 + bins[2 * k + 1] ** 2
    if (b < a && b <= c) {
      const hz = (k - 1 + (0.5 * (a - c)) / (a + c - 2 * b)) * spacing
      if (hz >= 170) {
        out[count++] = hz
        if (count === 3) return true
      }
    }
    a = b
    b = c
  }
  return false
}

export function resonances(pcm: Float32Array) {
  prepare(pcm)
  if (!fit(8, 0) || !peaks(first)) return
  let sum = 0
  for (let i = 0; i < samples; i++) {
    let r = signal[i + order]
    for (let j = 0; j < 8; j++) r += coefficients[j] * signal[i + order - j - 1]
    errors[i + 1] = r * r
    sum += r * r
  }
  if (!fit(order, (8 * sum) / samples) || !peaks(second)) return
  const f1 = second[0],
    f2 = second[1],
    f3 = second[2]
  if (
    f1 > 1350 ||
    f2 < 700 ||
    f2 > 3100 ||
    f3 < 2200 ||
    f3 > 3650 ||
    f2 - f1 < 200 ||
    f3 - f2 < 200 ||
    Math.abs(first[0] - f1) > 140 ||
    Math.abs(first[1] - f2) > 200 ||
    Math.abs(first[2] - f3) > 240
  )
    return
  return { f1: Math.round(f1), f2: Math.round(f2), f3: Math.round(f3) }
}

type Peaks = { f1: number; f2: number; f3: number }
export type TwangResonance = Peaks & { shape?: 'compact' | 'upper' }
export type ResonanceHistory = Peaks & { e1: number; e2: number; e3: number; focus: number }

// Integrate measured power near the three peaks. The original 1024-point
// spectrum at 16 kHz has the same bin spacing as the prediction filter.
function share(power: Float32Array, total: number, hz: number, radius: number) {
  const hi = (hz + radius) / spacing
  let sum = 0
  for (let k = Math.max(3, Math.ceil((hz - radius) / spacing)); k < hi; k++) sum += power[k]
  return sum / total
}

export function resonanceEnergy(
  peaks: Peaks,
  power: Float32Array,
  total: number,
  ring: number,
  air: number,
  previous: ResonanceHistory | undefined,
  elapsed: number,
): ResonanceHistory {
  const { f1, f2, f3 } = peaks
  const radius = Math.min(200, (f2 - f1) / 2, (f3 - f2) / 2)
  let e1 = share(power, total, f1, radius)
  let e2 = share(power, total, f2, radius)
  let e3 = share(power, total, f3, radius)
  let focus = e3 / Math.max(1e-12, ring + air)
  // Smooth power only within a continuous vowel. Never fabricate a missing
  // peak, carry energy across a gap or alter the instantaneous frequencies.
  if (
    previous &&
    elapsed > 0 &&
    elapsed <= 0.04 &&
    Math.abs(previous.f1 - f1) < 110 &&
    Math.abs(previous.f2 - f2) < 190 &&
    Math.abs(previous.f3 - f3) < 220
  ) {
    const w = Math.exp(-elapsed / 0.03)
    e1 += w * (previous.e1 - e1)
    e2 += w * (previous.e2 - e2)
    e3 += w * (previous.e3 - e3)
    focus += w * (previous.focus - focus)
  }
  return { f1, f2, f3, e1, e2, e3, focus }
}

// Store a small candidate on the frame. F0 and timbre can arrive or change
// later, so the actual decision belongs in twangCue.
export function resonanceProfile(r: ResonanceHistory, ring: number, air: number): TwangResonance | undefined {
  const { f1, f2, f3, e1, e2, e3, focus } = r
  // Relative formant spacing reduces sensitivity to the overall tract scale.
  if (
    f2 < 2000 &&
    ring > 0.008 &&
    air > 0.001 &&
    (f3 - f1) / f3 < 0.83 &&
    f2 / f3 > 0.4 &&
    e1 > 0.4 &&
    e2 > 0.05 &&
    e3 > 0.008 &&
    focus > 0.5
  )
    return { f1, f2, f3, shape: 'compact' }
  if (
    f2 >= 2000 &&
    f2 / f3 > 0.67 &&
    ring > 0.1 &&
    air > 0.01 &&
    e1 > 0.05 &&
    e2 > 0.01 &&
    e3 > 0.02 &&
    e2 + e3 > 0.55 * ring
  )
    return { f1, f2, f3, shape: 'upper' }
}
