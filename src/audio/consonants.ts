import { SR, clamp } from './core.ts'
import { transform } from './fft.ts'

const size = 1024,
  hop = size / 4
const highBin = Math.round((2000 * size) / SR)

// A broad, unpitched spectrum must dominate before replacing any detail.
// The effective bin count rejects narrow peaks even above 2 kHz.
function airy(bins: Float32Array, power: Float32Array) {
  let total = 0,
    high = 0,
    squares = 0
  for (let k = 0; k <= size / 2; k++) {
    const p = bins[2 * k] ** 2 + bins[2 * k + 1] ** 2
    power[k] = p
    total += p
    squares += p * p
    if (k >= highBin) high += p
  }
  if (total < 1e-5) return 0
  return clamp((high / total - 0.38) / 0.4, 0, 1) * clamp(((total * total) / squares - 12) / 22, 0, 1)
}

// Adapted from the noise-morphing idea of Moliner et al. (2024).
// Evaluate the source spectrum directly at each output hop and apply
// a soft mask to broadband consonants/breath. Shape continuous white noise
// with the source spectral envelope at the corresponding time.
// Only accumulate the difference, leaving low bins and voiced frames untouched.
function morph(samples: Float32Array, output: Float32Array, tempo: number, progress?: (n: number) => void) {
  const fft = transform(size)
  const power = new Float32Array(size / 2 + 1)
  const white = new Float32Array(size)
  const shaped = new Float32Array(size + 2)
  const correction = new Float32Array(size)
  const level = clamp(Math.abs(1 - tempo) * 3, 0, 1) * 0.9
  // One repeatable excitation for each render, with unit variance.
  let seed = 0x3a4cf989
  function fill(from: number) {
    for (let j = from; j < size; j++) {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      white[j] = seed * (Math.sqrt(3) / 2147483648)
    }
  }
  fill(0)
  for (let start = -3 * hop; start < output.length; start += hop) {
    const center = Math.round((start + size / 2) * tempo)
    const mix = level * airy(fft.forward(samples, center - size / 2), power)
    if (mix > 0) {
      white.copyWithin(0, hop)
      fill(size - hop)
      const noise = fft.forward(white, 0)
      // Seven-bin power envelope. A periodic Hann has energy 3N/8.
      let sum = 0
      const first = highBin - 12
      for (let k = first - 3; k < first + 3; k++) sum += power[k]
      for (let k = first; k <= size / 2; k++) {
        sum += power[k + 3] ?? 0
        const gain = Math.sqrt(Math.max(0, sum) / ((7 * size * 3) / 8))
        shaped[2 * k] = noise[2 * k] * gain
        shaped[2 * k + 1] = noise[2 * k + 1] * gain
        sum -= power[k - 3]
      }
      const bins = fft.forward(output, start)
      bins.fill(0, 0, 2 * first)
      for (let k = first; k <= size / 2; k++) {
        const a = mix * Math.min(1, (k - first) / 24)
        const b = Math.sqrt(1 - a * a) - 1
        bins[2 * k] = b * bins[2 * k] + a * shaped[2 * k]
        bins[2 * k + 1] = b * bins[2 * k + 1] + a * shaped[2 * k + 1]
      }
      const delta = fft.synthesize()
      for (let i = 0; i < size; i++) correction[i] += delta[i]
    }
    // All frames covering this hop have now read the original output.
    if (start >= 0)
      for (let i = 0; i < hop && start + i < output.length; i++) output[start + i] += correction[i]
    correction.copyWithin(0, hop)
    correction.fill(0, size - hop)
    if (start % (hop * 1024) === 0) progress?.(start / output.length)
  }
}

// Isolated, broadband releases should occur once at their new position, at
// their original duration. Crossfade only in the quiet margins of each event.
function attacks(samples: Float32Array, output: Float32Array, tempo: number) {
  const step = 128
  const energy = new Float32Array(Math.ceil(samples.length / step))
  for (let i = 0; i < energy.length; i++) {
    let sum = 0
    for (let j = i * step; j < (i + 1) * step && j < samples.length; j++) sum += samples[j] ** 2
    energy[i] = sum
  }
  const power = new Float32Array(size / 2 + 1),
    fft = transform(size)
  for (let i = 0; i < energy.length; i++) {
    const peak = energy[i]
    if (peak < 1e-6 || peak <= (energy[i - 1] ?? 0) || peak < (energy[i + 1] ?? 0)) continue
    let quiet = true
    for (let n = 4; n <= 7; n++)
      if (Math.max(energy[i - n] ?? 0, energy[i + n] ?? 0) > peak * 0.04) quiet = false
    if (!quiet) continue
    let mass = 0,
      moment = 0
    for (let j = Math.max(0, (i - 3) * step); j < Math.min(samples.length, (i + 4) * step); j++) {
      const p = samples[j] ** 2
      mass += p
      moment += p * j
    }
    const center = Math.round(moment / mass),
      at = Math.round(center / tempo)
    if (airy(fft.forward(samples, center - size / 2), power) < 0.5) continue
    const radius = Math.ceil((6 * step) / tempo)
    for (let n = -radius; n <= radius; n++) {
      const j = at + n
      if (j < 0 || j >= output.length) continue
      const distance = Math.abs(n)
      const dry = clamp((6 * step - distance * Math.max(1, tempo)) / (2 * step), 0, 1)
      const wet = clamp((distance * tempo - 4 * step) / (2 * step), 0, 1)
      output[j] = dry * (samples[center + n] ?? 0) + wet * output[j]
    }
    i += 7
  }
  // A phase tail can outlast a release by more than 100 ms. Reinstate
  // actual digital silence with short fades, without gating quiet breaths.
  for (let i = 0; i < energy.length; i++) {
    if (energy[i] !== 0) continue
    const begin = Math.round((i * step) / tempo)
    while (energy[i + 1] === 0) i++
    const end = Math.min(output.length, Math.round(((i + 1) * step) / tempo))
    const fade = Math.round((2 * step) / tempo)
    if (end - begin < 2 * fade) continue
    for (let j = 0; j < fade; j++) {
      output[begin + j] *= 1 - j / fade
      output[end - j - 1] *= 1 - j / fade
    }
    output.fill(0, begin + fade, end - fade)
  }
}
export function restoreDetails(
  samples: Float32Array,
  output: Float32Array,
  tempo: number,
  vocal: boolean,
  progress?: (n: number) => void,
) {
  if (tempo === 1) return
  if (vocal) morph(samples, output, tempo, progress)
  attacks(samples, output, tempo)
}
