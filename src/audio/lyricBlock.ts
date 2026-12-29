import { SR, type LyricLanguage, type Cue } from './core.ts'

// Both inference hosts use the same overlap and absolute time grid.
export function lyricBlock(guide: Float32Array, language: LyricLanguage, start: number, anchors?: Cue[][]) {
  const duration = guide.length / SR
  const end = Math.min(start + 12, duration)
  const first = (start - 1) * SR,
    last = Math.round((end + 1) * SR)
  const samples = new Float32Array(last - first)
  samples.set(guide.subarray(Math.max(0, first), last), Math.max(0, -first))
  return { samples, start, end, duration, language, anchors: anchors?.[start / 12] }
}
