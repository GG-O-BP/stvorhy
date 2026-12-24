import { SR, clamp, midi, at, pitchFromFrames, type Segment, type Song } from '../../audio/core.ts'
import { spectrum } from '../../audio/fft.ts'
import { mod, chordNames } from '../tools/music.ts'
import { qualities, chordInfo } from '../groove.ts'
import { analyzePcm } from './detection.ts'
export function voicing(symbol: string, octave = 4) {
  const { root, bass, tones } = chordInfo(symbol.trim()),
    base = (octave + 1) * 12
  const classes = tones.map(mod)
  const low = base - 24 + mod(bass)
  const voices = Array.from(new Set(classes))
    .map((n) => base + mod(bass) + mod(n - bass))
    .sort((a, b) => a - b)
  return {
    root: mod(root),
    low,
    voices,
    classes,
    inversions: classes.map(
      (n) => symbol.trim().split('/')[0] + (n !== mod(root) ? '/' + chordNames[n] : ''),
    ),
  }
}
// Rank only supported extensions. A missing root, third or seventh is never filled in as if heard.
export function chordCandidates(samples: Float32Array, range: Segment, offset: number, a4 = 440) {
  const n = 16384,
    step = 0.125
  const energy = new Float64Array(12)
  let bass = -1,
    bassWeight = 0
  const bassVotes = new Float64Array(12)
  const left = Math.max(offset, range[0]),
    right = Math.min(range[1], offset + samples.length / SR, left + 12)
  for (let t = left + Math.min(step, (right - left) * 0.5); t < right; t += step) {
    const bins = spectrum(samples, (t - offset) * SR, n)
    const peaks: { note: number; weight: number }[] = []
    let max = 0
    for (let k = 14; k < Math.min(570, bins.length - 1); k++) {
      const db = bins[k]
      if (db < -61 || db < bins[k - 1] || db <= bins[k + 1]) continue
      const d = clamp((0.5 * (bins[k - 1] - bins[k + 1])) / (bins[k - 1] - 2 * db + bins[k + 1]), -0.5, 0.5)
      const p = midi(((k + d) * SR) / n, a4)
      if (Math.abs(p - Math.round(p)) > 0.4) continue
      const w = 10 ** (db / 20)
      peaks.push({ note: Math.round(p), weight: w })
      max = Math.max(w, max)
    }
    let lowest = true
    for (const { note, weight } of peaks)
      if (weight > max * 0.16) {
        const key = mod(note)
        energy[key] += weight
        if (lowest && note <= 58) bassVotes[key] += Math.sqrt(weight)
        lowest = false
      }
  }
  const total = energy.reduce((a, b) => a + b, 0)
  if (!total) return { options: [], uncertain: true, bass: undefined }
  bassVotes.forEach((v, i) => {
    if (v > bassWeight) {
      bassWeight = v
      bass = i
    }
  })
  if (bassWeight < bassVotes.reduce((a, b) => a + b, 0) * 0.6) bass = -1
  const options: { name: string; score: number; strong: boolean }[] = []
  for (let root = 0; root < 12; root++)
    for (const [suffix, steps] of Object.entries(qualities)) {
      const weights = steps.map((k) => energy[mod(k + root)] / total)
      const coverage = weights.reduce((a, b) => a + b, 0)
      const complete = weights.every((v) => v > 0.066)
      if ((steps.length > 3 && !complete) || coverage < 0.45 || weights[0] < 0.04) continue
      const score =
        coverage -
        weights.filter((x) => x < 0.066).length * 0.18 +
        (bass === root ? 0.055 : 0) +
        (bass >= 0 && steps.some((k) => mod(k) === mod(bass - root)) ? 0.055 : 0)
      options.push({
        name: chordNames[root] + suffix + (bass !== -1 && bass !== root ? '/' + chordNames[bass] : ''),
        score,
        strong: complete && coverage > 0.79,
      })
    }
  options.sort((a, b) => b.score - a.score)
  const uncertain = !options[0]?.strong || (!!options[1] && options[0].score - options[1].score < 0.04)
  return { options: options.slice(0, uncertain ? 4 : 2), uncertain, bass: bass < 0 ? undefined : bass }
}
export function swapLead(
  song: Song,
  r: Segment,
  offset: number,
  mode: 'swap' | 'exclude',
  chorus: Float32Array | null | undefined = song.backingVocals,
) {
  const { guide, backing } = song
  if (
    !guide ||
    !(r[1] > r[0]) ||
    (mode === 'swap' && (!backing || !chorus || Math.abs(backing.length - chorus.length) > 1))
  )
    return
  let first = Math.max(0, Math.round((r[0] - guide.start) * SR)),
    last = Math.min(guide.samples.length, Math.round((r[1] - guide.start) * SR))
  if (first >= last) return
  let samples = guide.samples,
    bed = backing,
    choir = chorus ?? undefined
  const moved = mode === 'swap'
  const atStart = Math.round((guide.start - offset) * SR)
  if (moved && backing && chorus) {
    // Synthesized and decoded tracks can round the final timestamp in opposite directions.
    const available = Math.min(backing.length, chorus.length) - atStart
    if (first + atStart < -1 || last > available + 1) return
    first = Math.max(first, -atStart)
    last = Math.min(last, available)
    if (last <= first) return
    samples = samples.slice()
    bed = backing.slice()
    choir = new Float32Array(backing.length)
    choir.set(chorus.subarray(0, backing.length))
    for (let i = first; i < last; i++) {
      const j = i + atStart
      const ramp = Math.min(1, (i - first) / 176, (last - i - 1) / 176)
      const delta = (chorus[j] - samples[i]) * 0.5 * (1 - Math.cos(Math.PI * ramp))
      samples[i] += delta
      choir[j] -= delta
      bed[j] -= delta
    }
  }
  const start = guide.start + first / SR
  const local = moved ? analyzePcm(samples.subarray(first, last)) : []
  const frames = guide.frames.map((f) => {
    if (f.t < r[0] || f.t >= r[1]) return f
    const g = at(local, f.t - start)
    return g ? { ...g, t: f.t } : { ...f, hz: 0, confidence: 0 }
  })
  return {
    ...song,
    reference: undefined,
    student: undefined,
    uid: crypto.randomUUID(),
    guide: {
      start: guide.start,
      samples,
      frames,
      pitch: pitchFromFrames(frames),
      diction: moved ? undefined : guide.diction,
    },
    backing: bed,
    backingVocals: choir,
  } satisfies Song
}
