import { frameIndex, midi, type Frame, type Segment } from '../audio/core.ts'
import type { Studio } from '../studio.ts'

// A song has one pitch ruler, independent of the playhead, the horizontal
// zoom and which part of the song happens to be in view. In particular, a
// short high note in a long recording must not disappear into a percentile.
export function songRange(
  tune: number,
  guide?: Frame[],
  voice?: Frame[],
  previous?: Frame[],
  guideSection?: Segment,
  duet?: Frame[],
): Segment | undefined {
  let min = Infinity,
    max = 0
  for (const frames of [guide, duet, voice, previous]) {
    if (!frames) continue
    const section = frames === guide || frames === duet ? guideSection : undefined
    const first = section ? frameIndex(frames, section[0]) : 0
    const end = section ? frameIndex(frames, section[1]) : frames.length
    for (let i = first; i < end; i++) {
      const f = frames[i]
      if (!(f.hz > 0) || !Number.isFinite(f.hz)) continue
      // Rough vocals can legitimately rely on harmonic estimates. Keep
      // supported contours without stretching the song around a lone spike.
      if (
        !reliable(f) &&
        !(i > first && connected(frames[i - 1], f)) &&
        !(i + 1 < end && connected(f, frames[i + 1]))
      )
        continue
      min = Math.min(min, f.hz)
      max = Math.max(max, f.hz)
    }
  }
  if (!max) return
  const low = Math.floor(midi(min, tune) - 1.5)
  const high = Math.ceil(midi(max, tune) + 1.5)
  const extra = Math.max(0, 12 - (high - low))
  return [low - Math.floor(extra / 2), high + Math.ceil(extra / 2)]
}

function reliable(f: Frame) {
  return !f.harmonic && (f.confidence ?? 1) >= 0.5
}

function connected(a: Frame, b: Frame) {
  return b.t - a.t <= 0.09 && Math.abs(Math.log2(b.hz / a.hz)) <= 0.25
}

export function fixedRange(s: Studio, tune: number): Segment | undefined {
  const speech = s.conditions?.speech
  return speech
    ? [Math.floor(midi(speech.hz[0], tune)) - 4, Math.ceil(midi(speech.hz[1], tune)) + 4]
    : s.coach.book.pitchWindow
}

export function practiceRange(s: Studio, tune: number, showGuide: boolean, showVoice: boolean) {
  // The accompanist projects just the next 15 seconds onto the performance
  // clock. Its original score already contains every note of the exercise.
  const follow = s.coach.run?.follow
  const reference = follow?.song === s.song ? follow : undefined
  const source = reference?.source ?? s.song
  return songRange(
    tune,
    showGuide ? (s.pitchSolo === 'B' ? source.duet : source.guide)?.frames : undefined,
    showVoice && !s.liveOn ? s.song.student?.frames : undefined,
    s.comparison?.frames,
    reference ? [reference.path[0], reference.end] : undefined,
    showGuide && !s.pitchSolo ? source.duet?.frames : undefined,
  )
}

export const openRange: Segment = [48, 72]

// The microphone can add a register the score did not anticipate. Wait for
// a connected run near an edge, then open just that side with room to spare.
// Neither a rest nor a return to a familiar note closes it during this take.
export class LivePitchRange {
  private from: Segment
  private target: Segment
  private started = -Infinity
  private last = -Infinity
  private tune: number

  constructor(tune: number, initial = openRange) {
    this.tune = tune
    this.from = this.target = initial
  }

  read(frames: Frame[], time: number, reducedMotion = false): Segment {
    if (time < this.last) {
      // A listening loop starts collecting fresh evidence at its head,
      // but retains the range already learned on the previous pass.
      this.last = this.started = -Infinity
    }
    // Revisit the short tail that receives in-place pitch corrections.
    // After a view switch also process anything recorded while hidden.
    let previous: Frame | undefined
    let since = 0,
      support = 0,
      side = 0
    for (let i = frameIndex(frames, this.last - 0.8); i < frames.length; i++) {
      const f = frames[i]
      if (f.t > time) break
      if (!(f.hz > 0) || !Number.isFinite(f.hz)) continue
      const note = midi(f.hz, this.tune)
      const [low, high] = this.target
      const edge = note < low + 1 ? -1 : note > high - 1 ? 1 : 0
      if (!edge) continue
      // A bass note may lose a few detections. Bridge short dropouts and
      // ignore a stray octave, but never count a long gap as voiced time.
      if (previous && edge === side && connected(previous, f)) {
        support += Math.min(0.04, f.t - previous.t)
      } else {
        if (previous && f.t - previous.t < 0.08) continue
        since = f.t
        support = 0
      }
      side = edge
      previous = f
      if (
        support < (reliable(f) ? 0.16 : 0.32) ||
        support < 0.65 * (f.t - since) ||
        f.t - this.started < 0.75
      )
        continue
      this.from = this.target
      this.target = side < 0 ? [Math.floor(note) - 5, high] : [low, Math.ceil(note) + 5]
      // A late correction begins its transition now, never in the past.
      this.started = Math.max(f.t, this.last)
      previous = undefined
    }
    this.last = time
    if (reducedMotion) this.from = this.target
    const u = Math.max(0, (time - this.started) / 0.52)
    if (this.from === this.target || u >= 1) return this.target
    const ease = u * u * (3 - 2 * u)
    return [
      this.from[0] + (this.target[0] - this.from[0]) * ease,
      this.from[1] + (this.target[1] - this.from[1]) * ease,
    ]
  }
}

// Anchor positions are fractions from the top of the note rows. Include
// the half-row on both edges, just like drawPitch and its reference keys.
export function adjustRange([low, high]: Segment, span: number, from = 0.5, to = from): Segment {
  const size = Math.max(5, Math.min(87, Math.round(span)))
  const note = high + 0.5 - from * (high - low + 1)
  const top = Math.max(21 + size, Math.min(108, Math.round(note - 0.5 + to * (size + 1))))
  return [top - size, top]
}
