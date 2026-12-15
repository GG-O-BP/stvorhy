import { passages } from './coach/notes.ts'
import { at, midi, noteName, step, type Cue, type Frame } from './audio/core.ts'

// Compare the two signals at the captured frame, even when input compensation
// puts that frame a little behind the transport. Never compare the guide to itself.
export function pitchReading(voice: Frame | undefined, guide: Frame[] | undefined, time: number, a4: number) {
  const target = at(guide, voice?.t ?? time)
  const nearest =
    !!voice?.hz && !voice.harmonic && (voice.confidence ?? 1) >= 0.5
      ? Math.round(100 * (midi(voice.hz, a4) - Math.round(midi(voice.hz, a4))))
      : undefined
  const stableTarget =
    target?.hz &&
    !target.harmonic &&
    (target.confidence ?? 1) >= 0.5 &&
    Math.abs(target.t - (voice?.t ?? time)) <= step * 0.65
  const delta =
    nearest != null && voice?.hz && stableTarget
      ? Math.round(1200 * Math.log2(voice.hz / target.hz))
      : undefined
  return { target, delta, nearest }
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
  return passages(frames ?? [], [-Infinity, Infinity], true).map((n) => {
    const note = Math.round(n.pitch + offset)
    return { t: n.start, end: n.last, note, text: noteName(note) }
  })
}
