import { installed } from './installed.generated.ts'
import { Tensor } from 'onnxruntime-web/wasm'
import { analysisWindows, beatFeatures, sectionFeatures, localPeaks, type Sections } from './structure.ts'
import { loadModel as load } from './models.ts'
const status = (stage: string, progress: number) => self.postMessage({ stage, progress })
async function detect(x: Float32Array) {
  status('Beat This! · 박과 첫 박', 0)
  const model = await load('beats')
  const mel = beatFeatures(x),
    frames = mel.length / 128
  const beats = new Float32Array(frames),
    bars = new Float32Array(frames)
  try {
    // Discard boundary context in adjacent windows; never average unrelated tracks.
    for (const { first, end, start, stop } of analysisWindows(frames, 1200, 150)) {
      const input = new Tensor('float32', mel.subarray(first * 128, end * 128), [1, end - first, 128])
      const out = await model.run({ mel: input })
      for (const [target, field] of [
        [beats, 'beat_logits'],
        [bars, 'downbeat_logits'],
      ] as const) {
        const src = out[field].data as Float32Array
        target.set(src.subarray(start - first, stop - first), start)
      }
      for (let a = start; a < stop; a += 1200)
        status('Beat This! · 박과 첫 박', 0.64 * Math.min(1, (a + 1200) / frames))
    }
  } finally {
    await model.release()
  }
  return { beats: localPeaks(beats), bars: localPeaks(bars) }
}
self.onmessage = async ({
  data,
}: {
  data: { x: Float32Array; bpm: number; ticks?: { beats: number[]; bars: number[] } }
}) => {
  try {
    const { x, bpm } = data,
      duration = x.length / 22050
    const ticks = bpm
      ? {
          beats: Array.from({ length: Math.ceil((duration * bpm) / 60) }, (_, i) => (i * 60) / bpm),
          bars: [],
        }
      : (data.ticks ?? (await detect(x)))
    const { beats, bars } = ticks
    if (beats.length < 8) throw Error('박을 충분히 찾지 못했습니다. 직접 지정한 BPM으로 다시 분석하세요.')
    const periods = beats
      .slice(1)
      .map((t, i) => t - beats[i])
      .sort((a, b) => a - b)
    const tempo = Math.round(60 / periods[Math.floor(periods.length / 2)])
    if (installed.has('songformer'))
      try {
        const { songformer } = await import('./songformer.ts')
        const sections = await songformer(x, (n) => status('SongFormer', 0.65 + 0.35 * n))
        self.postMessage({ done: true, result: { ...sections, beats, bars, bpm: tempo } satisfies Sections })
        return
      } catch (error) {
        console.warn(error)
      }
    // Bound quadratic link activations and keep overlap on long material.
    let grid = Array.from(new Set([0, ...beats.map((t) => (Math.floor((t * 22050) / 256) * 256) / 22050)]))
    while (grid.length > 1800) grid = grid.filter((_, i) => i % 2 === 0)
    status('LinkSeg · 반복과 구간 경계', 0.65)
    const model = await load('linkseg')
    const label = new Float32Array(grid.length * 7),
      bound = new Float32Array(grid.length - 1)
    try {
      const mel = new Float32Array(Math.min(grid.length, 500) * 4096)
      let previous = 0,
        filled = 0
      for (const { first, end, start, stop } of analysisWindows(grid.length, 300, 100)) {
        // Retain the exact overlapping beat features in a single window.
        mel.copyWithin(0, (first - previous) * 4096, (filled - previous) * 4096)
        sectionFeatures(x, grid.slice(filled, end), mel.subarray((filled - first) * 4096))
        previous = first
        filled = end
        const out = await model.run({ mel: new Tensor('float32', mel, [end - first, 1, 64, 64]) })
        label.set(
          (out.label.data as Float32Array).subarray(7 * (start - first), 7 * (stop - first)),
          7 * start,
        )
        if (start < bound.length)
          bound.set((out.bound.data as Float32Array).subarray(start - first, stop - first), start)
        for (let a = start; a < stop; a += 300)
          status('LinkSeg · 반복과 구간 경계', 0.65 + 0.35 * Math.min(1, (a + 300) / grid.length))
      }
    } finally {
      await model.release()
    }
    if (!label.every(Number.isFinite) || !bound.every(Number.isFinite))
      throw Error('구간을 판별하지 못했습니다.')
    self.postMessage({
      done: true,
      result: { grid, bound, label, beats, bars, bpm: tempo } satisfies Sections,
    })
  } catch (e) {
    self.postMessage({ error: (e as Error).message })
  }
}
