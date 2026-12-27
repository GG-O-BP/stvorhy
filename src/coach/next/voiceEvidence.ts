import { SR, midi, type Segment, type Frame } from '../../audio/core.ts'
import { centralSpread, percentile, selectedFrames, voiced } from '../analysis.ts'
import type { Tone } from '../piano.ts'
import { analyzePcm } from './detection.ts'

function reliable(f: Frame) {
  return voiced(f) && !f.leak && Number.isFinite(f.level) && f.level >= -60
}

export function describeVoice(frames: Frame[], range: Segment) {
  const section = selectedFrames(frames, range)
  if (section.some((f) => f.peak >= -0.2)) return { issue: 'clip' } as const
  const usable = section.filter(reliable)
  const first = usable[0],
    last = usable.at(-1)
  if (!last || usable.length < 14 || last.t - first.t < 0.2 || usable.length < section.length * 0.08)
    return { issue: 'short' } as const
  const hz = usable.map((f) => f.hz)
  const pitch = percentile(hz)
  const centres = usable.map((f) => f.center).filter((v) => v > 0 && v < 8000)
  const level = percentile(usable.map((f) => f.level))
  const edge = (atStart: boolean) => {
    const width = Math.min(0.18, (last.t - first.t) / 4)
    const samples = usable.filter((f) => (atStart ? f.t - first.t : last.t - f.t) <= width)
    return samples.length >= 4 ? percentile(samples.map((f) => f.level)) - level : undefined
  }
  return {
    issue: undefined,
    pitch,
    // Keep internal pauses and the actual pace. Only the first voiced sample
    // and the median pitch of each reading are used as origins.
    contour: usable.map((f) => ({ t: f.t - first.t, y: 12 * Math.log2(f.hz / pitch) })),
    span: centralSpread(hz.map((h) => midi(h))),
    center: centres.length >= 10 ? percentile(centres) : undefined,
    level,
    onset: edge(true),
    end: edge(false),
    seconds: last.t - first.t,
    first: first.t,
    last: last.t,
  }
}
export type Evidence = ReturnType<typeof describeVoice>
export type Features = Extract<Evidence, { issue: undefined }>
export type Sample = { audio: Float32Array; evidence: Evidence }

export function analyzeSample(audio: Float32Array): Sample {
  return { audio, evidence: describeVoice(analyzePcm(audio), [0, audio.length / SR]) }
}

// Suggest an ear-training task, not a score. Speech only. The weights are
// listening prompts for the same words, never thresholds for vocal identity.
export function listenFor(ref: Features, take: Features) {
  const delta = (axis: number, a: number | undefined, b: number | undefined, scale: number) => {
    const change = (a ?? NaN) - (b ?? NaN)
    return { axis, change, weight: Math.abs(change) / scale }
  }
  const cues = [
    delta(3, ref.span, take.span, 2),
    delta(4, ref.onset, take.onset, 4),
    delta(6, ref.end, take.end, 4),
    delta(5, ref.seconds, take.seconds, 0.3 * take.seconds),
  ]
  if (
    ref.center &&
    take.center &&
    Math.abs(midi(ref.pitch) - midi(take.pitch)) < 2 &&
    Math.abs(ref.level - take.level) < 5
  )
    cues.push(delta(0, ref.center, take.center, take.center * 0.25))
  return cues
    .filter((c) => c.weight >= 1)
    .sort((a, b) => b.weight - a.weight)
    .at(0)
}

// Compare the middle of a sung note with its authored pitch. Neither speech
// nor a reference actor's absolute F0 supplies the target for singing.
export function retryNote(tones: Tone[], frames: Frame[], a4: number) {
  const notes = tones.flatMap((tone) => {
    const margin = (tone.end - tone.start) * 0.2
    const part = selectedFrames(frames, [tone.start + margin, tone.end - margin])
    const found = part.filter((f) => reliable(f) && f.peak < -0.2)
    if (found.length < 5 || found.length < part.length * 0.5) return []
    const delta = 100 * (percentile(found.map((f) => midi(f.hz, a4))) - tone.note)
    return Math.abs(delta) >= 50 ? [{ tone, delta }] : []
  })
  return notes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0]
}

// These are two short listening windows round detected voicing, not word
// alignments. Use each take's own clock so leading silence isn't compared.
export function edgeWindow(v: Features, range: Segment, end: boolean): Segment {
  const t = end ? v.last : v.first
  return [Math.max(range[0], t - (end ? 0.55 : 0.12)), Math.min(range[1], t + (end ? 0.12 : 0.55))]
}
