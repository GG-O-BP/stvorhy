import { SR, type Cue, type Track } from './core.ts'
export type Line = [number, number, string]
export function supportedLines(track: Track, cues: Cue[]) {
  const lines: Line[] = []
  const duration = track.samples.length / SR
  for (let i = 0; i < cues.length; i++) {
    const text = cues[i].text.trim()
    if (!/[a-z\u4e00-\u9fff]/i.test(text) || /[^a-z\u4e00-\u9fff\s\d\p{P}]/iu.test(text)) continue
    const begin = cues[i].t - track.start
    const end = Math.min(duration, (cues[i + 1]?.t ?? Infinity) - track.start, begin + 20)
    if (begin >= 0 && end - begin >= 0.5) lines.push([begin, end, text])
  }
  return lines
}

// A missing or unsupported interval has no neural score. Both ends use
// the guide sample clock so that the measured rate in Hz stays intact.
export function markVibrato(track: Track, spans: number[][]) {
  let index = 0
  for (const frame of track.frames) {
    delete frame.stars
    const t = frame.t - track.start
    while (index < spans.length && t >= spans[index][1]) index++
    const span = spans[index]
    if (span && t >= span[0] && t < span[1] && span[2] >= 0 && span[2] <= 1) frame.stars = span[2]
  }
}
