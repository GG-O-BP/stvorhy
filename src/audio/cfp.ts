// Combined frequency and periodicity features for OhMyMelody's singing melody
// models. The frequency grid, FFT lengths and window offsets match cfp.py.
import FFT from 'fft.js'
import { SR } from './core.ts'

const rate = 8000
export const hop = 80
export const framesPerBlock = 128
export const bands = 360

// 44.1 kHz -> 8 kHz. Polyphase low-pass FIR with the Kaiser window (beta 5)
// and zero delay used by scipy.signal.resample_poly.
function kaiser(x: number) {
  let sum = 1,
    term = 1
  for (let i = 1; i <= 16; i++) {
    term *= (6.25 * (1 - x * x)) / (i * i)
    sum += term
  }
  return sum
}
const up = rate / 100,
  down = SR / 100
const radius = 10 * down
const fir = Float64Array.from({ length: radius * 2 + 1 }, (_, i) => {
  const a = (Math.PI * (i - radius)) / down
  return (a ? Math.sin(a) / a : 1) * kaiser((i - radius) / radius)
})
const scale = up / fir.reduce((a, b) => a + b, 0)
for (let i = 0; i < fir.length; i++) fir[i] *= scale

export function melodySamples(left: Float32Array, right = left) {
  const samples = new Float32Array(Math.ceil((left.length * up) / down))
  for (let i = 0; i < samples.length; i++) {
    const pos = i * down
    const start = Math.max(0, Math.ceil((pos - radius) / up))
    const end = Math.min(left.length - 1, Math.floor((pos + radius) / up))
    let sum = 0
    for (let j = start; j <= end; j++) sum += (left[j] + right[j]) * fir[radius + pos - j * up]
    samples[i] = sum * 0.5
  }
  return samples
}

// Bluestein's algorithm evaluates the exact 2 Hz bins with fft.js, which
// only supports power-of-two transforms. Reuse all buffers in the worker.
const n = 4000
function makeDft() {
  const fft = new FFT(8192)
  const x = new Float64Array(2 * fft.size),
    y = new Float64Array(x.length)
  const kernel = new Float64Array(x.length),
    chirp = new Float64Array(2 * n)
  for (let i = 0; i < n; i++) {
    const angle = (Math.PI * ((i * i) % (2 * n))) / n
    const r = Math.cos(angle),
      im = Math.sin(angle)
    chirp[2 * i] = x[2 * i] = r
    chirp[2 * i + 1] = x[2 * i + 1] = im
    if (i) {
      x[x.length - 2 * i] = r
      x[x.length - 2 * i + 1] = im
    }
  }
  fft.transform(kernel, x)
  x.fill(0)
  return (input: Float64Array, output: Float64Array, magnitude = false) => {
    for (let i = 0; i < n; i++) {
      x[2 * i] = input[i] * chirp[2 * i]
      x[2 * i + 1] = -input[i] * chirp[2 * i + 1]
    }
    fft.transform(y, x)
    for (let i = 0; i < y.length; i += 2) {
      const r = y[i] * kernel[i] - y[i + 1] * kernel[i + 1]
      y[i + 1] = y[i] * kernel[i + 1] + y[i + 1] * kernel[i]
      y[i] = r
    }
    fft.inverseTransform(x, y)
    for (let i = 0; i < n; i++) {
      const r = x[2 * i],
        im = x[2 * i + 1]
      output[i] = magnitude ? Math.sqrt(r * r + im * im) : r * chirp[2 * i] + im * chirp[2 * i + 1]
    }
    x.fill(0, 2 * n)
  }
}

const window = Float64Array.from({ length: 768 }, (_, i) => {
  const a = (2 * Math.PI * i) / 767
  return 0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a)
})
// Preserve the training STFT's one-based offset and accumulation order.
// At k = -383 the window index wraps to the last sample (Python index -1).
function windowEnergy(start: number, end: number) {
  let energy = 0
  for (let k = start; k < end; k++) energy += window[(382 + k + 768) % 768] ** 2
  return energy
}
const fullEnergy = windowEnergy(-383, 383)

