import { frameIndex, frameReader, step, type Frame } from './core.ts'

// Use the same causal window for the live cursor, seeking and movie frames.
export const dynamicsWindow = 3
const recent = 0.12

function voiced(f: Frame | undefined): f is Frame {
  return (
    !!f &&
    !f.leak &&
    !f.harmonic &&
    (f.confidence ?? 1) >= 0.5 &&
    f.hz > 0 &&
    Number.isFinite(f.hz) &&
    f.level > -60 &&
    f.level <= 0
  )
}

// Use the same tolerance for the contour, cursor and sustained feedback.
export const pitchTolerance = 15
export const levelTolerance = 1.5
export type Dynamics = { delta: Float32Array; target: Float32Array; aligned: Uint8Array }

// Signed differences and concurrent guide levels in dB. Each point
// uses only its own past. Include the lead-in even when zooming or seeking.
// Prefix sums and two moving boundaries keep the cost linear in the window.
export function dynamicsTrace(voice: Frame[], guide: Frame[], visible: Frame[]) {
  const levels: Dynamics = {
    delta: new Float32Array(visible.length).fill(NaN),
    target: new Float32Array(visible.length).fill(NaN),
    aligned: new Uint8Array(visible.length),
  }
  if (!visible.length || !guide.length) return levels
  const first = frameIndex(voice, visible[0].t)
  const base = frameIndex(voice, visible[0].t - dynamicsWindow)
  const length = first - base + visible.length
  const sums = new Float64Array(length + 1)
  const reference = new Float64Array(length + 1)
  const weights = new Float64Array(length + 1)
  const read = frameReader(guide)
  let left = 0,
    split = 0,
    run = 0
  let last = -Infinity
  for (let i = 0; i < length; i++) {
    const v = voice[base + i]
    const g = read(v.t)
    sums[i + 1] = sums[i]
    reference[i + 1] = reference[i]
    weights[i + 1] = weights[i]
    if (!voiced(v) || v.peak >= -0.2 || !voiced(g) || Math.abs(g.t - v.t) > step * 0.65) {
      last = -Infinity
      continue
    }
    const dt = v.t - last
    last = v.t
    if (!(dt > 0) || dt > step * 2.5) {
      run = i + 1
      continue
    }
    sums[i + 1] += (v.level - g.level) * dt
    reference[i + 1] += g.level * dt
    weights[i + 1] += dt
    if (i + base < first) continue
    while (voice[base + left].t < v.t - dynamicsWindow) left++
    while (voice[base + split].t <= v.t - recent) split++
    // Subtract the usual mic/guide gain difference, without carrying an
    // old note into a new attack or scoring silence as a match.
    const now = Math.max(run, split)
    const span = weights[i + 1] - weights[now]
    // Each weight belongs to the interval ending at that frame. Exclude
    // the interval straddling the left edge, even in a zoomed slice.
    const history = weights[split] - weights[left + 1]
    if (history >= 0.36 && span >= 0.045) {
      const k = i + base - first
      levels.delta[k] = (sums[i + 1] - sums[now]) / span - (sums[split] - sums[left + 1]) / history
      levels.target[k] = (reference[i + 1] - reference[now]) / span
      // Saturating frame count. Gaps and withheld readings stay at zero.
      if (
        Math.abs(levels.delta[k]) <= levelTolerance &&
        Math.abs(Math.round(1200 * Math.log2(v.hz / g.hz))) <= pitchTolerance
      ) {
        levels.aligned[k] = Math.min(255, (k ? levels.aligned[k - 1] : 0) + 1)
      }
    }
  }
  return levels
}
