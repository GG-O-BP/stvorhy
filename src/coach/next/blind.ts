import { SR, type Segment, type Track } from '../../audio/core.ts'
import { excerpt } from '../listening.ts'
import { matchedLevel, joinAudio } from '../tools/audio.ts'
export const randomSlot = (length: number) =>
  Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * length)
export function shuffleIndices(count: number, repeat = false, random = randomSlot) {
  const out = Array.from({ length: count }, (_, i) => i)
  if (repeat && count > 1) out.push(random(count))
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
export function matched(clips: Float32Array[]) {
  const equal = matchedLevel(clips)
  if (!equal) return
  return clips.map((x, i) => x.map((v) => v * equal.gain[i]))
}
export function sameClip(a: Float32Array, b: Float32Array) {
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
}
export type Verdict = { id: number; choice: number }
export function abxCounts(trials: Verdict[]) {
  const unknown = trials.filter((x) => x.choice < 0).length
  const correct = trials.filter((x) => x.id === x.choice).length
  return { correct, unknown, tried: trials.length - unknown, empty: trials.length === 0 }
}
export function votes(order: number[], scores: (number | undefined)[]) {
  const ids = Array.from(new Set(order))
  return ids.map((id) => {
    const rated = order.flatMap((source, k) => (source === id && scores[k] != null ? [scores[k]!] : []))
    const score = rated.length ? rated.reduce((a, b) => a + b) / rated.length : undefined
    return { id, score, consistency: rated.length > 1 ? Math.max(...rated) - Math.min(...rated) : undefined }
  })
}
export function phraseSequence(
  tracks: (Track | undefined)[],
  focus: Segment,
  beat: number,
  order: number[],
  gap: number,
) {
  const span: Segment = [focus[0] - beat, focus[1] + beat]
  if (!(focus[1] > focus[0]) || !(beat > 0) || !Number.isFinite(gap) || focus[1] - focus[0] + beat * 2 > 30)
    return
  const list = tracks.map((x) =>
    x &&
    x.start <= focus[0] + 0.01 &&
    x.start + x.samples.length / SR >= focus[1] - 0.01 &&
    // Neighbouring notes must not mask a completely empty target.
    x.samples
      .subarray(
        Math.max(0, Math.round((focus[0] - x.start) * SR)),
        Math.max(0, Math.round((focus[1] - x.start) * SR)),
      )
      .some((v) => Math.abs(v) > 1e-6)
      ? excerpt(x, span)
      : undefined,
  )
  const length = Math.round(span[1] * SR) - Math.round(span[0] * SR)
  if (length <= 0 || length > 30 * SR || gap < 0 || gap > 5) return
  const clips = order.map((i) => list[i] ?? new Float32Array(length))
  return { span, samples: joinAudio(clips, gap), present: order.map((i) => !!list[i]), clips }
}
