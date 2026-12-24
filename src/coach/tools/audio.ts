import { SR, type Segment, type Track, type Song } from '../../audio/core.ts'
import { selectedFrames, percentile, voiced } from '../analysis.ts'
import { passages } from '../notes.ts'
export function joinAudio(clips: Float32Array[], gap = 0) {
  const blank = Math.round(gap * SR)
  const out = new Float32Array(
    clips.reduce((n, c) => n + c.length, 0) + blank * Math.max(0, clips.length - 1),
  )
  let i = 0
  for (const c of clips) {
    out.set(c, i)
    i += c.length + blank
  }
  return out
}
// Compare energy over the *intersection* of active windows. Short windows avoid
// padding and trailing breaths dominating the level of an otherwise equal take.
export function matchedLevel(clips: Float32Array[], voicedAt?: (seconds: number) => boolean) {
  if (!clips.length) return
  const n = Math.min(...clips.map((x) => x.length)),
    energy = clips.map(() => 0)
  let count = 0
  for (let i = 0; i + 64 <= n; i += 64) {
    if (voicedAt && !voicedAt((i + 32) / SR)) continue
    const block = clips.map((x) => {
      let sum = 0
      for (let k = i; k < i + 64; k++) sum += x[k] * x[k]
      return sum
    })
    if (block.some((v) => !Number.isFinite(v) || v < 64e-6)) continue
    count += 64
    for (let j = 0; j < block.length; j++) energy[j] += block[j]
  }
  if (count < Math.ceil(SR * 0.016)) return
  const min = Math.min(...energy)
  const gain = energy.map((v) => Math.sqrt(min / v))
  return { gain, seconds: count / SR, db: gain.map((g) => 20 * Math.log10(g)) }
}
export function equalize(a: Float32Array, b: Float32Array, levels = matchedLevel([a, b])) {
  return [a, b].map((clip, i) => (levels ? clip.map((x) => x * levels.gain[i]) : clip))
}
export function speechRegions(t: Track, r: Segment, gate: number, pause = 0.65) {
  const out: Segment[] = []
  for (const f of selectedFrames(t.frames, r)) {
    if (f.level < gate) continue
    const z = out.at(-1)
    if (!z || f.t - z[1] > pause) out.push([Math.max(r[0], f.t - 0.15), Math.min(r[1], f.t + 0.16)])
    else z[1] = Math.min(r[1], f.t + 0.16)
  }
  return out
}
export function shiftTime(src: Float32Array, ms: number) {
  const d = Math.round((ms * SR) / 1000)
  return src.map((_, i) => src[i - d] ?? 0)
}
export function repeated(song: Song, r: Segment) {
  const cues = song.lyrics?.cues ?? []
  const phrase = cues.filter((c) => c.t >= r[0] - 0.04 && c.t < r[1] - 0.04).slice(0, 64)
  if (!phrase.length) return []
  const base = passages(song.guide?.frames ?? [], r)
  return cues.flatMap((c, i) => {
    if (!phrase.every((v, k) => v.text.trim() === cues[i + k]?.text.trim())) return []
    const start = Math.max(0, c.t + r[0] - phrase[0].t)
    const range: Segment = [start, Math.min(song.duration, start + r[1] - r[0])]
    const notes = passages(song.guide?.frames ?? [], range)
    const shift =
      notes.length === base.length && notes.length
        ? percentile(notes.map((v, j) => v.pitch - base[j].pitch))
        : NaN
    const changed =
      !Number.isFinite(shift) ||
      Math.abs(shift) > 0.5 ||
      notes.some(
        (v, j) =>
          !base[j] ||
          Math.abs(v.pitch - base[j].pitch) > 0.6 ||
          Math.abs(v.start - start - base[j].start + r[0]) > 0.18,
      )
    const data = selectedFrames(song.student?.frames ?? [], range).filter(voiced)
    return [
      {
        range,
        changed,
        shift,
        text: phrase.map((v) => v.text).join(' '),
        level: percentile(data.map((f) => f.level)),
        onset: data.length && notes.length ? 1000 * (data[0].t - notes[0].start) : undefined,
        drift: passages(song.student?.frames ?? [], range).at(-1)?.drift,
      },
    ]
  })
}
