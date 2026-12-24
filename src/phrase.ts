import { notePositions } from './coach/notes.ts'
import { at, midi, noteName, step, type Cue, type Frame } from './audio/core.ts'

function pitched(f: Frame | undefined): f is Frame {
  return !!f && f.hz > 0 && Number.isFinite(f.hz) && !f.harmonic && (f.confidence ?? 1) >= 0.5
}

// Shared by the monitor and the scrolling chart. The latter reads the guide
// sequentially, without a binary search for every recorded frame.
export function pitchDelta(voice: Frame | undefined, target: Frame | undefined) {
  if (pitched(voice) && pitched(target) && Math.abs(target.t - voice.t) <= step * 0.65)
    return Math.round(1200 * Math.log2(voice.hz / target.hz))
}

// Compare the two signals at the captured frame, even when input compensation
// puts that frame a little behind the transport. Never compare the guide to itself.
export function pitchReading(voice: Frame | undefined, guide: Frame[] | undefined, time: number, a4: number) {
  const target = at(guide, voice?.t ?? time)
  const note = pitched(voice) ? midi(voice.hz, a4) : undefined
  const nearest = note == null ? undefined : Math.round(100 * (note - Math.round(note)))
  return { target, delta: pitchDelta(voice, target), nearest }
}

export function currentCue(cues: Cue[], time: number) {
  let lo = 0,
    hi = cues.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].t <= time) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

// A navigation aid for guides without lyrics. Keep actual frame times, silence
// and octave, ignoring runs too brief to make a useful jump target.
export function guideNotes(frames: Frame[] | undefined, a4: number) {
  const offset = 12 * Math.log2(440 / a4)
  return notePositions(frames ?? [], [-Infinity, Infinity]).map((n) => {
    const note = Math.round(n.pitch + offset)
    return { t: n.start, end: n.last, note, text: noteName(note) }
  })
}

// Use the opening note from the same segmentation as the score. An attack can
// start a semitone low for a few milliseconds. Don't retune the sung contour.
export function firstGuideNote(frames: Frame[] | undefined, a4: number) {
  const first = frames?.find(pitched)
  if (!first || !frames) return
  const [opening] = notePositions(frames, [first.t, first.t + 2])
  return Math.round((opening?.pitch ?? midi(first.hz)) + 12 * Math.log2(440 / a4))
}
