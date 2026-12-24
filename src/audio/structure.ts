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

// At the end, clamping the context can give two consecutive output slices
// the exact same input. Use the rest of that prediction in one pass.
export function* analysisWindows(count: number, stride: number, context: number) {
  const size = stride + 2 * context
  for (let start = 0; start < count; start += stride) {
    const first = Math.max(0, Math.min(count - size, start - context))
    const end = Math.min(count, first + size)
    const stop = end === count ? count : start + stride
    yield { first, end, start, stop }
    if (stop === count) break
  }
}

const magnitudes = new Float64Array(512)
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
  // Adjacent triangular filters share almost all their FFT bins.
  for (let i = 1; i < magnitudes.length; i++) {
    const p = spec[2 * i] * spec[2 * i] + spec[2 * i + 1] * spec[2 * i + 1]
    magnitudes[i] = power ? p : Math.sqrt(p)
  }
  for (let k = 0; k < bank.length; k++) {
    const row = bank[k]
    let sum = 0
    for (let j = 1, i = row[0]; j < row.length; j++, i++) sum += row[j] * magnitudes[i]
    dst[offset + k * stride] = power ? 10 * Math.log10(Math.max(1e-10, sum)) : Math.log1p((1000 / 32) * sum)
  }
}

// Only frames touching an edge need padding. Reflect around the analysis
// window first, then clamp its source coordinates to the song.
function reflected(i: number, length: number) {
  return i < 0 ? -i : i >= length ? 2 * length - 2 - i : i
}

export const beatFrameCount = (x: Float32Array) => Math.floor(x.length / 441) + 1

export function beatFeatures(
  x: Float32Array,
  data = new Float32Array(beatFrameCount(x) * 128),
  edge = new Float32Array(1024),
  first = 0,
) {
  for (let k = 0, i = first; k < data.length; k += 128, i++) {
    const pos = i * 441 - 512
    if (pos >= 0 && pos + edge.length <= x.length) bands(x, pos, false, data, k, 1)
    else {
      for (let j = 0; j < edge.length; j++) edge[j] = x[reflected(pos + j, x.length)] ?? 0
      bands(edge, 0, false, data, k, 1)
    }
  }
  return data
}

// Consume each view before advancing. Reflections are relative to the song,
// never to the current chunk, including the clamped final context.
export function* beatWindows(x: Float32Array) {
  const count = beatFrameCount(x)
  const stride = 1200,
    context = 150
  const mel = new Float32Array(Math.min(count, stride + 2 * context) * 128)
  const edge = new Float32Array(1024)
  let previous = 0,
    filled = 0
  for (const range of analysisWindows(count, stride, context)) {
    const { first, end } = range
    if (filled > first) mel.copyWithin(0, (first - previous) * 128)
    beatFeatures(x, mel.subarray((filled - first) * 128), edge, filled)
    previous = first
    filled = end
    yield { ...range, mel }
  }
}
export function sectionFeatures(
  x: Float32Array,
  beats: number[],
  data = new Float32Array(beats.length * 4096),
) {
  const edge = new Float32Array(1024)
  const size = 16382
  let previous = -Infinity
  beats.forEach((t, k) => {
    const from = Math.floor(t * 22050) - 8191
    const shift = (from - previous) / 256
    for (let i = 0; i < 64; i++) {
      const pos = i * 256 - 512
      const dst = k * 4096 + i
      // Columns 2..61 are independent of the window's reflection. Never
      // round a fractional shift to the grid, even by a single sample.
      const prior = i + shift
      if (Number.isInteger(shift) && i >= 2 && i <= 61 && prior >= 2 && prior <= 61) {
        for (let j = 0; j < 4096; j += 64) data[dst + j] = data[dst + j - 4096 + shift]
      } else if (pos >= 0 && pos + 1024 <= size && from + pos >= 0 && from + pos + 1024 <= x.length) {
        bands(x, from + pos, true, data, dst, 64)
      } else {
        for (let j = 0; j < edge.length; j++)
          edge[j] = x[clamp(from + reflected(pos + j, size), 0, x.length - 1)]
        bands(edge, 0, true, data, dst, 64)
      }
    }
    previous = from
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
