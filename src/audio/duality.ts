import { transform } from './fft.ts'
import { predict } from './models.ts'
import { session, packRoot } from './runtime.ts'

const n = 2048,
  hop = 441,
  frames = 1100,
  samples = (frames - 1) * hop,
  side = 50 * hop,
  step = samples - 2 * side
const size = (n + 2) * frames * 2
const name = 'duality_kara2_student_core_t1100.onnx'
export async function duality(left: Float32Array, right: Float32Array, progress: (p: number) => void) {
  const path = packRoot + 'duality/' + name
  const model = await session(path, true, [{ path: name + '.data', data: path + '.data' }])
  try {
    return await dualityBlocks(
      left,
      right,
      (x) => predict(model, x, [1, 2050, frames, 2], [2, 2050, frames, 2]),
      progress,
    )
  } finally {
    await model.release()
  }
}

// Keep half a second of context at each edge. Spectra are packed by
// (frequency, channel, frame, real/imag), exactly as in the student export.
export async function dualityBlocks(
  left: Float32Array,
  right: Float32Array,
  run: (x: Float32Array) => Promise<Float32Array>,
  progress: (p: number) => void,
) {
  const fft = transform(n),
    packed = new Float32Array(size),
    input = new Float32Array(samples + n)
  const lead = new Float32Array(left.length),
    chorus = new Float32Array(left.length),
    instrumental = new Float32Array(left.length)
  const denominator = new Float32Array(hop)
  for (let i = 0; i < n; i++) denominator[i % hop] += 2 * fft.window[i] ** 2
  for (let first = 0; first < left.length; first += step) {
    const start = first - side,
      end = Math.min(left.length, first + step)
    for (let c = 0; c < 2; c++) {
      const source = c ? right : left
      const length = Math.max(1, source.length - 1)
      for (let i = 0; i < input.length; i++) {
        const j = Math.abs(start + i - n / 2) % (2 * length)
        input[i] = source[j > length ? 2 * length - j : j] ?? 0
      }
      for (let t = 0; t < frames; t++) {
        const z = fft.forward(input, t * hop)
        for (let k = 0; k <= n; k += 2) {
          const p = ((k + c) * frames + t) * 2
          packed[p] = z[k]
          packed[p + 1] = z[k + 1]
        }
      }
    }
    const masks = await run(packed)
    for (let t = 0; t < frames; t++) {
      const offset = start + t * hop - n / 2
      if (offset + n <= first || offset >= end) continue
      for (let c = 0; c < 2; c++) {
        for (const stem of [lead, chorus]) {
          for (let k = 0; k <= n; k += 2) {
            const p = ((k + c) * frames + t) * 2
            const a = packed[p],
              b = packed[p + 1],
              mr = masks[p],
              mi = masks[p + 1]
            const r = a * mr - b * mi,
              im = a * mi + b * mr
            if (stem === lead) {
              fft.bins[k] = r
              fft.bins[k + 1] = im
            } else {
              const u = masks[size + p],
                v = masks[size + p + 1]
              fft.bins[k] = r * u - im * v
              fft.bins[k + 1] = r * v + im * u
            }
          }
          fft.fft.inverse(fft.time, fft.bins)
          for (let i = Math.max(0, first - offset); i < Math.min(n, end - offset); i++)
            stem[offset + i] += (fft.time[i] * fft.window[i]) / denominator[i % hop]
        }
      }
    }
    for (let i = first; i < end; i++) {
      instrumental[i] = 0.5 * (left[i] + right[i]) - lead[i]
      lead[i] -= chorus[i]
      if (!Number.isFinite(lead[i] + instrumental[i])) throw Error('Duality')
    }
    progress(end / left.length)
  }
  // The practice mix mutes the lead only. The individual chorus and
  // instrumental are kept separately until this point to avoid mask leakage.
  return { lead, chorus, instrumental }
}
