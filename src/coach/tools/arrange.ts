import { SR, midi, clamp, type Segment, type Track } from '../../audio/core.ts'
import { spectrum } from '../../audio/fft.ts'
import { stretch } from '../../audio/mix.ts'
import { passages } from '../notes.ts'
import { chordNames, mod } from './music.ts'
import type { Mark, Sheet } from '../score.ts'
export function chords(samples: Float32Array, r: Segment, bpm: number, offset: number) {
  const out: { t: number; options: string[]; uncertain: boolean }[] = []
  const beat = 60 / bpm,
    n = 8192
  for (let t = r[0]; t < r[1]; t += beat) {
    const center = Math.round((t + beat * 0.45 - offset) * SR)
    if (center < 0 || center >= samples.length) continue
    const bins = spectrum(samples, center, n),
      energy = new Float64Array(12)
    for (let j = 10; j < 260; j++)
      if (bins[j] >= bins[j - 1] && bins[j] > bins[j + 1] && bins[j] > -70)
        energy[mod(Math.round(midi((j * SR) / n)))] += 10 ** (bins[j] / 36)
    const ranked = Array.from({ length: 24 }, (_, i) => {
      const minor = i >= 12
      return {
        name: chordNames[i % 12] + (minor ? 'm' : ''),
        weight: energy[i % 12] + energy[(i + (minor ? 3 : 4)) % 12] + energy[(i + 7) % 12] * 0.85,
      }
    }).sort((a, b) => b.weight - a.weight)
    const uncertain = ranked[0].weight < 0.01 || ranked[0].weight < ranked[1].weight * 1.08
    if (!out.length || uncertain || ranked[0].name !== out.at(-1)!.options[0] || out.at(-1)!.uncertain)
      out.push({ t, options: ranked.slice(0, 3).map((x) => x.name), uncertain })
  }
  return out
}
export type Anchor = { bar: number; audio: number; skip?: boolean }
export function probeChanges(pairs: Anchor[], audioSeconds: number, duration: number) {
  if (
    pairs.length < 2 ||
    pairs.some(
      (p, i) =>
        !Number.isFinite(p.bar + p.audio) ||
        p.audio < 0 ||
        p.bar < 0 ||
        p.audio > audioSeconds + 1e-6 ||
        p.bar > duration + 1e-6 ||
        (i > 0 && (p.audio - pairs[i - 1].audio < 0.025 - 1e-9 || p.bar - pairs[i - 1].bar < 0.025 - 1e-9)),
    )
  )
    return
  return pairs.slice(1).map((b, i) => {
    const a = pairs[i],
      rate = (b.audio - a.audio) / (b.bar - a.bar)
    return {
      a,
      b,
      rate,
      large: Math.abs(rate - 1) > 0.15,
      outside: !a.skip && (rate < 0.35 - 1e-9 || rate > 1.95 + 1e-9),
    }
  })
}
export async function realign(data: Float32Array, points: Anchor[], duration: number) {
  const sections = probeChanges(points, data.length / SR, duration)
  if (!sections) throw RangeError('대응점 순서와 간격을 확인하세요.')
  if (sections.some((s) => s.outside)) throw RangeError('0.35–1.95×')
  const out = new Float32Array(Math.ceil(duration * SR))
  for (const { a, b } of sections) {
    if (a.skip) continue
    const start = Math.round(a.bar * SR),
      end = Math.round(b.bar * SR)
    const sub = data.slice(Math.round(a.audio * SR), Math.round(b.audio * SR))
    // Seconds were validated above. Independent sample rounding at each
    // boundary can put the effective rate just beyond a supported endpoint.
    const rate = clamp(sub.length / (end - start), 0.35, 1.95)
    const part = await stretch(sub, rate, 0, 'backing')
    out.set(part.subarray(0, end - start), start)
  }
  return out
}
export function draftScore(
  voice: Track,
  r: Segment,
  bpm: number,
  grid: number,
  rests: boolean,
  ties: boolean,
  grace: boolean,
  curve: boolean,
): Sheet {
  const notes: Mark[] = []
  const list = passages(voice.frames, r)
  let ornaments: number[] = []
  for (const v of list) {
    const snap = (t: number) => Math.round(((t - r[0]) * bpm) / 60 / grid) * grid
    const prior = notes.at(-1),
      note = Math.round(v.pitch)
    const start = rests ? Math.max(prior?.end ?? 0, snap(v.start)) : (prior?.end ?? 0)
    const end = start + Math.max(grid, snap(v.end) - snap(v.start))
    if (grace && v !== list.at(-1) && v.end - v.start < 0.12) {
      ornaments.push(clamp(note, 0, 127))
      continue
    }
    if (!ornaments.length && prior && ties && note === prior.note && prior.end === start) {
      prior.end = end
      continue
    }
    notes.push({
      grace: ornaments.length ? ornaments : undefined,
      start,
      end,
      note: clamp(note, 0, 127),
      text: curve
        ? Math.round((v.pitch - note) * 100) + ' ct · ' + Math.round(v.drift ?? 0) + ' ct'
        : undefined,
    })
    ornaments = []
  }
  return {
    title: '♪',
    selected: 0,
    meter: [4, 4],
    tempo: [{ at: 0, bpm }],
    parts: [{ name: 'Vocal', gain: 1, notes }],
  }
}
// Conservative draft reader for straight, five-line treble staves.
// Preserve staff coordinates for visual checks. Durations and accidentals
// require confirmation in the score editor.
export function staffDraft(data: Uint8ClampedArray, w: number, h: number) {
  const ink = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return 0
    const i = (y * w + x) * 4
    return +(data[i + 3] > 100 && data[i] + data[i + 1] + data[i + 2] < 390)
  }
  const lines: number[] = []
  for (let y = 0; y < h; y++) {
    let n = 0
    for (let x = 0; x < w; x += 2) n += ink(x, y)
    if (n > w * 0.19) {
      if (!lines.length || y - lines.at(-1)! > 2) lines.push(y)
      else lines[lines.length - 1] = y
    }
  }
  const staffs: { x: number; y: number; note: number; top: number; d: number }[][] = []
  for (let i = 0; i + 4 < lines.length; i++) {
    const d = (lines[i + 4] - lines[i]) / 4
    if (d < 5 || d > 55 || lines.slice(i, i + 5).some((y, k) => Math.abs(y - lines[i] - k * d) > d * 0.25))
      continue
    const candidates: { x: number; y: number; weight: number; note: number }[] = []
    const rad = Math.round(0.42 * d),
      stride = Math.max(1, Math.floor(d / 5))
    for (let j = -2; j <= 10; j++) {
      const y = Math.round(lines[i + 4] - (j * d) / 2)
      for (let x = Math.floor(w * 0.07); x < w - d; x += stride) {
        let sum = 0,
          n = 0
        for (let yy = -rad; yy <= rad; yy++)
          for (let xx = -rad; xx <= rad; xx++) {
            if (Math.abs((y + yy - lines[i]) / d - Math.round((y + yy - lines[i]) / d)) < 0.13) continue
            sum += ink(x + xx, y + yy)
            n++
          }
        if (n && sum / n > 0.7)
          candidates.push({
            x,
            y,
            weight: sum / n,
            note: 60 + [0, 2, 4, 5, 7, 9, 11][(j + 2) % 7] + 12 * Math.floor((j + 2) / 7),
          })
      }
    }
    const found: typeof candidates = []
    for (const v of candidates.sort((a, b) => b.weight - a.weight))
      if (found.every((z) => Math.abs(z.x - v.x) > d)) found.push(v)
    if (found.length) staffs.push(found.sort((a, b) => a.x - b.x).map((n) => ({ ...n, top: lines[i], d })))
    i += 4
  }
  return staffs
}
