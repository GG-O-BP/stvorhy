import { clamp, SR, type Track } from '../audio/core.ts'
import { analyze } from './estimate.ts'
import { landmarks, type Motion } from './inversion.ts'
import atlas from './atlas.json' with { type: 'json' }

// The stored values describe model poses and level-independent band envelopes.
// A profile is selected explicitly, never identified from a voice.
export const prompts = [
  'a',
  'e',
  'i',
  'o',
  'u',
  'm',
  'ng',
  'slide',
  'airy',
  'clear',
  'soft',
  'strong',
  'speech',
  'sing',
] as const
export type Prompt = (typeof prompts)[number]
export type Pose = {
  shape: Float32Array
  motion: Motion
}
export type Observation = Pose & { spectrum: Float32Array; at: number; level: number }
type Anchor = Pose & { spectrum: Float32Array; level: number }
export type Baseline = {
  created: number
  anchors: Record<Prompt, Anchor>
  low: number
  high: number
  pitch: number
  warp: number
  gains: {
    height: number
    width: number
    velum: number
    port: number
    gap: number
    area: number
    duty: number
  }
}
export type Trace = { created: number; frames: (Pose & { at: number; spectrum: Float32Array })[] }
export type Personal = {
  version: 1
  baseline?: Baseline
  traces: Trace[]
  enabled: boolean
  compare: boolean
  selected: number
}
export const blank: Personal = { version: 1, traces: [], enabled: true, compare: true, selected: 0 }
export const key = 'tract/personal-v1'
const vowels = ['a', 'e', 'i', 'o', 'u'] as const

function quantile(x: number[], q = 0.5) {
  const ordered = x.slice().sort((a, b) => a - b)
  return ordered[Math.round((ordered.length - 1) * q)]
}
function anchor(rows: Observation[]): Anchor {
  const median = (f: (row: Observation) => number) => quantile(rows.map(f))
  const motion = { ...rows[0].motion }
  for (const name of Object.keys(motion) as (keyof Motion)[]) motion[name] = median((row) => row.motion[name])
  // Average a single central cluster of poses, preserving contiguous contours.
  const ordered = [...rows].sort(
    (a, b) => Math.abs(a.motion.pitch - motion.pitch) - Math.abs(b.motion.pitch - motion.pitch),
  )
  const center = ordered.slice(0, Math.ceil(rows.length * 0.8))
  const shape = rows[0].shape.map((_, i) => center.reduce((s, r) => s + r.shape[i], 0) / center.length)
  const spectrum = rows[0].spectrum.map((_, i) => median((r) => r.spectrum[i]))
  return { shape, spectrum, motion, level: median((r) => r.level) }
}

// Approximate frequency-axis normalization on the 125-Hz bands. Never warp
// the microphone signal, transport clock, F0 or pitch track.
function similarity(x: Float32Array, y: ArrayLike<number>, scale = 1) {
  let xx = 0,
    xy = 0,
    yy = 0
  for (let j = 0; j < y.length; j++) {
    const k = (j + 1) * scale - 1
    if (k < 0 || k > x.length - 1) continue
    const i = Math.floor(k)
    const a = x[i] + (k - i) * ((x[i + 1] ?? x[i]) - x[i])
    xx += a * a
    xy += a * y[j]
    yy += y[j] * y[j]
  }
  return xy / Math.sqrt(xx * yy || 1)
}
function fitWarp(anchors: Baseline['anchors']) {
  let best = -Infinity,
    warp = 1
  for (let i = -6; i <= 9; i++) {
    const scale = 1 + i * 0.02
    const score =
      vowels.reduce(
        (sum, v) =>
          sum + Math.max(...atlas.bank[v].spectra.map((y) => similarity(anchors[v].spectrum, y, scale))),
        0,
      ) / 5
    const regularized = score - (scale - 1) ** 2
    if (regularized > best) {
      best = regularized
      warp = scale
    }
  }
  return warp
}

export function calibrate(steps: Observation[][]): Baseline {
  if (steps.length !== prompts.length || steps.some((x) => x.length < 5))
    throw Error('Incomplete calibration')
  const anchors = Object.fromEntries(
    prompts.map((name, i) => [name, anchor(steps[i])]),
  ) as Baseline['anchors']
  const rows = steps.flat()
  const hz = rows.map((r) => r.motion.pitch)
  const pitch = quantile([
    ...vowels.map((v) => anchors[v].motion.pitch),
    anchors.speech.motion.pitch,
    anchors.sing.motion.pitch,
  ])
  // Shrink the gain towards one when a cue has little measurable contrast.
  function gain(x: number[], span: number) {
    const range = quantile(x, 0.94) - quantile(x, 0.06)
    return range < span * 0.12 ? 1 : clamp(1 + (0.35 * (span - range)) / (span + range), 0.85, 1.2)
  }
  const range = (f: (x: Observation) => number, span: number) => gain(rows.map(f), span)
  return {
    created: Date.now(),
    anchors,
    pitch,
    low: quantile(hz, 0.03),
    high: quantile(hz, 0.97),
    warp: fitWarp(anchors),
    gains: {
      height: range((x) => x.shape[1], 1.1),
      width: range((x) => landmarks(x.shape).width, 1.45),
      velum: range((x) => x.shape[19], 0.62),
      port: range((x) => x.motion.port, 0.65),
      gap: range((x) => x.motion.gap, 0.32),
      area: range((x) => x.motion.area, 0.29),
      duty: range((x) => x.motion.duty, 0.27),
    },
  }
}

