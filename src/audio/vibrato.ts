import type { Frame } from './core.ts'

function estimate(frames: Frame[], last: number, gate: number, lookBack: boolean) {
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
      a.level < gate ||
      b.boundary === 'start' ||
      b.t <= a.t ||
      b.t - a.t > 0.05 ||
      end.t - a.t > 0.62
    )
      break
    start--
  }
  const span = end.t - frames[start].t
  if (span < 0.4 || last - start < 15) return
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
    if (d > 1.6) return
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
  let best = 0,
    rate = 0
  // Search beyond the accepted band so a slow wobble can't win at its edge.
  for (let hz = 3; hz <= 9.25; hz += 0.25) {
    let a = 0,
      b = 0
    for (let i = 0; i < n; i++) {
      const r = 2 * Math.PI * hz * times[i]
      a += changes[i] * Math.sin(r)
      b += changes[i] * Math.cos(r)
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
  if (fit <= (best > 0.55 ? 1.15 : 1.8)) return
  // Differencing scales the amplitude of a sine by 2 sin(π f Δt).
  // Extending the detection backwards needs a stronger swing (~42 cents).
  if (!lookBack || best <= 0.84 * Math.sin(Math.PI * rate * 0.064)) return { rate, start, sustained: false }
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
  const sustained = (4 * Math.min(a, b)) / n > 0.5 && first * second + firstCos * secondCos > 0.7 * a * b
  return { rate, start, sustained }
}

// Causal preview. Never wait for another microphone packet.
export function vibrato(frames: Frame[], gate = -Infinity) {
  return estimate(frames, frames.length - 1, gate, false)?.rate
}

// Only use the look-back on recorded files. A second overlapping estimate
// must agree before extending the label into the measured part of a cycle.
export function markVibrato(frames: Frame[], gate: number) {
  let prior: ReturnType<typeof estimate>
  for (let i = 0; i < frames.length; i++) {
    const point = frames[i]
    if (i % 3 !== 0) {
      point.vibrato = undefined
      const previous = frames[i - 1]
      if (
        point.hz &&
        point.level >= gate &&
        previous?.hz &&
        point.boundary !== 'start' &&
        point.t > previous.t &&
        point.t - previous.t <= 0.05 &&
        Math.abs(12 * Math.log2(point.hz / previous.hz)) <= 1.6
      )
        point.vibrato = previous.vibrato
      continue
    }
    const fit = estimate(frames, i, gate, true)
    point.vibrato = fit?.rate
    if (fit?.sustained && prior?.sustained && Math.abs(fit.rate - prior.rate) <= 0.75) {
      for (let j = i - 1; j >= fit.start && point.t - frames[j].t <= 0.45; j--) {
        if (frames[j].vibrato == null) frames[j].vibrato = fit.rate
      }
    }
    prior = fit
  }
}
