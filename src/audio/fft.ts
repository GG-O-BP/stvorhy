import FFT from 'fft.js'
const cache = new Map<number, Transform>()
class Transform {
  fft: FFT
  time: Float32Array
  bins: Float32Array
  scratch: Float32Array
  window: Float32Array
  constructor(n: number) {
    this.fft = new FFT(n)
    this.time = new Float32Array(n)
    this.bins = new Float32Array(2 * n)
    this.scratch = new Float32Array(2 * n)
    this.window = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
  }
  forward(samples: Float32Array, start: number) {
    const { time, window } = this
    const first = Math.max(0, -start)
    const end = Math.min(time.length, samples.length - start)
    if (first) time.fill(0, 0, first)
    for (let i = first; i < end; i++) time[i] = samples[start + i] * window[i]
    if (end < time.length) time.fill(0, Math.max(0, end))
    this.fft.realTransform(this.bins, this.time)
    return this.bins
  }
  synthesize() {
    this.fft.completeSpectrum(this.bins)
    this.fft.inverseTransform(this.scratch, this.bins)
    // 4x overlap-add with periodic Hann analysis and synthesis windows
    for (let i = 0; i < this.time.length; i++) this.time[i] = (this.scratch[2 * i] * this.window[i]) / 1.5
    return this.time
  }
}
export function transform(n: number) {
  if (!cache.has(n)) cache.set(n, new Transform(n))
  return cache.get(n)!
}
export function powerDb(power: number, n: number) {
  return 10 * Math.log10(1e-14 + (power * 16) / (n * n))
}
export function spectrum(samples: Float32Array, center: number, n: number) {
  const z = transform(n).forward(samples, Math.round(center) - n / 2)
  const out = new Float32Array(n / 2)
  for (let i = 0; i < out.length; i++) out[i] = powerDb(z[i * 2] ** 2 + z[2 * i + 1] ** 2, n)
  return out
}
