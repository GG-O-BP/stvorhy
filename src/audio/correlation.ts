import FFT from 'fft.js'

// Zero-padded linear correlation. Positive lag means b arrived after a.
// One instance per input pair so the real-time path reuses its scratch space.
export class Correlation {
  private readonly fft: FFT
  private readonly x: Float64Array
  private readonly y: Float64Array
  private readonly work: Float64Array
  private readonly ax: Float64Array
  private readonly by: Float64Array
  private na = 0
  private nb = 0

  constructor(maxA: number, maxB: number) {
    const n = 2 ** Math.ceil(Math.log2(maxA + maxB - 1))
    this.fft = new FFT(n)
    this.x = new Float64Array(2 * n)
    this.y = new Float64Array(2 * n)
    this.work = new Float64Array(2 * n)
    this.ax = new Float64Array(maxA + 1)
    this.by = new Float64Array(maxB + 1)
  }

  private load(data: Float32Array, sum: Float64Array, bins: Float64Array) {
    if (data.length >= sum.length) throw RangeError('Correlation buffer too short')
    let mean = 0
    for (const v of data) mean += v
    mean /= data.length || 1
    for (let i = 0; i < data.length; i++) {
      const v = data[i] - mean
      this.work[i] = v
      sum[i + 1] = sum[i] + v * v
    }
    this.work.fill(0, data.length, this.fft.size)
    this.fft.realTransform(bins, this.work)
  }

  compute(a: Float32Array, b: Float32Array) {
    this.na = a.length
    this.nb = b.length
    this.load(a, this.ax, this.x)
    this.load(b, this.by, this.y)
    for (let k = 0; k <= this.fft.size; k += 2) {
      const r = this.x[k],
        i = this.x[k + 1]
      this.x[k] = r * this.y[k] + i * this.y[k + 1]
      this.x[k + 1] = r * this.y[k + 1] - i * this.y[k]
    }
    this.fft.completeSpectrum(this.x)
    this.fft.inverseTransform(this.work, this.x)
  }
  raw(lag: number) {
    return this.work[2 * (lag < 0 ? lag + this.fft.size : lag)]
  }
  // Normalize by the energy of the actual overlap, not the zero padding.
  fit(lag: number, minPower = 0) {
    const i = Math.max(0, -lag),
      j = i + lag
    const n = Math.min(this.na - i, this.nb - j)
    if (n <= 0) return 0
    const a = this.ax[i + n] - this.ax[i],
      b = this.by[j + n] - this.by[j]
    return a > n * minPower && b > n * minPower ? this.raw(lag) / Math.sqrt(a * b) : 0
  }
}
