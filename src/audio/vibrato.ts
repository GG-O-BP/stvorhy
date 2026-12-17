import type { Frame } from './core.ts'

const rates = Array.from({ length: 26 }, (_, i) => 3 + i / 4)
const cacheLimit = 512

// A file's overlapping windows use the same relative timestamps. Reuse
// only exact time differences, so irregular timing is never quantized.
function phaseGrid(times: number[], cache: Map<number, Float64Array>) {
  return times.map((t) => {
    const hit = cache.get(t)
    if (hit) return hit
    const values = new Float64Array(2 * rates.length)
    for (let i = 0; i < rates.length; i++) {
      const phase = 2 * Math.PI * rates[i] * t
      values[2 * i] = Math.sin(phase)
      values[2 * i + 1] = Math.cos(phase)
    }
    if (cache.size < cacheLimit) cache.set(t, values)
    return values
  })
}

function estimate(
  frames: Frame[],
  last: number,
  gate: number,
  fileWindow?: number,
  cache?: Map<number, Float64Array>,
) {
  const end = frames[last]
  if (!end?.hz || end.level < gate) return
  // Live packets and file frames have different cadences. Stay within the
  // current run of voiced pitches and measure time in seconds.
  let start = last
  while (start > 0) {
    const a = frames[start - 1],
      b = frames[start]
    if (
      !a.hz ||
      (fileWindow && Math.abs(12 * Math.log2(b.hz / a.hz)) > 1.6) ||
      a.level < gate ||
      b.boundary === 'start' ||
      b.t <= a.t ||
      b.t - a.t > 0.05 ||
      end.t - a.t > (fileWindow ?? 0.62)
    )
      break
    start--
  }
  const span = end.t - frames[start].t
  if (span < (fileWindow ? 0.35 : 0.4) || last - start < 15) return
  // Pitch changes over ~64 ms preserve a vibrato cycle and suppress the
  // slower melodic contour. A steady slide has constant velocity.
  const notes = frames.slice(start, last + 1).map((f) => 12 * Math.log2(f.hz))
  const lag = Math.round((0.064 * (notes.length - 1)) / span)
  const changes: number[] = [],
    times: number[] = []
  let movement = 0,
    jumps = 0,
    jumpCount = 0
  for (let i = 1; i < notes.length; i++) {
    const d = Math.abs(notes[i] - notes[i - 1])
    if (!fileWindow && d > 1.6) return
    movement += d * d
    if (d >= 0.5) {
      jumps += d * d
      jumpCount++
    }
    if (i >= lag) {
      const a = frames[start + i - lag].t,
        b = frames[start + i].t
      changes.push(((notes[i] - notes[i - lag]) * 0.064) / (b - a))
      times.push((a + b) / 2 - end.t)
    }
  }
  // Exclude alternating flat notes separated by a few abrupt jumps.
  if (jumpCount <= notes.length / 4 && jumps > 0.85 * movement) return
  const n = changes.length,
    mean = changes.reduce((sum, v) => sum + v, 0) / n
  let power = 0
  for (let i = 0; i < n; i++) {
    changes[i] -= mean
    power += changes[i] ** 2 / n
  }
  if (power < 0.06 || power > 4) return
  const phases = cache && cache.size < cacheLimit ? phaseGrid(times, cache) : undefined
  let best = 0,
    rate = 0
  // Search beyond the accepted band so a slow wobble can't win at its edge.
  for (let index = 0; index < rates.length; index++) {
    const hz = rates[index]
    let a = 0,
      b = 0
    if (phases) {
      const j = 2 * index
      for (let i = 0; i < n; i++) {
        a += changes[i] * phases[i][j]
        b += changes[i] * phases[i][j + 1]
      }
    } else {
      for (let i = 0; i < n; i++) {
        const r = 2 * Math.PI * hz * times[i]
        a += changes[i] * Math.sin(r)
        b += changes[i] * Math.cos(r)
      }
    }
    const strength = (2 * Math.hypot(a, b)) / n
    if (strength > best) {
      best = strength
      rate = hz
    }
  }
  // A shallow modulation needs stronger evidence of periodicity.
  if (rate < 3.75 || rate > 8.5 || span * rate < 2 || best <= 0.4) return
  const fit = best ** 2 / power
  if (!fileWindow) return fit > (best > 0.55 ? 1.15 : 1.8) ? { rate, start } : undefined
  // On a recording require a sustained swing of about 38 cents or more.
  // Differencing scales the amplitude of a sine by 2 sin(π f Δt).
  if (fit < 1.35 || best <= 0.76 * Math.sin(Math.PI * rate * 0.064)) return
  // A single attack can dominate the fit. Require both halves to oscillate
  // with a consistent phase before attributing any earlier time to this fit.
  let first = 0,
    second = 0,
    firstCos = 0,
    secondCos = 0
  for (let i = 0; i < n; i++) {
    const phase = 2 * Math.PI * rate * times[i]
    const sin = changes[i] * Math.sin(phase),
      cos = changes[i] * Math.cos(phase)
    if (i < Math.floor(n / 2)) {
      first += sin
      firstCos += cos
    } else {
      second += sin
      secondCos += cos
    }
  }
  const a = Math.hypot(first, firstCos),
    b = Math.hypot(second, secondCos)
  if ((4 * Math.min(a, b)) / n < 0.5 || first * second + firstCos * secondCos < 0.7 * a * b) return
  return { rate, start }
}

// Causal preview. Never wait for another microphone packet.
export function vibrato(frames: Frame[], gate = -Infinity) {
  return estimate(frames, frames.length - 1, gate)?.rate
}

export function markVibrato(frames: Frame[], gate: number) {
  const cache = new Map<number, Float64Array>()
  for (const point of frames) point.vibrato = undefined
  // Prefer a longer fit for steady notes. A shorter one can still establish
  // two cycles between changes in the melody. Each needs its own confirmation.
  for (const fileWindow of [0.62, 0.45]) {
    let prior: ReturnType<typeof estimate>
    for (let i = 0; i < frames.length; i++) {
      // Sample every 48 ms and also check the last voiced frame before a rest.
      const next = frames[i + 1]
      if (i % 3 && next?.hz && next.level >= gate && next.boundary !== 'start') continue
      const fit = estimate(frames, i, gate, fileWindow, cache)
      if (fit && prior && Math.abs(fit.rate - prior.rate) <= 0.75) {
        // Only label the measured run. Do not extrapolate into the next note.
        for (let j = prior.start; j <= i; j++) frames[j].vibrato ??= j < fit.start ? prior.rate : fit.rate
      }
      prior = fit
    }
  }
}
