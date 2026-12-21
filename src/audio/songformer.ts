import { Tensor } from 'onnxruntime-web/wasm'
import { loadPack } from './runtime.ts'
import { analysisWindows } from './structure.ts'

// The released 24 kHz encoders are static 30 s graphs. Estimate the second
// pair of contexts half a window out of phase, avoiding coincident seams.
export async function songformer(x: Float32Array, progress: (n: number) => void) {
  const frames = Math.ceil((x.length * 25) / 22050)
  const audio = new Float32Array(720000)
  const embeddings = new Float32Array(frames * 4096)
  let done = 0
  const windows = frames <= 750 ? 1 : Math.ceil(frames / 750) + Math.ceil((frames + 375) / 750)
  for (const [j, name] of ['musicfm', 'muq'].entries()) {
    const model = await loadPack('songformer/' + name + '-int8', false)
    try {
      for (const shift of frames <= 750 ? [0] : [0, 375]) {
        for (let first = -shift; first < frames; first += 750) {
          for (let k = 0; k < audio.length; k++) {
            const at = first * 882 + (k * 147) / 160,
              i = Math.floor(at)
            audio[k] = (x[i] ?? 0) * (1 - at + i) + (x[i + 1] ?? 0) * (at - i)
          }
          const { embedding } = await model.run({ input: new Tensor('float32', audio, [1, 720000]) })
          const data = embedding.data as Float32Array
          if (embedding.dims[2] !== 1024 || embedding.dims[1] < 749) throw Error('SongFormer')
          for (let t = Math.max(0, -first); t < Math.min(750, frames - first); t++) {
            const k = Math.min(t, embedding.dims[1] - 1) * 1024
            embeddings.set(data.subarray(k, k + 1024), (first + t) * 4096 + (shift ? 2048 : 0) + 1024 * j)
          }
          progress((0.9 * ++done) / (windows * 2))
        }
      }
    } finally {
      await model.release()
    }
  }
  // On short clips the local and global inputs are the same. The head
  // performs stride-3 pooling, dropping any incomplete trailing group.
  if (frames <= 750)
    for (let t = 0; t < frames; t++) embeddings.copyWithin(t * 4096 + 2048, t * 4096, t * 4096 + 2048)
  const count = Math.floor(frames / 3)
  if (!count) throw Error('SongFormer')
  const head = await loadPack('songformer/songformer-int8', false)
  const label = new Float32Array(count * 7),
    bound = new Float32Array(count - 1)
  try {
    for (const { first, end, start, stop } of analysisWindows(count, 400, 50)) {
      const input = new Tensor('float32', embeddings.subarray(12288 * first, 12288 * end), [
        1,
        3 * (end - first),
        4096,
      ])
      const { function_logits: fn, boundary_logits: bd } = await head.run({ input })
      const classes = fn.dims[2],
        ids = [6, 1, 2, 0, 5, 4, 3]
      if (classes < 27 || fn.dims[1] !== end - first || bd.size !== end - first) throw Error('SongFormer')
      for (let t = start; t < stop; t++) {
        for (let k = 0; k < 7; k++) label[t * 7 + k] = Number(fn.data[(t - first) * classes + ids[k]])
        // The app groups pre-choruses (8 and 26) with the verse.
        for (const id of [8, 26])
          label[t * 7 + 1] = Math.max(label[t * 7 + 1], Number(fn.data[(t - first) * classes + id]))
        if (t > 0) bound[t - 1] = Number(bd.data[t - first])
      }
      progress(0.9 + (0.1 * stop) / count)
    }
    if (!label.every(Number.isFinite) || !bound.every(Number.isFinite)) throw Error('SongFormer')
    return { grid: Array.from({ length: count }, (_, i) => (3 * i + 1) / 25), bound, label }
  } finally {
    await head.release()
  }
}
