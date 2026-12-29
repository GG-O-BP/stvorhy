import { clamp } from '../audio/core.ts'
import { features } from './features.ts'
import model from './acoustics.json' with { type: 'json' }

// Decode once, including on WebViews without Float16Array.
function unpack(text: string) {
  const bytes = atob(text)
  return Float32Array.from({ length: bytes.length / 2 }, (_, i) => {
    const bits = bytes.charCodeAt(2 * i) | (bytes.charCodeAt(2 * i + 1) << 8)
    const exponent = (bits >> 10) & 31
    const fraction = bits & 1023
    return (
      (bits & 32768 ? -1 : 1) * (exponent ? (1024 + fraction) * 2 ** (exponent - 25) : fraction * 2 ** -24)
    )
  })
}
const mean = unpack(model.means),
  scale = unpack(model.scales)
const target = unpack(model.target),
  spread = unpack(model.spread)
const center = unpack(model.center),
  axes = unpack(model.axes),
  soft = unpack(model.soft)
const members = model.models.map((net) => net.map(unpack))
const variables = 9

function forward(net: Float32Array[], x: Float32Array) {
  for (let j = 0; j < net.length; j++) {
    const matrix = net[j]
    const y = new Float32Array(model.layers[j])
    let cursor = 0
    for (let k = 0; k < y.length; k++) {
      let s = 0
      for (let i = 0; i < x.length; i++) s += matrix[cursor++] * x[i]
      s += matrix[cursor++]
      y[k] = j + 1 === net.length ? s : s / (1 + Math.exp(-s))
    }
    x = y
  }
  return x
}

export function landmarks(p: Float32Array) {
  // Relative to the hard palate. Neither a pitch lookup nor external head motion.
  const height = p[33] - p[1]
  let score = 0
  for (let i = 0; i < 25; i++) {
    const k = 18 + 2 * Math.floor(i / 4)
    for (let j = 0; j < 2; j++)
      score += soft[2 * i + j] * (p[k + j] + (i % 4) * 0.25 * (p[k + j + 2] - p[k + j]))
  }
  let width = Infinity,
    root = 0,
    wall = 0,
    level = 0
  for (let j = 65; j < 80; j++) {
    const y = p[2 * j + 1],
      x = p[2 * j]
    for (let i = 8; i < 16; i += 2) {
      const t = (y - p[i + 1]) / (p[i + 3] - p[i + 1])
      if (t >= 0 && t <= 1) {
        const back = p[i] + t * (p[i + 2] - p[i])
        if (x - back < width) {
          width = x - back
          wall = back
          root = x
          level = y
        }
      }
    }
  }
  return { height, velum: score, width, wall, root, level }
}

export type Motion = {
  port: number
  gap: number
  duty: number
  area: number
  rest: number
  pitch: number
  folds: number
  velum: number
  throat: number
}

export const resting: Motion = {
  port: 0,
  gap: 0.42,
  duty: 0.44,
  area: 0.3,
  rest: 0.048,
  pitch: 0,
  folds: 0,
  velum: 0,
  throat: 0,
}

export function invert(samples: Float32Array, end: number, pitch: number) {
  if (!(pitch >= 65 && pitch <= 760) || end < 2048 || end > samples.length) return
  let excess = 0
  const input = features(samples, end, pitch).map((v, i) => {
    const z = (v - mean[i]) / scale[i]
    excess += Math.max(0, Math.abs(z) - 3) ** 2
    return clamp(z, -5, 5)
  })
  if (!Number.isFinite(excess)) return
  const predictions = members.map((net) => forward(net, input))
  const avg = target.map((_, i) => predictions.reduce((s, m) => s + m[i], 0) / members.length)
  const values = avg.map((v, i) => target[i] + v * spread[i])
  const trust = clamp(Math.min(pitch / 76, 540 / pitch) / (1 + 0.035 * excess), 0, 1)
  function certainty(i: number) {
    const variance =
      predictions.reduce(
        (s, m) => s + (m[i] - avg[i]) ** 2 + Math.exp(clamp(m[target.length + i], -4, 2)),
        0,
      ) / members.length
    return trust / (1 + 2 * variance)
  }
  const n = values.length - variables
  const shape = center.map((v, i) => {
    for (let j = 0; j < n; j++) v += axes[i * n + j] * values[j + variables]
    return v
  })
  const { height, velum, width } = landmarks(shape)
  // Check the directly inferred gestures against the reconstructed contour.
  const port = clamp(values[0], 0, 1)
  const motion: Motion = {
    port,
    gap: clamp(values[1], 0, 0.65),
    duty: clamp(values[2], 0.12, 0.78),
    area: clamp(values[3], 0.035, 0.65),
    rest: clamp(values[4], -0.034, 0.09),
    pitch,
    folds: Math.min(certainty(1), certainty(2), certainty(3), certainty(4)),
    velum:
      (Math.min(certainty(0), certainty(6)) * (0.6 + 0.4 * certainty(5))) /
      (1 + Math.abs(values[6] - velum) / spread[6]),
    throat:
      Math.min(certainty(7), certainty(8)) / (1 + Math.abs(height - values[7]) + Math.abs(width - values[8])),
  }
  return { shape, motion, trust }
}
