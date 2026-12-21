import { frameIndex, midi, step, type Frame, type Segment } from '../audio/core.ts'
import { pitchCenters } from '../audio/oscillation.ts'
import { centralSpread, percentile, voiced } from './analysis.ts'

type Position = {
  start: number
  end: number
  last: number
  pitch: number
}
export type Passage = Position & {
  level: number
  spread: number
  frames: number
  clipped: number
  drift?: number
}

// Menus and repertoire search need the same boundaries and pitches, but
// none of the per-note drift, spread or level measurements.
export function notePositions(data: Frame[], range: Segment) {
  return segment(data, range, true, (position) => position)
}
export function passages(data: Frame[], range: Segment, navigation = false) {
  return segment(data, range, navigation, (position, { run, pitches, raw }, left, right): Passage => {
    const length = right - left
    const edge = Math.round(length * 0.2)
    const levels: number[] = []
    let clipped = 0
    for (let i = left; i < right; i++) {
      levels.push(run[i].level)
      if (run[i].peak >= -0.2) clipped++
    }
    return {
      ...position,
      frames: length,
      clipped,
      drift:
        length >= 25
          ? 100 *
            (percentile(pitches.slice(right - edge, right)) - percentile(pitches.slice(left, left + edge)))
          : undefined,
      level: percentile(levels),
      spread: 100 * centralSpread(raw.slice(left, right)),
    }
  })
}

// Analysis tolerates a brief uncertain frame. Navigation splits gaps in the
// guide (including repeated pitches) and supports sparse score landmarks.
function segment<T>(
  data: Frame[],
  range: Segment,
  navigation: boolean,
  finish: (
    position: Position,
    source: { run: Frame[]; pitches: number[]; raw: number[] },
    left: number,
    right: number,
  ) => T,
) {
  const notes: T[] = []
  let run: Frame[] = []
  function flush() {
    if (!run.length) return
    if (navigation ? run.at(-1)!.t - run[0].t < 0.06 - 1e-8 : run.length < 5) {
      run = []
      return
    }
    const raw = run.map((f) => midi(f.hz))
    const pitches = pitchCenters(run, raw)
    const source = { run, pitches, raw }
    let left = 0
    const enough = (a: number, b: number) =>
      navigation ? run[b - 1].t - run[a].t >= 0.06 - 1e-8 : b - a >= 5
    function close(right: number, pitch: number) {
      const start = run[left].t,
        last = run[right - 1].t
      notes.push(finish({ start, last, end: last + step, pitch }, source, left, right))
      left = right
    }
    // The model supplies boundaries, never overwrite measured pitch or user edits.
    if (run.every((f) => f.game)) {
      close(run.length, navigation ? run[0].game!.pitch : percentile(pitches))
      run = []
      return
    }
    // Fit pitch plateaus at quarter-semitone resolution. All pitch states
    // have the same change cost so decoding is linear in phrase length.
    // Keep the unsnapped median for actual measurements and comparisons.
    const smooth = 5
    const y = pitches.map((_, i) => {
      let a = i,
        b = i
      while (a > 0 && i - a < smooth && Math.abs(pitches[a - 1] - pitches[a]) < 0.75) a--
      while (b + 1 < pitches.length && b - i < smooth && Math.abs(pitches[b + 1] - pitches[b]) < 0.75) b++
      let sum = 0
      for (let j = a; j <= b; j++) sum += pitches[j]
      return sum / (b - a + 1)
    })
    const states = Array.from(new Set(y.map((x) => Math.round(x * 4) / 4)))
    const cost = new Float64Array(states.length)
    const path = new Int32Array(states.length)
    const steps = [{ at: 0, prev: 0 }]
    let best = 0
    for (let i = 0; i < y.length; i++) {
      // Fast, discrete steps (including score frames) need less evidence
      // than a gradual slide. Ignore single-frame pitch outliers.
      const jump =
        i > 0 &&
        Math.abs(y[i] - y[i - 1]) >= 0.8 &&
        ((navigation && run[i].t - run[i - 1].t >= step * 2) ||
          (i >= 4 &&
            i + 3 < y.length &&
            Math.abs(pitches[i - 4] - pitches[i - 1]) < 0.1 &&
            Math.abs(pitches[i + 3] - pitches[i]) < 0.1))
      const prior = path[best],
        change = cost[best] + (jump ? 1.35 : 4.5)
      let branch = 0
      for (let j = 0; j < states.length; j++) {
        if (cost[j] > change && run[i].boundary !== 'join') {
          if (!branch) {
            branch = steps.length
            steps.push({ at: i, prev: prior })
          }
          cost[j] = change
          path[j] = branch
        }
        cost[j] += Math.min(1.6, (y[i] - states[j]) ** 2)
        if (cost[j] < cost[best]) best = j
      }
    }
    const cuts: number[] = []
    for (let k = path[best]; k; k = steps[k].prev) cuts.push(steps[k].at)
    cuts.reverse()
    // Merge boundaries inside a continuous glide. Preserve a short plateau
    // when the signal actually stays on it (e.g. a fast chromatic exercise).
    const duration = 14
    for (let i = 0; i + 1 < cuts.length;) {
      const a = cuts[i],
        b = cuts[i + 1]
      if (
        b - a >= duration ||
        Math.abs(pitches[a] - pitches[a - 1]) > 0.75 ||
        Math.abs(pitches[b] - pitches[b - 1]) > 0.75
      ) {
        i++
        continue
      }
      const l = percentile(y.slice(Math.max(0, a - 10), a)),
        r = percentile(y.slice(b, b + 10))
      const middle = percentile(y.slice(a, b))
      if ((middle - l) * (r - middle) < 0) {
        i++
        continue
      }
      const center = (l + r) / 2
      let k = a
      for (let j = a + 1; j <= b; j++) if (Math.abs(y[j] - center) < Math.abs(y[k] - center)) k = j
      if (run[k].boundary === 'join') {
        i++
        continue
      }
      cuts.splice(i, 2, k)
    }
    // After an accepted cut its right side is exactly the next left side.
    // A skipped cut changes the interval, so discard the saved median.
    let nextPitch: number | undefined
    for (let i = 0; i < cuts.length; i++) {
      const pivot = cuts[i],
        right = cuts[i + 1] ?? y.length
      const saved = nextPitch
      nextPitch = undefined
      if (!enough(left, pivot) || !enough(pivot, right)) continue
      const change = Math.abs(y[Math.min(right - 1, pivot + 2)] - y[Math.max(left, pivot - 3)])
      if (!(change >= 0.24)) continue
      const before = saved ?? percentile(pitches.slice(left, pivot))
      const after = percentile(pitches.slice(pivot, right))
      if (Math.abs(after - before) >= 0.55) {
        close(pivot, before)
        nextPitch = after
      }
    }
    if (enough(left, run.length)) close(run.length, nextPitch ?? percentile(pitches.slice(left)))
    run = []
  }
  for (let i = frameIndex(data, range[0]); i < data.length; i++) {
    const f = data[i]
    if (f.t >= range[1]) break
    const silence = f.hz === 0 && f.level <= -96
    const split = silence || (navigation && (f.hz === 0 || !f.harmonic))
    if (!voiced(f)) {
      if (split) flush()
      continue
    }
    const last = run.at(-1)
    if (
      last &&
      ((last.game?.index !== f.game?.index && f.boundary !== 'join') ||
        f.boundary === 'start' ||
        f.t - last.t > (navigation ? 0.09 : 0.072))
    )
      flush()
    run.push(f)
  }
  flush()
  return notes
}
