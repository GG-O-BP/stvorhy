import { pitchDelta } from '../phrase.ts'
import { clamp, frameReader, midi, step, type Frame } from '../audio/core.ts'
import { levelTolerance, pitchTolerance, type Dynamics } from '../audio/dynamics.ts'
import type { Pen } from './cues.ts'
import { spread, type VoiceInk } from './voiceInk.ts'

// Leave small recording fluctuations alone. Limit the width, not the pitch.
export function pressure(delta: number) {
  const distance = Math.max(0, Math.abs(delta) - levelTolerance)
  return 1 + Math.sign(delta) * 0.68 * Math.tanh(distance / 7)
}

// A continuous secondary cue when a wide pitch range compresses the gap
// between pitches below a few pixels. Colour never depends on mic gain.
const intonation = Array.from({ length: 101 }, (_, cents) => {
  const near = clamp((cents - pitchTolerance) / (50 - pitchTolerance), 0, 1)
  const far = clamp((cents - 50) / 50, 0, 1)
  return `rgb(${Math.round(195 + 60 * near)},${Math.round(255 - 70 * near - 74 * far)},${Math.round(114 - 12 * near + 18 * far)})`
})

export function pitchInk(cents: number | undefined) {
  return cents == null || !Number.isFinite(cents)
    ? '#c5d9c3'
    : intonation[Math.min(100, Math.round(Math.abs(cents)))]
}

type Point = { x: number; y: number; radius: number; target: number; matched: boolean }

