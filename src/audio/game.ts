import { Tensor } from 'onnxruntime-web/wasm'
import { loadPack } from './runtime.ts'
import { SR, type Frame } from './core.ts'

const scalar = new Tensor('float32', [0.2], [])
const radius = new Tensor('int64', [2n], [])
const language = new Tensor('int64', [0n], [1])
export async function game(pcm: Float32Array, frames: Frame[], progress: (n: number) => void) {
  const sessions = []
  try {
    for (const part of ['encoder', 'segmenter', 'bd2dur', 'estimator', 'dur2bd'])
      sessions.push(await loadPack('game/' + part, false))
    const [encoder, segmenter, convert, estimator, reverse] = sessions
    const notes: { start: number; end: number; pitch: number }[] = []
    const stride = 20 * SR
    for (let first = 0; first < pcm.length; first += stride) {
      const lo = Math.max(0, first - SR),
        hi = Math.min(pcm.length, first + stride + SR)
      const waveform = new Tensor('float32', pcm.subarray(lo, hi), [1, hi - lo])
      const duration = new Tensor('float32', [(hi - lo) / SR], [1])
      const { x_seg, x_est, maskT } = await encoder.run({ waveform, duration })
      const { boundaries: known } = await reverse.run({
        durations: new Tensor('float32', duration.data, [1, 1]),
        maskT,
      })
      let boundaries = known
      for (let i = 0; i < 8; i++) {
        const t = new Tensor('float32', [i / 8], [1])
        ;({ boundaries } = await segmenter.run({
          x_seg,
          language,
          known_boundaries: known,
          prev_boundaries: boundaries,
          t,
          maskT,
          threshold: scalar,
          radius,
        }))
      }
      const { durations, maskN } = await convert.run({ boundaries, maskT })
      const { scores, presence } = await estimator.run({ x_est, boundaries, maskT, maskN, threshold: scalar })
      let start = lo / SR
      for (let i = 0; i < durations.size; i++) {
        const end = start + Number(durations.data[i]),
          pitch = Number(scores.data[i])
        if (!Number.isFinite(end + pitch) || end < start) throw Error('GAME')
        const a = Math.max(start, first / SR),
          b = Math.min(end, (first + stride) / SR)
        if (maskN.data[i] && presence.data[i] && pitch > 0 && pitch < 128 && b > a) {
          const prev = notes.at(-1)
          if (
            prev &&
            a === first / SR &&
            start < a &&
            Math.abs(prev.end - a) < 0.02 &&
            Math.abs(prev.pitch - pitch) < 0.5
          )
            prev.end = b
          else notes.push({ start: a, end: b, pitch })
        }
        start = end
      }
      progress(Math.min(1, (first + stride) / pcm.length))
    }
    let index = 0
    for (const frame of frames) {
      while (notes[index] && frame.t >= notes[index].end) index++
      const note = notes[index]
      if (note && frame.t >= note.start) frame.game = { index, pitch: note.pitch }
    }
  } finally {
    for (const session of sessions) await session.release()
  }
}