// Sparse triangular filters for the power spectra and cepstrum. The first
// row is zero. At low frequencies several bins share a single FFT sample.
function mapping(period: boolean) {
  const weights: { row: number; index: number; gain: number }[] = []
  for (let row = 1; row < bands; row++) {
    const low = 32 * 2 ** ((row - 1) / 60),
      mid = 32 * 2 ** (row / 60),
      high = 32 * 2 ** ((row + 1) / 60)
    const start = Math.round(period ? rate / high : low / 2)
    const end = Math.round(period ? rate / low : high / 2)
    for (let index = start; index <= end; index++) {
      const hz = period ? rate / index : (index * (rate / 2)) / (n / 2 - 1)
      const gain =
        !period && start === end
          ? 1
          : hz > low && hz < mid
            ? (hz - low) / (mid - low)
            : hz > mid && hz < high
              ? (high - hz) / (high - mid)
              : 0
      if (gain) weights.push({ row, index, gain })
    }
  }
  return weights
}
const spectrum = mapping(false),
  cepstrum = mapping(true)
const dft = makeDft()

const size = bands * framesPerBlock

// Compute the original continuous window in a single pass. A helper can
// instead fill one consumed 128-frame block for the next window.
export function rawFeatures(samples: Float32Array, first: number, count: number, reuse?: Float32Array) {
  const blocks = reuse
    ? [reuse.fill(0)]
    : Array.from({ length: Math.ceil(count / framesPerBlock) }, () => new Float32Array(3 * size))
  const wave = new Float64Array(n),
    mag = new Float64Array(n),
    ceps = new Float64Array(n)
  for (let j = 0; j < count; j++) {
    const data = blocks[Math.floor(j / framesPerBlock)],
      col = j % framesPerBlock
    const time = (first + j) * hop
    const start = Math.max(-383, 1 - time),
      end = Math.min(383, samples.length - time)
    const energy = start === -383 && end === 383 ? fullEnergy : windowEnergy(start, end)
    if (!energy) continue
    // Only digital silence gives an all-zero column. Never gate quiet notes
    // or remove a frame from the model input or normalization interval.
    let k = start
    while (k < end && samples[time + k - 1] === 0) k++
    if (k === end) continue
    wave.fill(0)
    const norm = 1 / Math.sqrt(energy)
    for (; k < end; k++) {
      const w = window[(382 + k + 768) % 768]
      wave[(n + k) % n] = samples[time + k - 1] * w * norm
    }
    dft(wave, mag, true)
    for (let i = 0; i < n; i++) mag[i] **= 0.24
    dft(mag, ceps)
    for (let i = 0; i < n; i++)
      ceps[i] = i >= 4 && i < n - 4 && ceps[i] > 0 ? (ceps[i] / Math.sqrt(n)) ** 0.6 : 0
    dft(ceps, wave)
    for (const { row, index, gain } of spectrum) {
      const p = row * framesPerBlock + col
      data[p] += mag[index] * gain
      if (index >= 16 && wave[index] > 0) data[size + p] += (wave[index] * gain) / Math.sqrt(n)
    }
    for (const { row, index, gain } of cepstrum)
      data[2 * size + row * framesPerBlock + col] += ceps[index] * gain
  }
  return blocks
}

export function features(samples: Float32Array, first: number, count: number) {
  return normalizeFeatures(rawFeatures(samples, first, count))
}

export function normalizeFeatures(blocks: Float32Array[]) {
  const max = [0, 0, 0]
  // log(1+x) and independent min-max normalization. Row zero fixes min=0.
  for (const data of blocks) {
    for (let c = 0; c < 3; c++) {
      for (let i = c * size; i < (c + 1) * size; i++) {
        data[i] = Math.log1p(data[i])
        max[c] = Math.max(max[c], data[i])
      }
    }
  }
  for (const data of blocks) {
    for (let c = 0; c < 3; c++) {
      const multiplier = max[c] < 1e-8 ? 0 : 1 / (max[c] + 1e-8)
      for (let i = c * size; i < (c + 1) * size; i++) data[i] *= multiplier
    }
  }
  return blocks
}
