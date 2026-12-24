import { clamp, midi, step, type Frame } from '../audio/core.ts'
import type { Dynamics } from '../audio/dynamics.ts'
import type { Pen } from './cues.ts'
import type { VoiceInk } from './voiceInk.ts'

// Both the brush and its live tip use the same continuous pressure scale.
// Leave small recording fluctuations alone. Limit the width, not the pitch.
export function pressure(delta: number) {
  const distance = Math.max(0, Math.abs(delta) - 1.5)
  return 1 + Math.sign(delta) * 0.68 * Math.tanh(distance / 7)
}

export function drawLevelMatch(c: Pen, x: number, y: number, height: number, delta: number) {
  const target = clamp(height * 0.036, 6.5, 8.5)
  const radius = target * pressure(delta)
  const circle = (r: number) => {
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
  }
  circle(Math.max(radius, target) + 1.5)
  c.fillStyle = '#10201eef'
  c.fill()
  circle(radius)
  c.fillStyle = '#c3ff72'
  c.fill()
  circle(target)
  c.lineWidth = 1.5
  c.strokeStyle = '#f6fff5'
  c.stroke()
}

type Point = { x: number; y: number; radius: number; target: number }

// Trace both edges in one pass per side. Round the ends of short attacks
// and lean slightly into bends without moving the measured centre line.
function contour(path: Path2D, points: Point[], start: number, end: number, goal: boolean, scale: number) {
  if (end - start < 2) return
  const first = points[start]
  const last = points[end - 1]
  path.moveTo(first.x, first.y)
  for (const side of [-1, 1]) {
    let x = side < 0 ? first.x : last.x
    let y = side < 0 ? first.y : last.y
    for (let j = start; j < end; j++) {
      const i = side < 0 ? j : end - 1 - (j - start)
      const p = points[i]
      const a = points[Math.max(start, i - 2)]
      const b = points[Math.min(i + 2, end - 1)]
      const slope = clamp((b.y - a.y) / (b.x - a.x), -1, 1)
      const taper = Math.sqrt(Math.min(1, 0.08 + Math.min(p.x - first.x, last.x - p.x) / 8))
      const r = (goal ? p.target : p.radius) * scale * side * taper
      const nextX = p.x - 0.15 * r * slope
      const nextY = p.y + r * (1 - 0.17 * Math.abs(slope))
      path.quadraticCurveTo(x, y, (nextX + x) / 2, (nextY + y) / 2)
      x = nextX
      y = nextY
    }
    const tip = side < 0 ? last : first
    path.quadraticCurveTo(x, y, tip.x, tip.y)
  }
  path.closePath()
}

export function drawDynamics(
  c: Pen,
  frames: Frame[],
  x: (t: number) => number,
  y: (note: number) => number,
  tune: number,
  height: number,
  style: VoiceInk,
  guide: boolean,
  levels?: Dynamics,
) {
  if (!frames.length || style === 'line' || height < 24) return
  const scale = clamp(Math.min(height * 0.09, 8 + 0.065 * (x(1) - x(0))), 6, 22)
  const width = (level: number) => 1.7 + scale * clamp((level + 50) / 39, 0, 1) ** 1.8
  const points: Point[] = []
  const body = new Path2D()
  const core = style === 'breath' ? new Path2D() : undefined
  const target = levels && new Path2D()
  let start = 0
  function finish() {
    const end = points.length
    contour(body, points, start, end, false, 1)
    if (core) contour(core, points, start, end, false, 0.62)
    if (target) {
      // Keep the reference aligned to the singer even when the pitches
      // diverge. Silence, dropouts and unreliable mic input break the edge.
      let i = start
      while (i < end) {
        if (!Number.isFinite(points[i].target)) {
          i++
          continue
        }
        const from = i++
        while (i < end && Number.isFinite(points[i].target)) i++
        contour(target, points, from, i, true, 1)
      }
    }
    start = end
  }
  let prev: Frame | undefined
  let level = 0
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    if (!(f.hz > 0) || !Number.isFinite(f.hz + f.level) || f.harmonic || (f.confidence ?? 1) < 0.5) {
      prev = undefined
      continue
    }
    if (!prev || f.t - prev.t > step * 1.6 || Math.abs(Math.log2(f.hz / prev.hz)) >= 5 / 12) {
      finish()
      level = f.level
    } else level += (f.level - level) * Math.min(1, (f.t - prev.t) / 0.055)
    prev = f
    const xx = x(f.t)
    if (points.length > start && xx - points[points.length - 1].x < 0.8) continue
    const delta = levels?.delta[i] ?? NaN
    const goal = levels && Number.isFinite(delta) ? width(levels.target[i]) : NaN
    const radius = Number.isFinite(goal) ? goal * pressure(delta) : width(level)
    points.push({ x: xx, y: y(midi(f.hz, tune)), radius, target: goal })
  }
  finish()
  c.save()
  c.lineJoin = 'round'
  if (core) {
    c.fillStyle = guide ? '#e7f2ff41' : '#60dca5a3'
    c.fill(body)
    c.fillStyle = guide ? '#f6fffe46' : '#caff834a'
    c.fill(core)
  } else if (style === 'grain') {
    c.fillStyle = guide ? '#e7f2ffb8' : '#aaff85d9'
    let last = -Infinity
    for (const p of points) {
      if (p.x - last < 2.5) continue
      last = p.x
      for (let d = 3; d < p.radius; d += 3) {
        c.fillRect(p.x, p.y - d, 1.5, 1.5)
        c.fillRect(p.x, p.y + d, 1.5, 1.5)
      }
    }
  } else {
    c.fillStyle = guide ? '#f2fbff52' : '#a3f382a6'
    c.fill(body)
  }
  if (target) {
    c.lineWidth = 1.15
    c.strokeStyle = '#f0fcf5ce'
    c.stroke(target)
  }
  c.restore()
}
