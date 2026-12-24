import { realFFT } from './realFft.ts'
import { stemLength, instrumentModel } from './stemSplit.ts'

// The checked StemSplitio export expands overlap-add into over 20,000 ONNX
// nodes. In a 32-bit WebAssembly heap this can exhaust memory before a
// single sample is processed. Keep the trained network unchanged and read
// its two native heads, then use the app's existing inverse FFT.
function varint(n: number) {
  const out: number[] = []
  while (n >= 128) {
    out.push((n & 127) | 128)
    n = Math.floor(n / 128)
  }
  return [...out, n]
}
function block(id: number, body: number[]) {
  return [(id << 3) + 2, ...varint(body.length), ...body]
}
function output(name: string, dims: number[]) {
  const shape = dims.flatMap((n) => block(1, [8, ...varint(n)]))
  return block(12, [
    ...block(1, Array.from(new TextEncoder().encode(name))),
    ...block(2, block(1, [8, 1, ...block(2, shape)])),
  ])
}
export const spectralHead = '/Pad_2_output_0'
export const timeHead = '/Add_4_output_0'
const channels = 12,
  frames = 340,
  bins = 2049,
  n = 4096
export function instrumentCore(verified: Uint8Array) {
  // These byte ranges are specific to SHA-256 7ce55792… (enforced before
  // invoking this adapter). Each cut is at a GraphProto field boundary.
  if (
    verified.length !== instrumentModel.bytes ||
    verified[18] !== 58 ||
    verified[34160865] !== 10 ||
    verified[81354171] !== 10 ||
    verified[81355330] !== 10 ||
    verified[136428439] !== 98
  )
    throw TypeError('HT-Demucs')
  const fields = [
    verified.subarray(23, 34160865), // to /Pad_2
    verified.subarray(81354171, 81355330), // time head to /Add_4
    verified.subarray(81355388, 136428439), // initializers and input
    output(spectralHead, [1, 6, 2, 2, bins, frames]),
    output(timeHead, [1, 6, 2, stemLength]),
  ]
  const size = fields.reduce((s, f) => s + f.length, 0)
  const all = [verified.subarray(0, 19), varint(size), ...fields, verified.subarray(136428528)]
  const core = new Uint8Array(all.reduce((s, f) => s + f.length, 0))
  let pos = 0
  for (const field of all) {
    core.set(field, pos)
    pos += field.length
  }
  return core
}
export function reconstruct(spec: Float32Array, x: Float32Array) {
  if (spec.length !== channels * 2 * bins * frames || x.length !== channels * stemLength) throw RangeError()
  const fft = realFFT(n),
    z = new Float32Array(n * 2),
    y = new Float32Array(n)
  // n^0.5 normalization, periodic Hann, hop 1024, full 4-way overlap
  // after the centered iSTFT and the extra 1536-sample context crop.
  const window = Float32Array.from(
    { length: n },
    (_, i) => (64 / 1.5) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)),
  )
  const dst = x.slice()
  for (let c = 0; c < channels; c++) {
    const base = c * 2 * bins * frames
    for (let j = 0; j < frames; j++) {
      const start = 1024 * j - 3584
      for (let k = 0; k < bins; k++) {
        z[2 * k] = spec[base + k * frames + j]
        z[2 * k + 1] = spec[base + (k + bins) * frames + j]
      }
      fft.inverse(y, z)
      const at = c * stemLength + start
      for (let k = Math.max(0, -start); k < Math.min(n, stemLength - start); k++)
        dst[at + k] += y[k] * window[k]
    }
  }
  return dst
}
