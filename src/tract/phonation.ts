import { clamp } from '../audio/core.ts'
import type { Motion } from './inversion.ts'

// Advance a slowed illustrative cycle from the existing audio sample clock.
// No wall timer, and no claim to track the instantaneous glottal phase.
export function advance(phase: number, pitch: number, dt: number) {
  return (phase + clamp(pitch / 180, 0.5, 2.4) * dt) % 1
}

// Compare polygon areas with trapezoidal weights. The spindle and posterior
// aperture have the same area, so morphing between them preserves the ratio.
const positions = Array.from({ length: 25 }, (_, i) => i / 24)
const arc = positions.map((u) => (u === 1 ? 0 : Math.sin(Math.PI * u)))
const integrate = (x: number[]) => (x.reduce((a, b) => a + b, 0) - (x[0] + x[24]) / 2) / 24
const posterior = positions.map((u) => u * u)
const normalize = integrate(arc) / integrate(posterior)

function pulse(angle: number, contact: number) {
  // Partial contact slows both flanks (Zhang et al., Interspeech 2026).
  const a = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)))
  if (a < contact) return Math.cos(a)
  return Math.cos(contact) - 0.2 * (1 - Math.exp((-(a - contact) * Math.sin(contact)) / 0.2))
}

export function foldCycle(m: Motion, phase: number) {
  const active = m.pitch > 0
  // Bounded relative extension, not a muscle load or a patient's fold length.
  const ratio = active ? clamp(m.pitch / 180, 0.45, 2.8) : 1
  const length = clamp(Math.sqrt(ratio), 0.76, 1.32)
  const thickness = clamp((1.18 - 0.56 * m.duty) / length, 0.68, 1.35)
  const tension = clamp(0.5 + Math.log2((length * ratio) ** 2 * thickness) / 7, 0, 1)
  const peak = clamp(17 + 26 * m.area, 15, 33) / length
  const offset = clamp((m.rest - 0.012) * 6 + 0.55 * (m.duty - 0.36), -0.32, 0.6)
  const gap = active ? clamp(m.gap, 0, 0.65) : 1
  const lag = clamp(thickness * 0.93, 0.56, 1.42)
  const contact = Math.acos(offset / Math.PI)
  // At phase zero, both edges have the same excursion. At contact the
  // limiting edge crosses 10% of that excursion above the residual gap.
  const max = Math.cos(lag / 2)
  const floor = (Math.cos(contact) - 0.1 * max) / 0.9
  const t = phase - Math.round(phase)
  const skew = clamp((0.42 - m.duty) * 0.5, -0.16, 0.16)
  const duty = clamp(m.duty, 0.12, 0.78) * (1 + Math.sign(t) * skew)
  const warp = Math.tan((contact - lag / 2) / 2) / Math.tan((Math.PI * duty) / 2)
  const angle = 2 * Math.atan(warp * Math.tan(Math.PI * t))
  const edge = (wave: number) => {
    const opening = Math.max(0, (wave - floor) / (max - floor))
    return positions.map((u, i) => {
      if (!active) return 36 * u + 4 * arc[i]
      // The anterior commissure stays fixed. The asymmetric term moves the
      // widest point along the fold without changing the integrated area.
      const leak = 0.38 * arc[i] + 0.62 * normalize * posterior[i]
      const moving = arc[i] * (1 + offset * (2 * u - 1))
      return peak * (gap * leak + (1 - gap) * opening * moving)
    })
  }
  const lower = edge(pulse(angle + lag / 2, contact))
  const upper = edge(pulse(angle - lag / 2, contact))
  const opening = upper.map((v, i) => Math.min(v, lower[i]))
  return {
    upper,
    lower,
    opening,
    length,
    thickness,
    tension,
    gap,
    aperture: integrate(opening),
  }
}
export type Cycle = ReturnType<typeof foldCycle>
