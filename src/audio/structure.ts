import banks from './melBanks.json' with { type: 'json' }
import { transform } from './fft.ts'
import { clamp, type Cue, type Frame, type Segment } from './core.ts'

export const structureNames = ['쉼', '벌스', '후렴', '인트로', '아웃트로', '간주', '브리지']
export type Sections = {
  bound: Float32Array
  label: Float32Array
  grid: number[]
  beats: number[]
  bars: number[]
  bpm: number
}
export type Region = { name: string; range: Segment }
function bands(
  signal: Float32Array,
  start: number,
  power: boolean,
  dst: Float32Array,
  offset: number,
  stride: number,
) {
  const fft = transform(1024),
    spec = fft.forward(signal, start)
  const bank = power ? banks.section : banks.beat
  for (let k = 0; k < bank.length; k++) {
    const row = bank[k]
    let sum = 0
    for (let j = 1, i = row[0] * 2; j < row.length; j++, i += 2) {
      const p = spec[i] * spec[i] + spec[i + 1] * spec[i + 1]
      sum += row[j] * (power ? p : Math.sqrt(p))
    }
    dst[offset + k * stride] = power ? 10 * Math.log10(Math.max(1e-10, sum)) : Math.log1p((1000 / 32) * sum)
  }
}
function reflect(x: Float32Array) {
  const pad = new Float32Array(x.length + 1024)
  pad.set(x, 512)
  for (let i = 1; i <= 512; i++) {
    pad[512 - i] = x[i]
    pad[511 + x.length + i] = x[x.length - 1 - i]
  }
  return pad
}
export function beatFeatures(x: Float32Array) {
  const padded = reflect(x),
    frames = Math.floor(x.length / 441) + 1,
    data = new Float32Array(frames * 128)
  for (let i = 0; i < frames; i++) bands(padded, i * 441, false, data, i * 128, 1)
  return data
}
export function sectionFeatures(x: Float32Array, beats: number[]) {
  const data = new Float32Array(beats.length * 4096),
    window = new Float32Array(16382)
  beats.forEach((t, k) => {
    const from = Math.floor(t * 22050) - 8191
    for (let n = 0; n < window.length; n++) window[n] = x[clamp(from + n, 0, x.length - 1)]
    const padded = reflect(window)
    for (let i = 0; i < 64; i++) bands(padded, i * 256, true, data, k * 4096 + i, 64)
  })
  return data
}
export function localPeaks(x: Float32Array) {
  const peaks: number[] = []
  for (let i = 1; i < x.length - 1; i++) {
    if (x[i] <= 0 || x[i - 1] >= x[i] || x[i + 1] > x[i]) continue
    const last = peaks.at(-1)
    if (last !== undefined && i - last < 7) {
      if (x[i] > x[last]) peaks[peaks.length - 1] = i
    } else peaks.push(i)
  }
  return peaks.map((t) => t / 50)
}
export function segment(input: Sections, duration: number, window: number, merge: boolean) {
  const { grid, bound, label } = input
  const mid = Array.from(bound, (_, i) => (grid[i] + grid[i + 1]) / 2)
  const cuts = [0]
  for (let i = 1; i < mid.length - 1; i++) {
    if (bound[i] <= 0 || mid[i] < 0.8 || mid[i] > duration - 0.8) continue
    let best = true
    for (let j = i - 1; j >= 0 && mid[i] - mid[j] < window; j--) if (bound[j] >= bound[i]) best = false
    for (let j = i + 1; j < mid.length && mid[j] - mid[i] < window; j++) if (bound[j] > bound[i]) best = false
    if (best) cuts.push(i + 1)
  }
  cuts.push(grid.length)
  const result: Region[] = []
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1],
      end = cuts[i]
    const votes = Array(7).fill(0)
    for (let j = start; j < end; j++) {
      let win = 0
      for (let k = 1; k < 7; k++) if (label[7 * j + k] > label[7 * j + win]) win = k
      votes[win]++
    }
    const name = structureNames[votes.indexOf(Math.max(...votes))]
    const from = start ? mid[start - 1] : 0,
      to = end === grid.length ? duration : mid[end - 1]
    const prev = result.at(-1)
    if (merge && prev?.name === name) prev.range[1] = to
    else result.push({ name, range: [from, to] })
  }
  return result
}

// Prefer typed breath marks and punctuation to a detector gap. The result is a phrase suggestion.
export function lyricPhrases(cues: Cue[], frames: Frame[], duration: number) {
  const phrases: Region[] = []
  const starts = cues.filter((c) => c.t >= 0 && c.t < duration)
  if (!starts.length) return phrases
  let a = 0,
    idx = 0
  for (let i = 0; i < starts.length; i++) {
    const c = starts[i],
      next = starts[i + 1],
      stop = next?.t ?? duration
    let last = c.t,
      voiced = false
    while (idx < frames.length && frames[idx].t < stop) {
      const f = frames[idx++]
      if (f.t >= c.t && f.hz > 0 && !f.harmonic && (f.confidence ?? 1) > 0.5) {
        last = f.t
        voiced = true
      }
    }
    const mark = /숨|들숨|호흡|끊/.test(c.breath ?? '') || /[.,!?…。，、]$/.test(c.original ?? c.text)
    if (
      !next ||
      mark ||
      (stop - starts[a].t > 1.4 &&
        ((voiced && stop - last > 0.35) || (!voiced && stop - c.t > 1.25) || stop - starts[a].t >= 8))
    ) {
      const text = starts
        .slice(a, i + 1)
        .map((t) => t.original || t.text)
        .join('')
        .slice(0, 38)
      const from = Math.max(0, starts[a].t - 0.28),
        to = Math.min(duration, voiced ? Math.min(stop, last + 0.4) : stop)
      if (to - from >= 0.2) phrases.push({ name: text || '가사', range: [from, to] })
      a = i + 1
    }
  }
  return phrases
}
