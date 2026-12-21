import { bands, features, framesPerBlock, hop, melodySamples } from './cfp.ts'
import { featureQueue, featureStride } from './featureQueue.ts'
import { type Frame, type GuidePitch } from './core.ts'
import { loadModel, predict } from './models.ts'
import { blockSources } from './blocks.ts'

// Both models already output softmax probabilities, including class 0 for
// no melody. Combine classes before selecting a peak (never average Hz).
export function decodeMelody(a: Float32Array, b: Float32Array, pitch: GuidePitch, start: number) {
  for (let j = 0; j < framesPerBlock && start + j < pitch.hz.length; j++) {
    const score = (bin: number) => (a[bin * framesPerBlock + j] + b[bin * framesPerBlock + j]) / 2
    let peak = 0
    let best = -Infinity
    for (let bin = 0; bin <= bands; bin++) {
      const p = score(bin)
      if (!Number.isFinite(p)) throw Error('가이드 피치 검출값이 올바르지 않습니다.')
      if (p > best) {
        peak = bin
        best = p
      }
    }
    pitch.confidence[start + j] = 1 - score(0)
    if (!peak) continue
    // Refine in log-frequency space over the peak and two 20-cent bins
    // either side. Class 1 is C1 and class 226 is A4.
    let sum = 0,
      mass = 0
    for (let bin = Math.max(1, peak - 2); bin <= Math.min(bands, peak + 2); bin++) {
      sum += bin * score(bin)
      mass += score(bin)
    }
    pitch.hz[start + j] = 440 * 2 ** ((sum / mass - 226) / 60)
  }
}

export async function detectMelody(
  left: Float32Array,
  right: Float32Array | undefined,
  progress: (n: number) => void,
  parallel = false,
  single = false,
) {
  const samples = melodySamples(left, right)
  const count = Math.ceil(samples.length / hop)
  const pitch: GuidePitch = {
    hz: new Float32Array(count),
    confidence: new Float32Array(count),
    solo: false,
    method: single ? 'mftfa' : 'split',
  }
  const mamba = single ? undefined : await loadModel('mamba_b')
  try {
    const mftfa = await loadModel('mftfa_b')
    const queue = featureQueue(samples, parallel)
    try {
      const input = [1, 3, bands, framesPerBlock],
        output = [1, bands + 1, framesPerBlock]
      for (let i = 0; i < count; i += featureStride) {
        const blocks =
          queue && i ? await queue.read(i) : features(samples, i, Math.min(featureStride, count - i))
        // Compare after group normalization and before recycling detaches
        // any buffer. Even silence gets the models' real predictions.
        const sources = blockSources(blocks)
        for (const [index, block] of blocks.entries()) {
          const start = i + index * framesPerBlock
          if (sources[index] === index) {
            const b = await predict(mftfa, block, input, output)
            const a = mamba ? await predict(mamba, block, input, output) : b
            decodeMelody(a, b, pitch, start)
          } else {
            const from = i + sources[index] * framesPerBlock
            pitch.hz.copyWithin(start, from, from + framesPerBlock)
            pitch.confidence.copyWithin(start, from, from + framesPerBlock)
          }
          if (queue) await queue.recycle(start, block)
          progress(Math.min(1, (start + framesPerBlock) / count))
        }
      }
    } finally {
      queue?.close()
      await mftfa.release()
    }
  } finally {
    await mamba?.release()
  }
  return pitch
}

export function applyMelody(f: Frame, pitch: GuidePitch, tempo = 1, key = 0) {
  const i = Math.round(f.t * tempo * (pitch.frameRate ?? 100))
  const hz = (pitch.hz[i] ?? 0) * 2 ** (key / 12)
  f.confidence = pitch.confidence.length ? (pitch.confidence[i] ?? 0) : undefined
  // A clean, isolated calibration tone can be classified as an instrument.
  // Only solo imports have direct access to that original waveform here.
  if (
    pitch.solo &&
    f.hz &&
    !f.harmonic &&
    f.clarity > 0.99 &&
    (!hz || Math.abs(1200 * Math.log2(f.hz / hz)) < 35)
  )
    return
  f.hz = hz
  f.harmonic = false
}
