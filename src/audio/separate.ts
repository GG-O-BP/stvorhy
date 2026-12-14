import { transform } from './fft.ts'
import { loadModel, infer } from './models.ts'

// Analyze stereo magnitudes at the original Spleeter bins. Discard 16 frames
// from both ends of each block so convolutions see context across block edges.
export async function separate(left: Float32Array, right: Float32Array, progress: (n: number) => void) {
  const vocal = await loadModel('vocals'),
    bed = await loadModel('accompaniment')
  const chunk = 128,
    bins = 1024,
    keep = 96,
    hop = 1024,
    n = 4096
  const length = left.length,
    frames = Math.ceil(length / hop) + 3
  const guide = new Float32Array(length),
    backing = new Float32Array(length)
  const block = new Float32Array(2 * chunk * bins)
  const channels = [left, right]
  const fft = transform(n)
  for (let start = 0; start < frames; start += keep) {
    for (let c = 0; c < 2; c++) {
      for (let j = 0; j < chunk; j++) {
        const z = fft.forward(channels[c], (start + j - 16 - 3) * hop)
        for (let k = 0; k < bins; k++)
          block[(c * chunk + j) * bins + k] = Math.sqrt(z[k * 2] ** 2 + z[k * 2 + 1] ** 2)
      }
    }
    const a = await infer(vocal, block),
      b = await infer(bed, block)
    for (let c = 0; c < 2; c++) {
      for (let j = 0; j < keep && j + start < frames; j++) {
        const pos = (start + j - 3) * hop,
          off = (c * chunk + j + 16) * bins
        const z = fft.forward(channels[c], pos)
        for (let k = 0; k < bins; k++) {
          const v = a[off + k] ** 2,
            h = b[off + k] ** 2
          const mask = v / (v + h + 1e-10)
          z[k * 2] *= mask
          z[k * 2 + 1] *= mask
        }
        z.fill(0, bins * 2)
        const signal = fft.synthesize()
        for (let k = Math.max(0, -pos); k < n && pos + k < length; k++) guide[pos + k] += 0.5 * signal[k]
      }
    }
    progress(Math.min(1, (start + keep) / frames))
  }
  for (let i = 0; i < length; i++) backing[i] = 0.5 * (left[i] + right[i]) - guide[i]
  await vocal.release()
  await bed.release()
  return { guide, backing }
}
