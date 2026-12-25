import { realFFT } from './realFft.ts'
import { loadModel, predict } from './models.ts'
import { blockSources, sameSamples } from './blocks.ts'

// SC-Former Small, vocals-only graph. Each block covers 253 hops plus
// three STFT context frames. Layout is [L real, L imag, R real, R imag].
const n = 4096,
  hop = 1024,
  bins = n / 2
const overlap = 16 * hop

const frames = 256
export async function separate(
  left: Float32Array,
  right: Float32Array,
  progress: (n: number) => void,
  native = false,
) {
  if (native) {
    const run = (input: Float32Array) =>
      new Promise<Float32Array>((resolve, reject) => {
        // The parent owns the Android bridge. Keep this worker's PCM and
        // crossfade state alive across a restart of the inference process.
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = ({ data }) => {
          port1.close()
          if (data instanceof Float32Array && data.length === 4 * bins * frames) resolve(data)
          else reject(Error('SC-Former 고품질 분리를 완료하지 못했습니다. 다른 앱을 닫고 다시 시도하세요.'))
        }
        self.postMessage({ native: port2, input }, { transfer: [port2, input.buffer as ArrayBuffer] })
      })
    return separateBlocks(left, right, run, progress)
  }
  const model = await loadModel('sc-former-256')
  const shape = [1, 4, bins, frames]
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
  const length = (frames - 3) * hop
  const stride = length - overlap
  const guide = new Float32Array(left.length),
    backing = new Float32Array(left.length)
  const fft = realFFT(n)
  // The trained window is hann(n+2)[1:-1], not a periodic Hann.
  const window = Float32Array.from(
    { length: n },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 1)) / (n + 1)),
  )
  const energy = new Float32Array(hop)
  for (let i = 0; i < n; i++) energy[i % hop] += window[i] ** 2
  const time = new Float32Array(n),
    z = new Float32Array(n * 2),
    inverse = new Float32Array(n)
  let input: Float32Array = new Float32Array(4 * bins * frames)
  const block = new Float32Array(length)
  async function render(start: number, valid: number) {
    const used = 3 + Math.ceil(valid / hop)
    for (const [c, samples] of [left, right].entries()) {
      // Dual mono can also arrive as two separate buffers. Preserve both
      // model input planes and reconstruct the two outputs independently.
      if (
        c === 1 &&
        (left === right ||
          sameSamples(left.subarray(start, start + valid), right.subarray(start, start + valid)))
      ) {
        const plane = 2 * bins * frames
        input.copyWithin(plane, 0, plane)
        break
      }
      for (let j = 0; j < used; j++) {
        const pos = (j - 3) * hop
        const first = Math.max(0, -pos)
        const end = Math.min(n, valid - pos)
        if (first) time.fill(0, 0, first)
        for (let i = first; i < end; i++) time[i] = samples[start + pos + i] * window[i]
        if (end < n) time.fill(0, end)
        fft.realTransform(z, time)
        for (let k = 0; k < bins; k++) {
          const p = (2 * c * bins + k) * frames + j
          input[p] = z[2 * k]
          input[p + bins * frames] = z[2 * k + 1]
        }
      }
      if (used < frames) {
        // The final block still needs a full tensor. Transform one padded
        // column and repeat the exact spectrum, including signed zeros.
        time.fill(0)
        fft.realTransform(z, time)
        for (let k = 0; k < bins; k++) {
          const real = (2 * c * bins + k) * frames
          const imag = real + bins * frames
          input.fill(z[2 * k], real + used, real + frames)
          input.fill(z[2 * k + 1], imag + used, imag + frames)
        }
      }
    }
    // Output is the complex vocal spectrogram, not a magnitude mask.
    const output = await run(input)
    // Android transferred ownership and returned the same storage.
    if (!input.byteLength) input = output
    block.fill(0)
    for (let c = 0; c < 2; c++) {
      for (let j = 0; j < used; j++) {
        const pos = (j - 3) * hop
        for (let k = 0; k < bins; k++) {
          const p = (2 * c * bins + k) * frames + j
          z[2 * k] = output[p]
          z[2 * k + 1] = output[p + bins * frames]
        }
        z[n] = z[n + 1] = 0
        fft.inverse(inverse, z)
        const end = Math.min(n, valid - pos)
        for (let i = Math.max(0, -pos); i < end; i++) block[pos + i] += 0.5 * inverse[i] * window[i]
      }
    }
  }

  // Only complete windows can recur. Keep their unblended output in the
  // unused backing buffer until the final subtraction. Each slot accounts
  // for at least two windows and the stride exceeds half a window.
  const count = Math.max(0, 1 + Math.floor((left.length - length) / stride))
  const windows = (samples: Float32Array) =>
    Array.from({ length: count }, (_, i) => samples.subarray(i * stride, i * stride + length))
  const sources = blockSources(windows(left), left === right ? undefined : windows(right))
  const saved = new Map<number, Float32Array>()
  for (const [i, source] of sources.entries()) {
    if (source === i || saved.has(source)) continue
    const offset = saved.size * length
    saved.set(source, backing.subarray(offset, offset + length))
  }
  for (let start = 0; start < left.length; start += stride) {
    const valid = Math.min(length, left.length - start)
    const index = start / stride
    const source = sources[index] ?? index
    if (source === index) {
      await render(start, valid)
      saved.get(index)?.set(block)
    } else block.set(saved.get(source)!)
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
