import { SR } from './core.ts'
import { transform } from './fft.ts'

export const instrumentModel = {
  name: 'htdemucs_6s_fp16weights.onnx',
  bytes: 136428532,
  hash: '7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869',
  page: 'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/tree/49df9b6989cf2150840ea65b0bef77a2e471b678',
}
export const stemLength = 343980
const stride = Math.round(stemLength * 0.75)
export function estimateSplit(duration: number, neural = true, seconds = 20) {
  const frames = Math.max(1, Math.ceil(duration * SR)),
    chunks = Math.max(1, 1 + Math.ceil((frames - stemLength) / stride))
  return {
    chunks,
    bytes: frames * 4 * (neural ? 6 : 3),
    seconds: neural ? chunks * seconds : Math.max(1, duration * 0.06),
  }
}
export function fitsAvailable(bytes: number, capacity?: { quota?: number; usage?: number }) {
  return capacity?.quota == null || capacity.usage == null || capacity.quota - capacity.usage >= bytes * 1.04
}
export async function validInstrumentModel(blob: Blob) {
  if (blob.size !== instrumentModel.bytes) return
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') === instrumentModel.hash)
    return bytes
}
// Keep model weights separate from student media, backup archives and the versioned app cache.
const storage = 'optional.audio.models.v1'
const key = '/optional/' + instrumentModel.hash + '.onnx'
export async function localInstrumentModel() {
  if (!globalThis.caches) return
  const res = await caches.match(key, { cacheName: storage })
  return res?.blob()
}
export async function installInstrumentModel(blob?: Blob) {
  if (!blob) {
    await caches.delete(storage)
    return
  }
  if (!fitsAvailable(blob.size, await navigator.storage?.estimate?.()))
    throw new DOMException('', 'QuotaExceededError')
  if (!(await validInstrumentModel(blob))) throw new TypeError(instrumentModel.name)
  const cache = await caches.open(storage)
  await cache.put(key, new Response(blob))
}
export async function splitWindows(
  src: Float32Array,
  predict: (input: Float32Array) => Promise<Float32Array>,
  progress: (n: number) => void,
) {
  if (!src.length) throw RangeError()
  const tracks = Array.from({ length: 6 }, () => new Float32Array(src.length))
  const mixWeight = new Float32Array(src.length)
  const n = stemLength
  for (let start = 0; start < src.length; start += stride) {
    const length = Math.min(n, src.length - start)
    const stereo = new Float32Array(2 * n)
    const part = src.subarray(start, start + length)
    stereo.set(part)
    stereo.set(part, n)
    const out = part.some((v) => Math.abs(v) > 1e-7) ? await predict(stereo) : new Float32Array(12 * n)
    if (out.length !== 12 * n) throw Error('6 × 2 × ' + n)
    for (let j = 0; j < length; j++) {
      const weight = Math.min(j + 1, n - j, n - stride) / (n - stride)
      mixWeight[start + j] += weight
      for (let k = 0; k < 6; k++) {
        const v = 0.5 * (out[k * 2 * n + j] + out[(k * 2 + 1) * n + j])
        if (!Number.isFinite(v)) throw RangeError()
        tracks[k][start + j] += v * weight
      }
    }
    progress((start + length) / src.length)
    if (start + length === src.length) break
  }
  for (const tr of tracks) for (let j = 0; j < tr.length; j++) tr[j] /= mixWeight[j]
  return tracks
}
// A lighter alternative uses local time/frequency medians as soft masks.
// The residual is computed in the time domain to preserve the exact input sum.
export function spectralSplit(samples: Float32Array, progress: (n: number) => void) {
  const n = 4096,
    hop = n / 4,
    h = n / 2
  const x = transform(n)
  const bass = new Float32Array(samples.length),
    attacks = bass.slice()
  const ahead = 5,
    count = Math.ceil(samples.length / hop) + 3
  const mags: Float32Array[] = []
  const median = (a: number[]) => a.sort((l, r) => l - r)[a.length >> 1]
  const frame = (i: number) => x.forward(samples, (i - 3) * hop)
  for (let i = 0; i < count; i++) {
    if (i % 100 === 0) progress(i / count)
    while (mags.length < 2 * ahead + 1) {
      const bins = frame(i + mags.length - ahead)
      mags.push(Float32Array.from({ length: h }, (_, k) => Math.hypot(bins[2 * k], bins[k * 2 + 1])))
    }
    const bins = frame(i)
    const mask = new Float32Array(n + 2)
    for (let k = 1; k < h; k++) {
      const stable = median(mags.map((row) => row[k]))
      const local = median(Array.from(mags[ahead].subarray(Math.max(0, k - 5), k + 6)))
      const p = local ** 2 / (stable ** 2 + local ** 2 + 1e-16)
      const low = (1 - p) / (1 + ((k * SR) / n / 160) ** 8)
      for (const idx of [2 * k, 2 * k + 1]) {
        mask[idx] = bins[idx] * low
        bins[idx] *= p
      }
    }
    bins[0] = bins[1] = 0
    const start = (i - 3) * hop
    const add = (tr: Float32Array, pcm: Float32Array) => {
      for (let j = Math.max(0, -start); j < Math.min(n, tr.length - start); j++) tr[start + j] += pcm[j]
    }
    add(attacks, x.synthesize())
    bins.set(mask)
    add(bass, x.synthesize())
    mags.shift()
  }
  progress(1)
  return [attacks, bass, samples.map((v, i) => v - attacks[i] - bass[i])]
}
