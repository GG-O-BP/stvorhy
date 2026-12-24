import { clamp, midi, step, type Frame } from '../audio/core.ts'
import type { Pen } from './cues.ts'

export type VoiceInk = 'breath' | 'ribbon' | 'grain' | 'line'

// The centre is always pitch. The two edges are the same RMS measurement,
// reflected so that a crescendo can never look like a rise in pitch.
export function spread(level: number, height: number) {
  return clamp(height * 0.145, 12, 74) * clamp((level + 60) / 54, 0, 1) ** 2.15
}

export function drawInk(
  c: Pen,
  frames: Frame[],
  x: (t: number) => number,
  y: (m: number) => number,
  tune: number,
  left: number,
  right: number,
  height: number,
  style: VoiceInk,
  guide: boolean,
) {
  if (style === 'line' || right <= left || height < 48) return
  c.save()
  const color = guide ? '#ecf1ee' : '#dbff78'
  c.fillStyle = color
  c.globalAlpha = style === 'ribbon' ? (guide ? 0.18 : 0.38) : guide ? 0.36 : 0.84
  const base = style === 'breath' ? c.getTransform() : undefined
  const gradient = base && c.createLinearGradient(0, -1, 0, 1)
  if (gradient) {
    for (const i of [-1, -0.64, -0.32, 0, 0.32, 0.64, 1]) {
      const alpha = ['ed', '98', '57', '06'][Math.round(Math.abs(i) * 3)]
      gradient.addColorStop(0.5 + i * 0.5, (Math.abs(i) > 0.4 && !guide ? '#44b99a' : color) + alpha)
    }
  }
  let prev: Frame | undefined,
    prevX = 0,
    prevY = 0,
    prevR = 0,
    last = -Infinity
  const stride = style === 'grain' ? 3 : 1
  // Step in screen space. Decimation caps the paint cost at one column per
  // CSS pixel, even in an overview of a long take. Never bridge a lost packet.
  for (const f of frames) {
    if (!(f.hz > 0) || !Number.isFinite(f.hz + f.level) || f.harmonic || (f.confidence ?? 1) < 0.5) {
      prev = undefined
      continue
    }
    const xx = x(f.t),
      yy = y(midi(f.hz, tune)),
      radius = spread(f.level, height)
    if (prev && xx > prevX && f.t - prev.t <= step * 1.6 && Math.abs(Math.log2(f.hz / prev.hz)) < 5 / 12) {
      const end = Math.min(right, xx)
      for (let u = Math.max(last + stride, Math.ceil(Math.max(prevX, left))); u <= end; u += stride) {
        last = u
        const mix = (u - prevX) / (xx - prevX),
          v = prevY + (yy - prevY) * mix,
          r = prevR + (radius - prevR) * mix
        if (r < 1.5) continue
        if (base && gradient) {
          // Compose translate(u,v) and scale(1,r) with the plot transform.
          // Saving the entire clip/style stack per pixel dominates long traces.
          const { a, b, c: skew, d, e, f: offset } = base
          c.setTransform(a, b, skew * r, d * r, e + a * u + skew * v, offset + b * u + d * v)
          c.fillStyle = gradient
          c.fillRect(0, -1, u % 3 === 0 ? 0.53 : 1, 2)
          if (u % 3 === 0) {
            c.setTransform(a, b, skew, d, e, offset)
            c.fillStyle = color
            c.fillRect(u, v - r, 1, 1.35)
            c.fillRect(u, v + r, 1, 1.35)
          }
        } else if (style === 'grain') {
          for (let d = (u % 2) * 2; d < r; d += 4) {
            c.fillRect(u, v + d, 1.3, 1.3)
            c.fillRect(u, v - d, 1.3, 1.3)
          }
        } else c.fillRect(u, v - r, 1, 2 * r)
      }
    }
    prev = f
    prevX = xx
    prevY = yy
    prevR = radius
  }
  c.restore()
}
