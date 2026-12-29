import { clamp, SR } from '../audio/core.ts'
import { transform } from '../audio/fft.ts'

const size = 2048
const width = SR / size
const bins = 320
// Linear cepstra of a Hann spectrum. C0 (microphone level) is discarded.
const cosine = Array.from({ length: 30 }, (_, j) =>
  Float32Array.from({ length: bins }, (_, i) => Math.cos((Math.PI * (i + 0.5) * (j + 1)) / bins) / bins),
)

export function features(samples: Float32Array, end: number, hz: number) {
  const spectrum = transform(size).forward(samples, end - size)
  const power = new Float32Array(bins)
  let peak = 0
  for (let i = 0; i < bins; i++) {
    const k = 2 * (i + 1)
    const p = spectrum[k] ** 2 + spectrum[k + 1] ** 2
    peak = Math.max(peak, p)
    power[i] = p
  }
  const db = (p: number) => Math.log(Math.max(1e-9, p / (peak || 1)))
  const log = power.map(db)
  function band(h: number) {
    const center = (h * hz) / width - 1
    const radius = Math.max(1.5, center * 0.022)
    let max = 0
    for (let i = Math.max(0, Math.ceil(center - radius)); i <= Math.min(bins - 1, center + radius); i++)
      max = Math.max(max, power[i])
    return db(max)
  }
  const vector = [Math.log(hz)]
  for (const row of cosine) {
    let c = 0
    for (let i = 0; i < bins; i++) c += row[i] * log[i]
    vector.push(c)
  }
  // Low resonances and nasal zeros need more resolution than a mel envelope.
  for (let i = 0; i < bins; i += 5) {
    let sum = 0
    for (let j = 0; j < 5; j++) sum += power[i + j]
    vector.push(db(sum))
  }
  const h1 = band(1)
  for (let i = 1; i <= 12; i++) vector.push(band(i))
  vector.push(h1 - band(2), h1 - band(4), band(0.5) - h1)
  vector.push(h1 - band(Math.round(2000 / hz)), h1 - band(Math.round(5000 / hz)))
  // Prominence of a period in the real cepstrum of the whole window.
  // Use a line fitted to 2-16 ms quefrencies as the local noise floor.
  const plan = transform(size)
  const logSpectrum = new Float32Array(size)
  for (let i = 1; i <= size / 2; i++)
    logSpectrum[i] = logSpectrum[size - i] = db(spectrum[i * 2] ** 2 + spectrum[i * 2 + 1] ** 2)
  plan.fft.realTransform(plan.bins, logSpectrum)
  let sy = 0,
    sxy = 0,
    xxq = 0,
    maximum = -Infinity
  const delay = SR / hz
  for (let q = 88; q <= 706; q++) {
    const c = Math.log(1 + plan.bins[q * 2] ** 2)
    const x = q - 397
    sy += c
    sxy += x * c
    xxq += x * x
    if (Math.abs(q - delay) < Math.max(3, delay * 0.055)) maximum = Math.max(maximum, c)
  }
  vector.push(Number.isFinite(maximum) ? maximum - sy / 619 - ((delay - 397) * sxy) / xxq : 0)
  // Periodic-to-residual energy independent of gain. Interpolate the delay
  // before comparing cycles, especially at high F0.
  const period = SR / hz
  const lag = Math.floor(period)
  const f = period - lag
  let xx = 0,
    yy = 0,
    xy = 0
  for (let i = end - size + lag + 1; i < end; i++) {
    const x = samples[i],
      y = samples[i - lag] * (1 - f) + samples[i - lag - 1] * f
    xx += x * x
    yy += y * y
    xy += x * y
  }
  const r = clamp(xy / (Math.sqrt(xx * yy) || 1), 0, 0.99999)
  vector.push(Math.log((1 + r) / (1 - r)))
  return Float32Array.from(vector)
}
