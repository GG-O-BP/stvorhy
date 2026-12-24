import { pitchDelta } from './phrase.ts'
import {
  frameIndex,
  frameReader,
  step,
  type Frame,
  SR,
  clamp,
  type Segment,
  type Track,
} from './audio/core.ts'
import { piano, type Tone } from './coach/piano.ts'

// A tapped note holds for one beat. The same attack times drive the guide,
// metronome and note labels, including two successive taps on the same key.
export function tappedGuide(keys: number[], bpm: number, a4: number, name: string) {
  const beat = 60 / bpm
  const tones: Tone[] = keys.map((note, i) => ({
    note,
    start: 0.24 + i * beat,
    end: 0.24 + (i + 1) * beat,
  }))
  const song = piano(tones, name, a4, 'tap-' + JSON.stringify([keys, bpm, a4]))
  // These are notes, not a transcription. Let the normal guide note picker
  // supply labels in the singer's preferred notation.
  delete song.lyrics
  return song
}

// A tap tends to follow the missed sound. Include the lead-in, but never
// audition silence outside a partial take, even after a manual stop.
export function markedRange(track: Track, t: number, duration: number): Segment | undefined {
  const end = Math.min(duration, track.start + track.samples.length / SR)
  if (end - track.start < 0.06 || t < track.start || t > end) return
  const start = clamp(t - 1.5, track.start, Math.max(track.start, end - 0.75))
  return [start, Math.min(end, t + 0.75)]
}

// Each cue has its own time window. Keep the pitch scale fixed at ±100 ct,
// matching the deviation lane. An outlier gets a chevron, never a flat line.
export function cueTrace(
  guide: Frame[],
  frames: Frame[] | undefined,
  start: number,
  end: number,
  demo: boolean,
) {
  let solid = '',
    thin = '',
    edges = ''
  if (frames && end > start) {
    const target = frameReader(guide)
    let last: Frame | undefined
    let light = false,
      prevX = 0,
      prevY = 0,
      lastAbove = -Infinity,
      lastBelow = -Infinity
    for (let i = frameIndex(frames, start); i < frames.length && frames[i].t < end; i++) {
      const f = frames[i]
      const d = pitchDelta(f, target(f.t))
      if (d == null) {
        last = undefined
        continue
      }
      const x = Math.round(((f.t - start) * 1000) / (end - start)) / 10
      if (Math.abs(d) > 100) {
        if (d > 0 && x - lastAbove > 12) {
          edges += 'M' + x + ' 1l-3 3m3 -3l3 3'
          lastAbove = x
        }
        if (d < 0 && x - lastBelow > 12) {
          edges += 'M' + x + ' 31l-3 -3m3 3l3 -3'
          lastBelow = x
        }
        last = undefined
        continue
      }
      const y = Math.round(160 - d * 1.1) / 10
      const join = last && f.t - last.t <= 1.5 * step
      const estimate = !demo && (f.confidence == null || (!!join && last?.confidence == null))
      const part = join
        ? (light === estimate ? '' : 'M' + prevX + ' ' + prevY) + 'L' + x + ' ' + y
        : 'M' + x + ' ' + y + 'h0.1'
      light = estimate
      if (estimate) thin += part
      else solid += part
      prevX = x
      prevY = y
      last = f
    }
  }
  return { solid, thin, edges }
}
