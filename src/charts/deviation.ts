import { frameReader, step, type Frame } from '../audio/core.ts'
import { pitchDelta } from '../phrase.ts'
import type { Pen } from './cues.ts'

// These coordinates depend only on the height available, never on the
// register, current note, horizontal zoom or pitch of an earlier take.
export function deviationScale(top: number, bottom: number) {
  const zero = (top + bottom) / 2
  const radius = (bottom - top) / 2
  const padding = Math.min(9, radius * 0.35)
  const unit = (radius - padding) / 100
  return { zero, y: (cents: number) => zero - cents * unit, padding }
}

type Scale = ReturnType<typeof deviationScale>

export function drawDeviations(
  c: Pen,
  guide: Frame[],
  frames: Frame[],
  x: (time: number) => number,
  scale: Scale,
  color: string,
  previous: boolean,
  demo: boolean,
) {
  if (!guide.length || !frames.length) return
  const targetAt = frameReader(guide)
  const solid = new Path2D()
  let thin: Path2D | undefined
  let edge: Path2D | undefined
  let last: Frame | undefined
  let lastX = 0,
    lastY = 0,
    lastThin = false
  let above = -Infinity,
    below = -Infinity
  for (const f of frames) {
    const delta = pitchDelta(f, targetAt(f.t))
    if (delta == null) {
      last = undefined
      continue
    }
    const xx = x(f.t)
    if (Math.abs(delta) > 100) {
      // Leave the ±100 lines for genuine semitones. Do not join a jump
      // through zero or let a large miss spill into the other charts.
      last = undefined
      if (xx - (delta > 0 ? above : below) < 13) continue
      if (delta > 0) above = xx
      else below = xx
      const direction = Math.sign(delta)
      const tip = scale.y(direction * 100) - direction * scale.padding * 0.45
      const size = Math.min(3.5, scale.padding * 0.65)
      edge ??= new Path2D()
      edge.moveTo(xx - size, tip + direction * size)
      edge.lineTo(xx, tip)
      edge.lineTo(xx + size, tip + direction * size)
      continue
    }
    const yy = scale.y(delta)
    const provisional = !previous && !demo && f.confidence == null
    const join = last && f.t - last.t <= step * 1.5
    const path = provisional || (join && lastThin) ? (thin ??= new Path2D()) : solid
    if (!join) path.moveTo(xx, yy)
    else if (provisional !== lastThin) path.moveTo(lastX, lastY)
    path.lineTo(xx, yy)
    // Resume the confirmed path at the end of a provisional run.
    if (join && lastThin && !provisional) solid.moveTo(xx, yy)
    last = f
    lastX = xx
    lastY = yy
    lastThin = provisional
  }
  c.strokeStyle = color
  c.lineCap = 'round'
  c.lineJoin = 'round'
  if (previous) c.setLineDash([3, 4])
  c.lineWidth = previous ? 1.8 : 2.5
  c.stroke(solid)
  if (previous) c.setLineDash([])
  if (thin) {
    c.lineWidth = 1.35
    c.stroke(thin)
  }
  if (edge) {
    c.lineWidth = previous ? 1.3 : 1.9
    c.stroke(edge)
  }
}
