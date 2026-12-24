import { clamp, db, midi, step, SR, type Track, type Segment, type Song, type Cue } from '../../audio/core.ts'
import { selectedFrames, voiced, percentile } from '../analysis.ts'
import { takeMix } from '../../audio/mix.ts'
import { spectrum } from '../../audio/fft.ts'
import { bend } from './expression.ts'
import { regionCues, cueMatches } from '../tools/words.ts'
import { excerpt } from '../listening.ts'
type Zone = { range: Segment; kind: 'consonant' | 'pause'; text: string }
export function transitions(track: Track, cues: Cue[], r: Segment) {
  const zones: Zone[] = []
  cues.forEach((c, i) => {
    const d = track.diction?.[i]
    const actual =
      d?.parts?.filter((v) => v && v.evidence >= 0.15 && v.consonant != null && v.vowel != null) ?? []
    const spans = actual.length
      ? actual
      : [d && d.evidence >= 0.15 && d.consonant != null && d.vowel != null ? d : c]
    for (const boundary of spans) {
      const u = boundary?.consonant,
        v = boundary?.vowel
      if (u != null && v != null && v > u && u < r[1] && v > r[0])
        zones.push({ range: [u, v], kind: 'consonant', text: c.text })
    }
    if ((c.breath || c.alternate) && c.t >= r[0] && c.t < r[1]) {
      const fs = selectedFrames(track.frames, [c.t - 0.75, c.t])
      const start = fs.filter(voiced).at(-1)?.t
      zones.push({
        range: [Math.min(c.t, Math.max(0, start == null ? c.t - 0.25 : start + step)), c.t],
        kind: 'pause',
        text: c.text,
      })
    }
  })
  return zones
}
export function safePunch(track: Track, cues: Cue[], t: number, limits: Segment) {
  const near = transitions(track, cues, [t - 0.75, t + 0.75])
  const hit = near.filter((z) => z.range[0] - 0.015 <= t && z.range[1] + 0.015 >= t)
  let first = t,
    last = t
  for (let i = 0; i <= near.length; i++) {
    for (const {
      range: [a, b],
    } of near) {
      if (a <= last + 0.015 && b >= first - 0.015) {
        first = Math.min(first, a)
        last = Math.max(last, b)
      }
    }
  }
  return { hit, earlier: clamp(first - 0.025, ...limits), later: clamp(last + 0.025, ...limits) }
}
export function perNote(
  track: Track,
  r: Segment,
  note: Segment,
  goal: number,
  a4: number,
  mix: number,
  protect: Segment[],
) {
  const x = excerpt(track, r)
  if (!x) return
  const margin = Math.min(0.13, 0.22 * (note[1] - note[0]))
  const edits = selectedFrames(track.frames, note).filter(
    (f) =>
      voiced(f) &&
      !f.leak &&
      f.peak < -0.2 &&
      f.t >= note[0] + margin &&
      f.t + step <= note[1] - margin &&
      !protect.some(([a, b]) => f.t < b && f.t + step > a),
  )
  const shift = clamp(goal - percentile(edits.map((f) => midi(f.hz, a4))), -6, 6)
  const amount = Number.isFinite(shift) ? shift * mix : 0
  const y = amount
    ? bend(
        x,
        r[0],
        edits.map((f) => ({ t: f.t, shift: amount, hz: f.hz })),
      )
    : x
  for (const [a, b] of protect) {
    const from = clamp(Math.round((a - r[0]) * SR), 0, x.length),
      end = clamp(Math.round((b - r[0]) * SR), 0, x.length)
    if (y !== x && end > from) y.set(x.subarray(from, end), from)
  }
  return { x, y, shift, amount, evidence: edits.length, changed: y.some((v, i) => v !== x[i]) }
}
export type MatchPoint = {
  id: string
  source: number
  target: number
  kind: 'start' | 'vowel' | 'end'
  word: string
}
export function correspondences(a: Track, b: Track, cues: Cue[], r: Segment, previous: Cue[] = cues) {
  const out: MatchPoint[] = []
  const matched = cueMatches(previous, cues)
  const used = new Set<string>()
  for (const { cue, i } of regionCues(cues, r, r[1])) {
    const current = a.diction?.[i],
      other = b.diction?.[matched[i]]
    if (!current || !other || matched[i] < 0) continue
    const parts = current.parts?.length && current.parts.length === other.parts?.length
    const left = parts ? current.parts! : [current],
      right = parts ? other.parts! : [other]
    for (const [j, x] of left.entries()) {
      const y = right[j]
      if (!x || !y || x.evidence < 0.15 || y.evidence < 0.15) continue
      for (const k of ['consonant', 'vowel', 'coda'] as const) {
        const u = x[k],
          v = y[k]
        if (u == null || v == null || Math.min(u, v) <= r[0] || Math.max(u, v) >= r[1]) continue
        // The vowel and the start of an unprefixed mora can be the same sample.
        const pair = Math.round(u * SR) + '/' + Math.round(v * SR)
        if (used.has(pair)) continue
        used.add(pair)
        out.push({
          id: i + '.' + j + k,
          word: (cue.original ?? cue.text) + (left.length > 1 ? ' · ' + (j + 1) : ''),
          source: v,
          target: u,
          kind: k === 'consonant' ? 'start' : k === 'coda' ? 'end' : 'vowel',
        })
      }
    }
  }
  return out
}
export const matchTime = (p: MatchPoint, strength: number, locks: string[], preserved: string[]) => {
  const fraction = locks.includes(p.id) ? 1 : preserved.includes(p.id) ? 0 : strength
  return p.source + (p.target - p.source) * fraction
}
export function alignMap(
  points: MatchPoint[],
  strength: number,
  locks: string[],
  preserved: string[],
  r: Segment,
) {
  const sourceToDest: Segment[] = [[r[0], r[0]]]
  for (const p of [...points].sort((a, b) => a.source - b.source)) {
    const t = matchTime(p, strength, locks, preserved)
    const [s0, t0] = sourceToDest.at(-1)!
    if (!Number.isFinite(t + p.source) || p.source <= r[0] || p.source >= r[1]) return
    if (Math.round(s0 * SR) === Math.round(p.source * SR) && Math.round(t0 * SR) === Math.round(t * SR))
      continue
    sourceToDest.push([p.source, t])
  }
  sourceToDest.push([r[1], r[1]])
  if (
    sourceToDest.some(
      ([s, t], i) =>
        i &&
        (Math.round(s * SR) <= Math.round(sourceToDest[i - 1][0] * SR) ||
          Math.round(t * SR) <= Math.round(sourceToDest[i - 1][1] * SR)),
    )
  )
    return
  return sourceToDest
}
// Short synthesis grains keep their local pitch. The output clock drives
// the source-centre interpolation; only this scratch copy is time-aligned.
export function elastic(x: Float32Array, base: number, map: Segment[]) {
  if (map.every(([a, b]) => a === b)) return x.slice()
  const y = new Float32Array(x.length),
    w = new Float32Array(x.length)
  const half = 640,
    hop = 224
  let seg = 1
  for (let k = 0; k < x.length + half; k += hop) {
    const t = base + k / SR
    while (seg + 1 < map.length && map[seg][1] < t) seg++
    const [a, b] = map[seg - 1],
      [c, d] = map[seg]
    const from = a + ((t - b) * (c - a)) / (d - b)
    let src = Math.round((from - base) * SR)
    const radius = Math.min(210, Math.round(SR * Math.min(Math.abs(t - b), Math.abs(d - t)) * 0.3))
    if (
      k >= half &&
      src >= half + radius &&
      src + half + radius < x.length &&
      k + half < x.length &&
      Math.abs(src - k) > 2
    ) {
      let score = -Infinity,
        chosen = src
      for (let delta = -radius; delta <= radius; delta += 3) {
        let xy = 0,
          xx = 0
        for (let j = -half + 100; j < hop; j += 10) {
          const v = x[src + j + delta]
          xy += v * y[k + j]
          xx += v * v
        }
        const sim = xy / Math.sqrt(1e-8 + xx) - 0.00002 * Math.abs(delta)
        if (sim > score) {
          score = sim
          chosen = src + delta
        }
      }
      src = chosen
    }
    for (let j = -half; j < half; j++) {
      if (k + j < 0 || k + j >= x.length || src + j < 0 || src + j >= x.length) continue
      const alpha = 0.5 + 0.5 * Math.cos((Math.PI * j) / half)
      w[k + j] += alpha
      y[k + j] += alpha * x[src + j]
    }
  }
  return y.map((v, i) => (w[i] > 1e-5 ? v / w[i] : x[i]))
}
export type Noise = { range: Segment; kind: 'breath' | 'ess'; word: number }
export function noiseRanges(track: Track, cues: Cue[], r: Segment, gate: number) {
  const out: Noise[] = []
  let i = -1
  for (const f of selectedFrames(track.frames, r)) {
    while (i + 1 < cues.length && cues[i + 1].t <= f.t) i++
    if (f.level < gate || f.peak >= -0.2 || f.leak || [f].some(voiced)) continue
    const bins = spectrum(track.samples, (f.t - track.start) * SR, 1024)
    let power = 0,
      high = 0
    for (let j = 3; j < bins.length; j++) {
      const v = 10 ** (bins[j] / 10)
      power += v
      if ((j * SR) / 1024 >= 4600) high += v
    }
    if (power < 1e-9) continue
    const kind = high / power > 0.32 ? 'ess' : 'breath'
    const word = i + 1 < cues.length && cues[i + 1].t - f.t < 0.14 ? i + 1 : i
    const last = out.at(-1)
    if (last && last.kind === kind && last.word === word && f.t - last.range[1] < step * 0.75)
      last.range[1] = Math.min(r[1], f.t + step)
    else out.push({ range: [f.t, Math.min(f.t + step, r[1])], kind, word })
  }
  return out.filter((x) => x.range[1] - x.range[0] >= 0.03)
}
export function reduceNoise(x: Float32Array, first: number, rows: Noise[], omitted: number[], db: number) {
  const delta = new Float32Array(x.length)
  let low = 0
  for (const [
    index,
    {
      range: [a, b],
      kind,
    },
  ] of rows.entries()) {
    if (omitted.includes(index)) continue
    const i = Math.max(0, Math.round((a - first) * SR)),
      z = Math.min(x.length, Math.round((b - first) * SR))
    low = x[i] ?? 0
    for (let j = i; j < z; j++) {
      low += 0.42 * (x[j] - low)
      const env = clamp(Math.min(j - i, z - 1 - j) / 220, 0, 1)
      delta[j] = (kind === 'ess' ? x[j] - low : x[j]) * env * (1 - 10 ** (-db / 20))
    }
  }
  return { delta, y: x.map((v, i) => v - delta[i]) }
}
export type Levels = { guide: number; student: number; backing: number }
export function mixAudit(song: Song, levels: Levels, offset: number) {
  const v = song.student
  if (!v?.samples.length) return
  const mix = takeMix(song, levels, offset)
  const span = Math.round(SR * 0.125)
  const blocks = [] as {
    range: Segment
    level: number
    peak: number
    contrast?: number
    voice: number
    bed: number
  }[]
  const shift = Math.round((v.start - offset) * SR)
  for (let i = 0; i < mix.length; i += span) {
    let power = 0,
      peak = 0,
      voice = 0,
      bed = 0
    const stop = Math.min(i + span, mix.length)
    for (let k = i; k < stop; k++) {
      power += mix[k] ** 2
      peak = Math.max(peak, Math.abs(mix[k]))
      voice += (v.samples[k] * levels.student) ** 2
      bed += ((song.backing?.[k + shift] ?? 0) * levels.backing) ** 2
    }
    const n = stop - i,
      a = db(Math.sqrt(voice / n)),
      b = db(Math.sqrt(bed / n))
    blocks.push({
      range: [v.start + i / SR, v.start + stop / SR],
      level: db(Math.sqrt(power / n)),
      peak: db(peak),
      voice: a,
      bed: b,
      contrast: voice && bed && a > -70 && b > -75 ? a - b : undefined,
    })
  }
  const loud = [...blocks].sort((a, b) => b.peak - a.peak)[0]
  const buried = blocks.filter((x) => x.contrast != null).sort((a, b) => a.contrast! - b.contrast!)[0]
  return { mix, blocks, loud, buried }
}
export function loopRange(start: number, beats: number, bpm: number): Segment {
  const from = Math.round(start * SR),
    length = Math.round((60 * SR * beats) / bpm)
  return [from / SR, (from + length) / SR]
}
export function barLoop(sources: { samples: Float32Array; start: number; gain: number }[], range: Segment) {
  const first = Math.round(range[0] * SR),
    n = Math.round(range[1] * SR) - first
  if (n <= 0 || n > SR * 30) throw Error('0 – 30 s')
  const out = new Float32Array(n)
  for (const layer of sources) {
    const start = first - Math.round(layer.start * SR)
    for (let j = 0; j < n; j++) out[j] += (layer.samples[start + j] ?? 0) * layer.gain
  }
  let peak = 0
  for (const v of out) peak = Math.max(peak, Math.abs(v))
  const scale = Math.max(1, peak / 0.98)
  for (let j = 0; j < n; j++) out[j] /= scale
  return { samples: out, peak }
}
export function repeatBar(bar: Float32Array, times: number) {
  if (bar.length * times > SR * 180) throw Error('≤180 s')
  const out = new Float32Array(bar.length * times)
  for (let j = 0; j < times; j++) out.set(bar, j * bar.length)
  return out
}
export function barPitch(track: Track, q: Segment) {
  return percentile(
    selectedFrames(track.frames, q)
      .filter(voiced)
      .map((x) => midi(x.hz)),
  )
}
