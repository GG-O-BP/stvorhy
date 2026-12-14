import FFT from 'fft.js'
import { loadModel, predict } from './models.ts'

// SC-Former Small, vocals-only graph. Each block covers 125 hops plus
// three STFT context frames. Layout is [L real, L imag, R real, R imag].
const n = 4096,
  hop = 1024,
  bins = n / 2,
  frames = 128
const shape = [1, 4, bins, frames]
const length = (frames - 3) * hop
const overlap = 16 * hop
const stride = length - overlap

export async function separate(left: Float32Array, right: Float32Array, progress: (n: number) => void) {
  const model = await loadModel('sc-former')
  try {
    return await separateBlocks(left, right, (input) => predict(model, input, shape, shape), progress)
  } finally {
    await model.release()
  }
}

export async function separateBlocks(
  left: Float32Array,
  right: Float32Array,
  run: (input: Float32Array) => Promise<Float32Array>,
  progress: (n: number) => void,
) {
  const guide = new Float32Array(left.length),
    backing = new Float32Array(left.length)
  const fft = new FFT(n)
  // The trained window is hann(n+2)[1:-1], not a periodic Hann.
  const window = Float32Array.from(
    { length: n },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 1)) / (n + 1)),
  )
  const energy = new Float32Array(hop)
  for (let i = 0; i < n; i++) energy[i % hop] += window[i] ** 2
  const time = new Float32Array(n),
    z = new Float32Array(n * 2),
    inverse = new Float32Array(n * 2)
  const input = new Float32Array(4 * bins * frames),
    block = new Float32Array(length)
  for (let start = 0; start < left.length; start += stride) {
    const valid = Math.min(length, left.length - start)
    for (const [c, samples] of [left, right].entries()) {
      for (let j = 0; j < frames; j++) {
        const pos = (j - 3) * hop
        for (let i = 0; i < n; i++)
          time[i] = pos + i < 0 || pos + i >= valid ? 0 : samples[start + pos + i] * window[i]
        fft.realTransform(z, time)
        for (let k = 0; k < bins; k++) {
          const p = (2 * c * bins + k) * frames + j
          input[p] = z[2 * k]
          input[p + bins * frames] = z[2 * k + 1]
        }
      }
    }
    // Output is the complex vocal spectrogram, not a magnitude mask.
    const output = await run(input)
    block.fill(0)
    for (let c = 0; c < 2; c++) {
      for (let j = 0; j < frames; j++) {
        for (let k = 0; k < bins; k++) {
          const p = (2 * c * bins + k) * frames + j
          z[2 * k] = output[p]
          z[2 * k + 1] = output[p + bins * frames]
        }
        z[n] = z[n + 1] = 0
        fft.completeSpectrum(z)
        fft.inverseTransform(inverse, z)
        const pos = (j - 3) * hop
        for (let i = Math.max(0, -pos); i < n && pos + i < valid; i++)
          block[pos + i] += 0.5 * inverse[2 * i] * window[i]
      }
    }
    for (let i = 0; i < valid; i++) {
      const sample = block[i] / energy[i % hop]
      if (!Number.isFinite(sample)) throw Error('SC-Former 보컬 분리 결과가 올바르지 않습니다.')
      const w = start && i < overlap ? 0.5 - 0.5 * Math.cos((Math.PI * i) / overlap) : 1
      guide[start + i] = (1 - w) * guide[start + i] + w * sample
    }
    progress((start + valid) / left.length)
    if (valid === left.length - start) break
  }
  for (let i = 0; i < left.length; i++) backing[i] = 0.5 * (left[i] + right[i]) - guide[i]
  return { guide, backing }
}
