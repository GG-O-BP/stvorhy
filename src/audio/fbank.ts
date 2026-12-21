import { realFFT } from './realFft.ts'

// Kaldi-style 16 kHz log Mel filter banks for the two Zipformer encoders.
// A 25 ms Povey window every 10 ms, zero padded to a 512-point power FFT.
const windowSize = 400,
  hop = 160,
  bins = 80
const window = Float32Array.from(
  { length: windowSize },
  (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1))) ** 0.85,
)
const mel = (hz: number) => Math.log1p(hz / 700)
const filters = Array.from({ length: 256 }, (_, i) => {
  const pos = ((mel((i * 16000) / 512) - mel(20)) * (bins + 1)) / (mel(7600) - mel(20))
  const left = Math.floor(pos)
  return { left: left - 1, fraction: pos - left }
})
const fft = realFFT(512)
export function filterBanks(pcm: Float32Array) {
  const frames = Math.round(pcm.length / hop)
  const x = new Float32Array(frames * bins)
  const input = new Float32Array(512),
    spectrum = new Float32Array(1024)
  for (let i = 0; i < frames; i++) {
    const start = i * hop + (hop - windowSize) / 2
    let mean = 0
    for (let j = 0; j < windowSize; j++) {
      let k = start + j
      if (k < 0) k = -1 - k
      if (k >= pcm.length) k = 2 * pcm.length - k - 1
      mean += input[j] = pcm[k] ?? 0
    }
    mean /= windowSize
    let last = input[0] - mean
    for (let j = 0; j < windowSize; j++) {
      const sample = input[j] - mean
      input[j] = (sample - 0.97 * last) * window[j]
      last = sample
    }
    fft.realTransform(spectrum, input)
    const offset = i * bins
    for (let k = 0; k < filters.length; k++) {
      const { left, fraction } = filters[k]
      const power = spectrum[k * 2] ** 2 + spectrum[k * 2 + 1] ** 2
      if (left >= 0 && left < bins) x[offset + left] += power * (1 - fraction)
      if (left >= -1 && left < bins - 1) x[offset + left + 1] += power * fraction
    }
    for (let j = offset; j < offset + bins; j++) x[j] = Math.log(Math.max(x[j], 1.1920929e-7))
  }
  return x
}