export function matchVowel(spectrum: Float32Array, base: Baseline) {
  const scores = vowels.map((v) => {
    const personal = similarity(spectrum, base.anchors[v].spectrum)
    const atlasScore = Math.max(...atlas.bank[v].spectra.map((s) => similarity(spectrum, s, base.warp)))
    return 0.78 * personal + 0.22 * atlasScore
  })
  const best = Math.max(...scores)
  const index = scores.indexOf(best)
  const margin = best - Math.max(...scores.filter((_, i) => i !== index))
  return { vowel: vowels[index], weight: clamp((best - 0.52) * 2, 0, 1) * clamp(margin * 12, 0, 1) }
}

// This only changes the drawing. Keep the original observation for later
// comparisons, so a new calibration is applied equally to both layers.
export function relativePose(pose: Pose, base: Baseline): Pose {
  const { gains: g, anchors: a } = base
  const shape = pose.shape.slice()
  const height = clamp((shape[1] - a.a.shape[1]) * (g.height - 1), -0.18, 0.18)
  for (const k of [0, 1, 2, 3, 34, 35, 36, 37, 99, 100, 101, 102, 103, 104, 105]) shape[k * 2 + 1] += height
  const velum = clamp((shape[19] - a.a.shape[19]) * (g.velum - 1), -0.11, 0.11)
  for (let k = 9; k < 16; k++) shape[k * 2 + 1] += (velum * (16 - k)) / 7
  const width = clamp((landmarks(shape).width - landmarks(a.a.shape).width) * (g.width - 1), -0.14, 0.14)
  for (let k = 63; k < 81; k++) shape[k * 2] += width * Math.sin((Math.PI * (k - 62)) / 19)
  const motion = { ...pose.motion }
  const adjust = (name: 'gap' | 'duty' | 'area' | 'port', center: number, lo: number, hi: number) => {
    motion[name] = clamp(center + (motion[name] - center) * g[name], lo, hi)
  }
  adjust('gap', (a.airy.motion.gap + a.clear.motion.gap) / 2, 0, 0.65)
  adjust('duty', (a.airy.motion.duty + a.clear.motion.duty) / 2, 0.12, 0.78)
  adjust('area', (a.soft.motion.area + a.strong.motion.area) / 2, 0.035, 0.65)
  adjust('port', (a.a.motion.port + a.m.motion.port + a.ng.motion.port) / 3, 0, 1)
  // Relative pitch is exclusively for the length and tension illustration.
  const ratio = motion.pitch / base.pitch
  const span = ratio >= 1 ? base.high / base.pitch : base.pitch / base.low
  motion.pitch = 180 * ratio ** clamp(1 / Math.max(0.5, Math.log2(span)), 0.8, 1.15)
  return { shape, motion }
}

export function personalize(row: Pose & { spectrum: Float32Array }, base: Baseline) {
  const { vowel, weight } = matchVowel(row.spectrum, base)
  const target = base.anchors[vowel]
  const live = relativePose(row, base)
  // Retain the current gesture. Use only a weak, vowel-specific prior.
  for (let i = 0; i < live.shape.length; i++) {
    const k = i >> 1
    const movable = (k >= 9 && k < 16) || (k >= 28 && k < 34) || (k >= 54 && k < 99) || k >= 106
    if (movable) live.shape[i] += weight * 0.16 * (target.shape[i] - row.shape[i])
  }
  return { live, reference: weight > 0.08 ? relativePose(target, base) : undefined, vowel }
}

// Ring holds six seconds, sampled in audio time. No frames from a previous
// monitor run or profile may be carried into a snapshot.
export function remember(frames: Trace['frames'], row: Observation) {
  if (frames.length && row.at < frames.at(-1)!.at) frames.length = 0
  if (frames.length && row.at - frames.at(-1)!.at < 0.065) return
  frames.push({ shape: row.shape, motion: row.motion, at: row.at, spectrum: row.spectrum })
  while (frames[0].at < row.at - 6) frames.shift()
}
export function snapshot(frames: Trace['frames']): Trace | undefined {
  if (frames.length < 5) return
  const start = frames[0].at
  return {
    created: Date.now(),
    frames: frames.map(({ at, shape, motion, spectrum }) => ({ at: at - start, shape, motion, spectrum })),
  }
}
export function frameAt(trace: Trace, elapsed: number) {
  const frames = trace.frames
  if (elapsed < 0 || !frames.length) return
  let lo = 0,
    hi = frames.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid].at <= elapsed) lo = mid
    else hi = mid
  }
  const f = frames[lo]
  const next = frames[lo + 1]
  if (!next || next.at - f.at > 0.16) return elapsed - f.at <= 0.16 ? f : undefined
  const w = (elapsed - f.at) / (next.at - f.at)
  const motion = { ...f.motion }
  for (const k of Object.keys(motion) as (keyof Motion)[]) motion[k] += w * (next.motion[k] - motion[k])
  return {
    motion,
    at: elapsed,
    shape: f.shape.map((x, i) => x + w * (next.shape[i] - x)),
    spectrum: f.spectrum.map((x, i) => x + w * (next.spectrum[i] - x)),
  }
}

// Render a selected segment of an existing student track locally. Its start
// offset belongs to the song clock, while samples are track relative.
export function fromTrack(track: Track, start: number, gate: number) {
  const frames: Trace['frames'] = []
  for (const f of track.frames) {
    const time = f.t - track.start
    if (time < start || f.leak || !f.hz || f.level < gate) continue
    if (time > start + 6) break
    if (frames.length && time - frames.at(-1)!.at < 0.065) continue
    const end = Math.round(time * SR)
    const m = analyze(track.samples, end, f.hz)
    if (m && m.strength >= 0.12)
      frames.push({ at: time, shape: m.shape, motion: m.motion, spectrum: m.spectrum })
  }
  return snapshot(frames)
}
