import { createSignalsmithStretch, type SignalsmithStretchStreamProcessor } from 'signalsmith-stretch-js'
import { SR } from './core.ts'
import { restoreDetails } from './consonants.ts'
import type { PairedStem } from './mix.ts'

async function render(
  samples: Float32Array,
  tempo: number,
  key: number,
  vocal: boolean,
  progress?: (fraction: number) => void,
  paired?: PairedStem,
) {
  const target = new Float32Array(Math.round(samples.length / tempo))
  if (!samples.length) return target
  const pitch = vocal ? 1 : 2 ** (key / 12),
    timeRatio = pitch / tempo
  const readers = [transposer(samples, pitch)]
  if (paired) readers.push(transposer(paired.samples, pitch))
  const engine = await createSignalsmithStretch()
  const stages: SignalsmithStretchStreamProcessor[] = []
  try {
    // Signalsmith clamps phase propagation below 0.5x and randomises it above 2x.
    // Split extreme combined key/tempo changes without buffering a second song.
    const count = Math.max(1, Math.ceil(Math.abs(Math.log2(timeRatio))))
    // Each intermediate block can grow by up to 2x per stage.
    const block = count > 2 ? 2048 : 4096
    const ratios = Array<number>(count).fill(timeRatio ** (1 / count))
    let delay = 0
    for (const ratio of ratios) {
      const stage = await engine.createStreamProcessor({
        channels: readers.length,
        sampleRate: SR,
        maxBlockSize: 8192,
        timeRatio: ratio,
        pitchSemitones: vocal ? key / count : 0,
        advanced: vocal ? { formantCompensation: true } : undefined,
      })
      delay = delay * ratio + stage.latencyFrames
      stages.push(stage)
    }
    // Discard exactly the chain's latency, then feed silence to render the
    // tail. Count actual output samples, since block lengths may round up.
    const padding = new Float32Array(block)
    const frames = Math.round(samples.length / pitch)
    let start = -Math.round(delay)
    for (let i = 0; start < target.length; i += block) {
      let channels = readers.map((read) => (i < frames ? read(i, Math.min(block, frames - i)) : padding))
      for (const stage of stages) channels = stage.process(channels)
      const [input, reverb] = channels
      const from = Math.max(0, -start),
        end = Math.min(input.length, target.length - start)
      if (end > from) {
        target.set(input.subarray(from, end), start + from)
        if (paired) paired.target.set(reverb.subarray(from, end), start + from)
      }
      start += input.length
      if (i % (32 * block) === 0) progress?.(Math.max(0, Math.min(1, start / target.length)))
    }
  } finally {
    for (const stage of stages) stage.dispose()
    engine.dispose()
  }
  return target
}

// Rate conversion happens before stretching. A bank of fractional-delay
// filters keeps pitches exact and suppresses aliasing when raising the key.
function transposer(samples: Float32Array, rate: number) {
  if (rate === 1) return (start: number, length: number) => samples.subarray(start, start + length)
  const phases = 512,
    cutoff = Math.min(1, 1 / rate),
    radius = Math.ceil(12 / cutoff)
  const bank = Array.from({ length: phases + 1 }, (_, phase) => {
    let sum = 0
    const coeffs = Float32Array.from({ length: 2 * radius }, (_, i) => {
      const offset = i - radius + 1 - phase / phases
      const x = Math.PI * offset * cutoff
      const value = (x === 0 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos((Math.PI * offset) / radius))
      sum += value
      return value
    })
    return coeffs.map((x) => x / sum)
  })
  return (start: number, length: number) => {
    const block = new Float32Array(length)
    for (let i = 0; i < length; i++) {
      const at = (start + i) * rate,
        center = Math.floor(at)
      const weights = bank[Math.round((at - center) * phases)]
      let v = 0
      for (let k = 0; k < weights.length; k++) v += weights[k] * (samples[center - radius + 1 + k] ?? 0)
      block[i] = v
    }
    return block
  }
}

export async function renderTrack(
  samples: Float32Array,
  tempo: number,
  key: number,
  vocal: boolean,
  progress?: (fraction: number) => void,
  paired?: PairedStem,
) {
  const split = vocal ? 0.75 : 0.95
  let done = 0
  const report = (n: number) => progress?.((done = Math.max(done, n * split)))
  let target: Float32Array | undefined
  if (vocal && key && samples.length > SR / 4) {
    try {
      const { rubber } = await import('./rubber.ts')
      target = await rubber(samples, tempo, key, report, paired)
    } catch (error) {
      console.warn(error)
    }
  }
  target ??= await render(samples, tempo, key, vocal, report, paired)
  // Both stems share one time map, latency compensation and peak scale.
  const stems = [{ samples, target }]
  if (paired) stems.push(paired)
  let peak = 1
  for (const [i, stem] of stems.entries()) {
    restoreDetails(stem.samples, stem.target, tempo, vocal, (n) =>
      progress?.(split + ((i + n) / stems.length) * (1 - split)),
    )
    for (const sample of stem.target) peak = Math.max(peak, Math.abs(sample))
  }
  if (!Number.isFinite(peak)) throw Error('배속 변환 결과가 올바르지 않습니다.')
  if (peak > 1) for (const { target } of stems) for (let i = 0; i < target.length; i++) target[i] /= peak
  progress?.(1)
  return target
}