// Trace both edges in one pass per side. Round the ends of short attacks
// and lean slightly into bends without moving the measured centre line.
function contour(
  path: Path2D,
  points: Point[],
  start: number,
  end: number,
  goal: boolean,
  scale: number,
  openEnd: boolean,
) {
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
      // A live trace has no release yet. Show the current pressure up to
      // its rounded tip instead of fading out the last eight pixels.
      const endFade = (last.x - p.x) / (openEnd ? 2 : 8)
      const taper = Math.sqrt(Math.min(1, 0.08 + Math.min((p.x - first.x) / 8, endFade)))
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

// For a duet without a take, interpolate the same symmetric RMS spread as
// drawInk. A few filled paths replace two gradients per screen column.
// Keep edges vertical through fast bends so the level never shifts in time.
function envelope(path: Path2D, points: Point[], start: number, end: number, scale: number) {
  if (end - start < 2) return
  const first = points[start]
  path.moveTo(first.x, first.y - first.radius * scale)
  for (let i = start + 1; i < end; i++) path.lineTo(points[i].x, points[i].y - points[i].radius * scale)
  for (let i = end - 1; i >= start; i--) path.lineTo(points[i].x, points[i].y + points[i].radius * scale)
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
  {
    guide,
    levels,
    tint,
    absolute = false,
  }: {
    guide: boolean
    levels?: Dynamics
    tint?: string
    absolute?: boolean
  },
) {
  if (!frames.length || style === 'line' || height < 24) return
  const pixelsPerSecond = x(1) - x(0)
  const scale = clamp(Math.min(height * 0.09, 8 + 0.065 * pixelsPerSecond), 6, 22)
  // Avoid drawing multiple translucent contours over the same screen pixel.
  const spacing = pixelsPerSecond * step < 0.5 ? 1.2 : 0.8
  const width = (level: number) =>
    absolute ? spread(level, height) : 1.7 + scale * clamp((level + 50) / 39, 0, 1) ** 1.8
  const points: Point[] = []
  const body = new Path2D()
  const core = style === 'breath' ? new Path2D() : undefined
  const inner = core && absolute && new Path2D()
  const target = levels && new Path2D()
  let matched: Path2D | undefined
  let start = 0
  function finish(openEnd = false) {
    const end = points.length
    if (absolute) {
      if (style !== 'grain') envelope(body, points, start, end, 1)
      if (core) envelope(core, points, start, end, 0.66)
      if (inner) envelope(inner, points, start, end, 0.34)
    } else {
      if (style !== 'grain') contour(body, points, start, end, false, 1, openEnd)
      if (core) contour(core, points, start, end, false, 0.62, openEnd)
    }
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
        contour(target, points, from, i, true, 1, openEnd && i === end)
        // Light the inside of the measured contour. Don't widen it.
        if (style !== 'grain') {
          let j = from
          while (j < i) {
            if (!points[j].matched) {
              j++
              continue
            }
            const onset = j++
            while (j < i && points[j].matched) j++
            if (j - onset >= 2)
              contour((matched ??= new Path2D()), points, onset, j, false, 0.92, openEnd && j === end)
          }
        }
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
    if (!prev || !continuous(f, prev)) {
      finish()
      level = f.level
    } else if (absolute) level = f.level
    else level += (f.level - level) * Math.min(1, (f.t - prev.t) / 0.055)
    prev = f
    const xx = x(f.t)
    if (points.length > start && xx - points[points.length - 1].x < spacing) continue
    const delta = levels?.delta[i] ?? NaN
    const goal = levels && Number.isFinite(delta) ? width(levels.target[i]) : NaN
    const radius = Number.isFinite(goal) ? goal * pressure(delta) : width(level)
    points.push({
      x: xx,
      y: y(midi(f.hz, tune)),
      radius,
      target: goal,
      matched: (levels?.aligned[i] ?? 0) >= 3,
    })
  }
  finish(!guide && !!prev)
  c.save()
  c.lineJoin = 'round'
  // A softer voice leaves space up to the white edge. A louder one
  // extends the green fill beyond it.
  if (target) {
    c.fillStyle = '#08141ad4'
    c.fill(target)
  }
  if (inner && core && tint) {
    c.fillStyle = tint + '24'
    c.fill(body)
    c.fillStyle = tint + '35'
    c.fill(core)
    c.fillStyle = tint + '48'
    c.fill(inner)
    c.lineWidth = 0.8
    c.strokeStyle = tint + '50'
    c.stroke(body)
  } else if (core) {
    c.fillStyle = tint ? tint + '57' : guide ? '#e7f2ff41' : '#60dca5a3'
    c.fill(body)
    c.fillStyle = tint ? tint + '5e' : guide ? '#f6fffe46' : '#caff834a'
    c.fill(core)
  } else if (style === 'grain') {
    c.fillStyle = tint ? tint + 'cf' : guide ? '#e7f2ffb8' : '#aaff85d9'
    let last = -Infinity
    for (const p of points) {
      if (p.x - last < 2.5) continue
      last = p.x
      if (levels) c.fillStyle = p.matched ? '#eeff9a' : '#aaff85d9'
      for (let d = 3; d < p.radius; d += 3) {
        c.fillRect(p.x, p.y - d, 1.5, 1.5)
        c.fillRect(p.x, p.y + d, 1.5, 1.5)
      }
    }
  } else {
    c.fillStyle = tint ? tint + '6c' : guide ? '#f2fbff52' : '#a3f382a6'
    c.fill(body)
  }
  if (matched) {
    c.fillStyle = '#aaff7399'
    c.fill(matched)
  }
  if (target) {
    c.lineWidth = 1.25
    c.strokeStyle = '#f0fcf5ef'
    c.stroke(target)
  }
  c.restore()
  return matched
}

// The transport drives the light. Scrubbing, pausing and looping never
// leave a timer running or carry a previous note into the next one.
export function drawMatchLight(
  c: Pen,
  path: Path2D,
  frames: Frame[],
  i: number,
  count: number,
  x: (t: number) => number,
  y: (m: number) => number,
  tune: number,
  time: number,
) {
  if (count < 4) return
  const head = frames[i]
  const power = Math.sqrt(clamp(((count - 3) * step) / 0.32, 0, 1))
  const tip = x(head.t)
  const length = Math.min(100, tip - x(frames[i + 1 - count].t))
  if (length < 2) return
  c.save()
  c.globalAlpha = power
  // Brighten the measured band from within, with a soft trailing edge.
  const sweep = c.createLinearGradient(tip - length, 0, tip, 0)
  sweep.addColorStop(0, '#bcff4800')
  sweep.addColorStop(0.68, '#e6ff5959')
  sweep.addColorStop(0.98, '#fffdbb91')
  sweep.addColorStop(1, '#ffffb900')
  c.fillStyle = sweep
  c.fill(path)
  // Small fading glints follow recent in-tune frames, never the next note.
  for (let n = 0; n < 5; n++) {
    const phase = (time * 1.45 + n * 0.39) % 1
    const age = Math.floor((phase * 0.35) / step)
    if (age >= count) continue
    const f = frames[i - age]
    const xx = x(f.t) - 3
    const yy = y(midi(f.hz, tune)) + (n % 2 ? 1 : -1) * (7 + phase * (17 + n * 2))
    const life = Math.sin(Math.PI * phase)
    const r = (n === 2 ? 5.6 : 3.6) * life
    c.globalAlpha = power * life
    c.fillStyle = n % 2 ? '#daff6d' : '#fffeb3'
    c.beginPath()
    c.moveTo(xx, yy - r * 1.45)
    c.quadraticCurveTo(xx, yy, xx + r, yy)
    c.quadraticCurveTo(xx, yy, xx, yy + r * 1.45)
    c.quadraticCurveTo(xx, yy, xx - r, yy)
    c.quadraticCurveTo(xx, yy, xx, yy - r * 1.45)
    c.fill()
  }
  c.restore()
}

function continuous(current: Frame, previous: Frame) {
  return current.t - previous.t <= step * 1.6 && Math.abs(Math.log2(current.hz / previous.hz)) < 5 / 12
}

// A continuous dark seam exposes even a small difference inside a loud note.
// Follow the two real paths, including their own timestamps. Never span a rest.
export function drawPitchGap(
  c: Pen,
  voice: Frame[],
  guide: Frame[],
  x: (t: number) => number,
  y: (m: number) => number,
  tune: number,
  left: number,
  width: number,
) {
  if (!voice.length || !guide.length) return
  const ink = c.createLinearGradient(left, 0, left + width, 0)
  let previousX = -Infinity
  const spacing = Math.max(1.5, width / 320)
  const read = frameReader(guide)
  const gap = new Path2D()
  const back: Frame[] = []
  const row = (p: Frame) => y(midi(p.hz, tune))
  function close() {
    if (!back.length) return
    for (let i = back.length - 1; i >= 0; i--) gap.lineTo(x(back[i].t), row(back[i]))
    gap.closePath()
    back.length = 0
  }
  let last: Frame | undefined
  let lastGuide: Frame | undefined
  let vertex = -Infinity
  for (const v of voice) {
    const g = read(v.t)
    const d = v.leak || g?.leak ? undefined : pitchDelta(v, g)
    // Bound gradient complexity independently of recording length and zoom.
    const xx = x(v.t)
    if (xx - previousX >= spacing) {
      ink.addColorStop(clamp((xx - left) / width, 0, 1), pitchInk(d))
      previousX = xx
    }
    if (!g || d == null || Math.abs(d) > 180) {
      close()
      last = undefined
      continue
    }
    if (last && lastGuide && (!continuous(v, last) || !continuous(g, lastGuide))) close()
    last = v
    lastGuide = g
    // At wide zoom the seam can be much denser than one point per pixel.
    // Only simplify its fill. Check every frame for a break first.
    if (back.length && xx - vertex < 0.8) continue
    vertex = xx
    if (back.length) gap.lineTo(xx, row(v))
    else gap.moveTo(xx, row(v))
    back.push(g)
  }
  close()
  c.fillStyle = '#071013d9'
  c.fill(gap)
  return ink
}

// Keep both numbers on the time cursor, outside the melody and lyric strokes.
export function drawDifferences(
  c: Pen,
  x: number,
  left: number,
  right: number,
  top: number,
  cents: number,
  level: number,
  paper: boolean,
) {
  const w = right - left
  if (w < 150) return
  const signed = (d: number, precision: number) => {
    const rounded = Number(d.toFixed(precision))
    return (rounded > 0 ? '+' : rounded < 0 ? '−' : '') + Math.abs(rounded).toFixed(precision)
  }
  const pitch = signed(cents, 0) + ' ct'
  const volume = Number.isFinite(level) ? signed(level, 1) + ' dB' : ''
  c.save()
  c.font = '700 ' + (w < 330 ? 13 : 14) + 'px "Manrope Variable", sans-serif'
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  c.strokeStyle = paper ? '#faf9f5' : '#0e1011'
  c.lineJoin = 'round'
  c.lineWidth = 3.2
  const a = c.measureText(pitch).width,
    b = c.measureText(volume).width
  const yy = Math.max(9, top + 1)
  const write = (s: string, xx: number, within: boolean) => {
    c.fillStyle = paper ? (within ? '#075a47' : '#943911') : within ? '#ceff93' : '#ffd093'
    c.strokeText(s, xx, yy)
    c.fillText(s, xx, yy)
  }
  // Use fixed thresholds so a digit appearing or disappearing cannot flip
  // the two figures across the cursor every time the singer changes pitch.
  const edge = w < 330 ? 68 : 78
  const aside = x - left < edge || right - x < edge
  const start = !aside ? x - 11 - a : x - left < edge ? x + 11 : x - 11 - a - (volume ? 14 + b : 0)
  const origin = clamp(start, left + 2, right - a - (volume ? b + (aside ? 14 : 22) : 0) - 2)
  write(pitch, origin, Math.abs(cents) <= pitchTolerance)
  if (volume) write(volume, origin + a + (aside ? 14 : 22), Math.abs(level) <= levelTolerance)
  c.restore()
}
