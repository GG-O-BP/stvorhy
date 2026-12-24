import {
  at,
  clamp,
  frameIndex,
  frameReader,
  midi,
  seconds,
  keyLabel,
  type Frame,
  type Track,
  type Segment,
} from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { dynamicsTrace, type Dynamics } from '../audio/dynamics.ts'
import { pitchDelta } from '../phrase.ts'
import { drawLyrics, type CueBox, type CueLayout, type Pen, type Cursor } from './cues.ts'
import { drawInk, type VoiceInk } from './voiceInk.ts'
import { drawDynamics, drawPitchMatch, drawPitchGap, drawDifferences, pitchInk } from './dynamicsInk.ts'
import { deviationScale, drawDeviations } from './deviation.ts'

export type PitchView = Cursor &
  Pick<Studio, 'student' | 'frame' | 'conditions' | 'comparison' | 'demo' | 'notes' | 'loop' | 'liveOn'> & {
    prefs: Pick<Studio['prefs'], 'a4'>
    coach: Pick<Studio['coach'], 'naming' | 'tempo'> & {
      book: Pick<Studio['coach']['book'], 'pitchWindow' | 'holds' | 'sections'>
    }
  }

export function showsDeviation(s: PitchView, showGuide: boolean, showVoice: boolean) {
  return !!(
    s.song.kind !== '탄푸라' &&
    showGuide &&
    s.song.guide &&
    (showVoice || s.comparison) &&
    !s.conditions?.speech
  )
}

// Use track visibility, never the presence of a voiced frame in this window.
// A rest or a scroll must not switch the guide back to its solo scale.
export function pairedLevels(s: PitchView, showGuide: boolean, showVoice: boolean, style?: VoiceInk) {
  return !!(
    style &&
    style !== 'line' &&
    !s.conditions?.speech &&
    showGuide &&
    s.song.guide &&
    showVoice &&
    s.song.student
  )
}

export const voiceColor = '#c3ff72',
  guideColor = '#ecefea',
  priorColor = '#cbb0ff'
// The combined view and exported movies use light traces on the spectrum's
// dark ground. These inks are for the paper score and its adjacent lens.
export const scoreInk = { voice: '#263fea', guide: '#525879', prior: '#bb4718' }
const nightInk = { voice: voiceColor, guide: guideColor, prior: priorColor }
function line(c: Pen, x: number, y: number, x2: number, y2: number, color: string, width = 1) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.stroke()
}
// Keep the neighbours needed for lines crossing either edge. Movie vocals
// stop at the recording head, even if the block already contains later points.
export function frameBounds(data: Frame[], start: number, end: number, includeNext = true): [number, number] {
  let lo = frameIndex(data, start),
    hi = data.length
  const begin = Math.max(0, lo - 1)
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (data[mid].t <= end) lo = mid + 1
    else hi = mid
  }
  return [begin, Math.min(data.length, includeNext ? lo + 1 : lo)]
}
export function dataIn(track: Track | undefined, start: number, end: number, includeNext = true) {
  if (!track) return []
  return track.frames.slice(...frameBounds(track.frames, start, end, includeNext))
}
// Pointer hit testing and the chart share exactly the same vertical scale.
export type PitchBands = { level?: number; deviation?: number }
export function plotSize(h: number, ruler = true, words = false, compare = false, bands: PitchBands = {}) {
  const bottom = h - (ruler ? 24 : 4)
  const top = h < 130 || (compare && h < 170) ? 5 : 11
  const level =
    bands.level ??
    (compare ? clamp(0.16 * h, Math.min(27, h * 0.2), 84) : clamp(0.21 * h, Math.min(34, h * 0.28), 96))
  const maxLevel = Math.max(0, bottom - top) * 0.35
  const levelTop = bottom - Math.min(level, maxLevel)
  const deviation = bands.deviation ?? Math.min(0.28 * h, (levelTop - top) * 0.38, 165)
  const maxDeviation = Math.max(0, levelTop - top) * 0.45
  const cut = compare ? levelTop - Math.min(deviation, maxDeviation) : levelTop
  const pitchTop = top + (words ? Math.min(22, (cut - top) * 0.42) : 0)
  return { top, pitchTop, bottom, cut, levelTop, maxLevel, maxDeviation }
}

export function drawTimeScale(
  c: Pen,
  [start, end]: Segment,
  w: number,
  gw: number,
  x: (t: number) => number,
  top: number,
  bottom: number,
  labels = true,
  paper = false,
) {
  const stamp = (t: number, precise: boolean) =>
    end - start < 0.15
      ? seconds(Math.floor(Math.round(t * 1000) / 1000)) +
        '.' +
        String(Math.round(t * 1000) % 1000).padStart(3, '0')
      : seconds(t, precise)
  const timeWidth = (precise: boolean) =>
    c.measureText(stamp(Math.max(0, end), precise).replace(/[0-9]/g, '8')).width
  const preciseWidth = timeWidth(true),
    secondWidth = timeWidth(false)
  const spacing =
    [0.001, 0.002, 0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300].find(
      (n) => (gw * n) / (end - start) >= 13 + (n < 1 ? preciseWidth : secondWidth),
    ) ?? 600
  const tick = Math.ceil(start / spacing - 0.0001) * spacing
  let textEnd = 23
  c.setLineDash([2, 4])
  for (let t = tick; t < end + 0.0001; t += spacing) {
    const xx = x(t)
    if (labels) {
      const text = stamp(t, spacing < 1),
        half = c.measureText(text).width / 2
      const center = clamp(xx, 32 + half, w - half - 3)
      if (center - half >= textEnd + 8) {
        c.fillStyle = paper ? '#505769' : '#bbc6d5'
        c.fillText(text, center, bottom + 11)
        textEnd = center + half
      }
    }
    line(c, xx, top, xx, bottom, paper ? '#2325482b' : '#ffffff29')
  }
  c.setLineDash([])
}

type PitchDynamics = { frames: Frame[]; levels: Dynamics }

// Several strokes reuse the same pitch path. Keep every measured point
// within 0.18 CSS pixels of its segment, even when zoomed far out. Each
// sample narrows the range of slopes still possible from the last vertex.
export function pitchPath(
  c: Pick<Pen, 'moveTo' | 'lineTo'>,
  frames: Frame[],
  x: (t: number) => number,
  y: (note: number) => number,
  tune: number,
  begin: number,
  end: number,
) {
  let anchorX = 0,
    anchorY = 0,
    prevX = 0,
    prevY = 0,
    min = -Infinity,
    max = Infinity
  const tolerance = 0.18
  let prevNote = 0
  let prev: Frame | undefined
  for (let i = begin; i < end; i++) {
    const f = frames[i]
    if (!f.hz) {
      if (prev) c.lineTo(prevX, prevY)
      prev = undefined
      continue
    }
    const note = midi(f.hz, tune)
    const xx = x(f.t),
      yy = y(note)
    if (!prev || xx <= prevX || f.t - prev.t > 0.09 || Math.abs(note - prevNote) > 5) {
      if (prev) c.lineTo(prevX, prevY)
      c.moveTo(xx, yy)
      anchorX = xx
      anchorY = yy
      min = -Infinity
      max = Infinity
    } else {
      const slope = (yy - anchorY) / (xx - anchorX)
      if (slope < min || slope > max) {
        c.lineTo(prevX, prevY)
        anchorX = prevX
        anchorY = prevY
        min = -Infinity
        max = Infinity
      }
      min = Math.max(min, (yy - anchorY - tolerance) / (xx - anchorX))
      max = Math.min(max, (yy - anchorY + tolerance) / (xx - anchorX))
    }
    prevX = xx
    prevY = yy
    prevNote = note
    prev = f
  }
  // Closing a single-frame run also gives it a round cap.
  if (prev) c.lineTo(prevX, prevY)
}

// The backing image ends before the playhead and lyrics. Its highlight
// remains valid only inside the same guide note (or the same gap).
export type PitchCache = {
  image?: HTMLCanvasElement
  saved?: {
    range: Segment
    focus: number
    ink: string
    from: number
    to: number
    lyrics?: CueLayout
    dynamics?: PitchDynamics
  }
}

export function drawPitch(
  c: Pen,
  s: PitchView,
  w: number,
  h: number,
  left: number,
  right: number,
  range: Segment,
  showGuide = true,
  showVoice = true,
  ruler = true,
  {
    alternate = false,
    cache,
    bands,
    paper = false,
    texture,
  }: {
    texture?: VoiceInk
    alternate?: boolean
    cache?: PitchCache
    bands?: PitchBands
    paper?: boolean
  } = {},
): (ReturnType<typeof plotSize> & { range: Segment; boxes: CueBox[] }) | undefined {
  if (w <= left + right || h < 38) return
  const [start, end] = s.bounds
  const [low, high] = range
  const gw = w - left - right
  const x = (t: number) => left + ((t - start) * gw) / (end - start)
  const px = x(s.time)
  const tune = s.prefs.a4
  const demo = s.demo
  const focus = Math.round(midi(s.frame?.hz || 0, tune))
  const { voice: voiceColor, guide: guideColor, prior: priorColor } = paper ? scoreInk : nightInk
  const ink = s.student ? voiceColor : guideColor
  const words = showGuide && s.showLyrics && s.song.lyrics?.cues.length
  // Reserve the band before the first microphone packet and keep it through
  // rests. Hiding the guide or practicing without one restores the full plot.
  const compare = showsDeviation(s, showGuide, showVoice)
  const paired = pairedLevels(s, showGuide, showVoice, texture)
  const size = plotSize(h, ruler, !!words, compare, bands)
  const { top, pitchTop, bottom, cut, levelTop } = size
  const deviation = cut < levelTop ? deviationScale(cut, levelTop) : undefined
  const hasLevel = levelTop < bottom
  const unit = (cut - pitchTop) / (high - low + 1)
  const y = (n: number) => cut - unit * (n - low + 0.5)
  const backing = cache?.image
  const saved =
    backing && backing.width === c.canvas.width && backing.height === c.canvas.height
      ? cache?.saved
      : undefined
  if (
    saved &&
    backing &&
    saved.range[0] === low &&
    saved.range[1] === high &&
    saved.focus === focus &&
    saved.ink === ink &&
    px > saved.from &&
    px < saved.to
  ) {
    c.save()
    c.resetTransform()
    c.drawImage(backing, 0, 0)
    c.restore()
    return overlay(saved.dynamics)
  }
  const guide = showGuide ? dataIn(s.song.guide, start, end) : [],
    voice = showVoice ? dataIn(s.song.student, start, end) : [],
    past = dataIn(s.comparison, start, end)
  const dynamics =
    paired && s.song.student && s.song.guide && voice.length
      ? { frames: voice, levels: dynamicsTrace(s.song.student.frames, s.song.guide.frames, voice) }
      : undefined
  let before = -Infinity,
    after = Infinity
  const speech = s.conditions?.speech
  const levelY = (n: number) =>
    bottom - clamp((n + 60) / 60, 0, 1) * (bottom - levelTop - Math.min(10, h * 0.05))
  c.font = '600 11px "Manrope Variable", sans-serif'
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  // Keep octave landmarks in place as the label density changes.
  const labelStep = [1, 2, 3, 4, 6, 12].find((step) => step * unit >= 15) ?? 24
  const tickStep = [1, 2, 3, 4, 6, 12].find((step) => step * unit >= 2.5) ?? 12
  const showLimits = levelTop - cut >= 49
  // During a live expansion the bounds move continuously, while keys stay on whole semitones.
  for (let i = Math.ceil(low); i <= high; i++) {
    const y0 = y(i),
      name = keyLabel(i, s.coach.naming)
    if (i === focus) {
      c.fillStyle = ink + '09'
      c.fillRect(left, y0 - unit / 2, gw, unit)
      c.fillStyle = ink
      c.beginPath()
      c.rect(1, y0 - 9, 35, 18)
      c.fill()
    }
    if (
      i === focus ||
      ((!texture || !name.includes('♯')) &&
        Math.abs(i - focus) * unit >= 15 &&
        i % labelStep === 0 &&
        (!showLimits || y0 <= cut - 6))
    ) {
      c.fillStyle =
        i === focus
          ? paper
            ? '#ffffff'
            : '#111925'
          : name.includes('♯')
            ? paper
              ? '#5a6072'
              : '#9eabbd'
            : paper
              ? '#373c53'
              : '#d5ddea'
      c.fillText(name, 18, y0)
    }
    if (i % tickStep && i !== focus) continue
    if (name.startsWith('C') && !name.includes('♯'))
      line(c, left, y0, w - right, y0, paper ? '#23316036' : '#c5dae43a')
    else if (!texture || !name.includes('♯') || i === focus)
      line(c, left, y0, w - right, y0, i === focus ? ink + '40' : paper ? '#25346816' : '#ffffff0b')
    c.fillStyle = name.includes('♯') ? (paper ? '#65718c' : '#637279') : paper ? '#53596f' : '#a8b1b3'
    c.fillRect(left - (name.includes('♯') ? 5 : 9), y0 - 0.5, name.includes('♯') ? 5 : 9, 1)
  }
  if (deviation) {
    const { zero, y } = deviation
    c.fillStyle = paper ? '#263fea07' : '#0a142448'
    c.fillRect(left, cut, gw, levelTop - cut)
    c.fillStyle = paper ? '#263fea0e' : '#b1bfff13'
    c.fillRect(left, y(15), gw, y(-15) - y(15))
    c.fillStyle = guideColor
    c.fillText('0 ct', 18, zero)
    line(c, left, zero, w - right, zero, paper ? '#525879bd' : '#b1bfffc0', 1.45)
    c.setLineDash([3, 4])
    c.fillStyle = paper ? '#54586b' : '#b6c1d3'
    for (const n of [100, -100]) {
      if (showLimits) c.fillText(n > 0 ? '+100' : '−100', 18, y(n) + (n > 0 ? 3 : 0))
      line(c, left, y(n), w - right, y(n), paper ? '#273d8540' : '#b1bfff4a')
    }
    c.setLineDash([])
  }
  if (hasLevel) {
    for (const level of bottom - levelTop >= 60
      ? [0, -20, -40, -60]
      : bottom - levelTop >= 42 || (ruler && bottom - levelTop >= 24)
        ? [0, -60]
        : []) {
      const p = levelY(level)
      line(c, left, p, w - right, p, paper ? '#273d8524' : '#ffffff1a')
      c.fillStyle = paper ? '#54586b' : '#b6c1d3'
      c.fillText(String(level), 18, p)
    }
    if (ruler) c.fillText('dB', 12, bottom + 11)
    else if (bottom - levelTop < 42) c.fillText('dB', 18, (bottom + levelTop) / 2 + 2)
  }
  drawTimeScale(c, s.bounds, w, gw, x, top, bottom, ruler, paper)
  c.save()
  c.beginPath()
  c.rect(left, top, gw, bottom - top)
  c.clip()
  if (speech) {
    c.fillStyle = paper ? '#38749126' : '#81e5ce24'
    for (const [y1, y2] of [
      [y(midi(speech.hz[1], tune)), y(midi(speech.hz[0], tune))],
      [levelY(speech.level[1]), levelY(speech.level[0])],
    ]) {
      c.fillRect(left, y1, gw, y2 - y1)
      for (const h of [y1, y2]) line(c, left, h, left + gw, h, paper ? '#00659990' : '#81e5ce8f')
    }
  }
  // Saved boundaries are in source time, so they follow the guide through tempo changes.
  for (const mark of s.coach.book.holds)
    if (mark.source === s.song.uid) {
      const xx = x(mark.t / s.coach.tempo)
      line(c, xx, top, xx, bottom, paper ? '#ad4609ae' : '#ffd48790')
      c.fillStyle = paper ? '#ac3b08' : '#ffd487'
      c.fillRect(xx - 4, top, 3, 10)
      c.fillRect(xx + 1, top, 3, 10)
    }
  let occupied = left
  for (const section of s.coach.book.sections
    .filter((u) => u.source === s.song.uid)
    .sort((a, b) => a.range[0] * a.tempo - b.range[0] * b.tempo)) {
    const xx = x((section.range[0] * section.tempo) / s.coach.tempo)
    if (xx < left || xx > w - right) continue
    line(c, xx, top, xx, bottom, paper ? '#ac520493' : '#edb27777')
    if (xx >= occupied) {
      c.fillStyle = paper ? '#9f3e0a' : '#f7c18c'
      c.textAlign = 'left'
      c.fillText(section.label, xx + 5, top + 9, 110)
      c.textAlign = 'center'
      occupied = xx + Math.min(c.measureText(section.label).width, 110) + 14
    }
  }
  if (s.loop) {
    const a = x(s.loop[0]),
      b = x(s.loop[1])
    c.fillStyle = paper ? '#2535e411' : '#b2bdff1a'
    c.fillRect(a, top, b - a, bottom - top)
    for (const p of [a, b]) line(c, p, top, p, bottom, priorColor, 1.5)
  }
  for (const n of s.notes) {
    const p = x(n.t)
    line(c, p, top, p, bottom, paper ? '#b2440a' : '#edaa48')
    c.fillStyle = priorColor
    c.fillRect(p, top, 8, 7)
  }
  function stroke(color: string | CanvasGradient, width: number, path?: Path2D) {
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.strokeStyle = color
    c.lineWidth = width
    if (color === priorColor) c.setLineDash([3, 5])
    if (path) c.stroke(path)
    else c.stroke()
    if (color === priorColor) c.setLineDash([])
  }

  function volume(frames: Frame[], color: string) {
    if (!frames.length) return
    // Both curves share their points up to the first gap. After a gap
    // the shaded area stays continuous while the outline starts a new run.
    const area = new Path2D()
    const firstX = x(frames[0].t)
    area.moveTo(firstX, levelY(frames[0].level))
    let last = frames[0].t
    let outline: Path2D | undefined
    for (const f of frames) {
      const xx = x(f.t),
        yy = levelY(f.level)
      if (f.t - last > 0.09) {
        outline ??= new Path2D(area)
        outline.moveTo(xx, yy)
      }
      area.lineTo(xx, yy)
      outline?.lineTo(xx, yy)
      last = f.t
    }
    outline ??= new Path2D(area)
    area.lineTo(x(last), bottom)
    area.lineTo(firstX, bottom)
    area.closePath()
    const grad = c.createLinearGradient(0, levelTop, 0, bottom)
    grad.addColorStop(0, color + '75')
    grad.addColorStop(1, color + '10')
    c.fillStyle = grad
    c.fill(area)
    stroke(color, 1.55, outline)
  }

  function trace(frames: Frame[], color: string, width: number, begin = 0, end = frames.length) {
    if (begin >= end) return
    c.beginPath()
    pitchPath(c, frames, x, y, tune, begin, end)
    if (paired && color === guideColor) stroke('#071013ed', width + 2.2)
    if (texture && texture !== 'line' && color === voiceColor)
      stroke('#0d1111df', width + (paired ? 1.5 : 2.4))
    stroke(color === voiceColor && pitchPaint ? pitchPaint : color, width)
  }
  // Both lower plots are independent of the current note highlight.
  const reuseLower = saved && backing && h >= 100 && c.getTransform().a >= 1
  if (!reuseLower) {
    if (hasLevel) {
      volume(guide, guideColor)
      volume(past, priorColor)
      volume(voice, voiceColor)
    }
    if (deviation) {
      drawDeviations(c, guide, past, x, deviation, priorColor, true, demo)
      drawDeviations(c, guide, voice, x, deviation, voiceColor, false, demo)
    }
  }
  c.save()
  c.beginPath()
  c.rect(left, pitchTop, gw, cut - pitchTop)
  c.clip()
  if (texture && texture !== 'line' && !speech) {
    if (paired) {
      drawDynamics(c, guide, x, y, tune, cut - pitchTop, texture, true)
      drawDynamics(c, voice, x, y, tune, cut - pitchTop, texture, false, dynamics?.levels)
    } else {
      drawInk(c, guide, x, y, tune, left, left + gw, cut - pitchTop, texture, true)
      drawInk(c, voice, x, y, tune, left, left + gw, cut - pitchTop, texture, false)
    }
  }
  if (guide.length) {
    let first = 0
    let note = Math.round(midi(guide[0].hz, tune))
    for (let j = 1; j <= guide.length; j++) {
      const next = j < guide.length ? Math.round(midi(guide[j].hz, tune)) : NaN
      if (next === note && guide[j].t - guide[j - 1].t <= 0.09) continue
      const f = guide[first]
      if (f.hz) {
        const xx = x(f.t),
          length = x(guide[j - 1].t) - xx
        if (length > 4) {
          const mid = y(note)
          const half = clamp(unit * 0.35, 2, 12)
          const edge = xx + length
          if (px < xx) after = Math.min(after, xx)
          else if (px > edge) before = Math.max(before, edge)
          else {
            before = xx
            after = edge
          }
          c.fillStyle =
            px >= xx && px <= edge ? (paper ? '#5261bd38' : '#ffffff24') : paper ? '#5966bf1e' : '#ffffff08'
          c.fillRect(xx, mid - half, length, 2 * half)
          c.fillStyle = guideColor
          c.fillRect(xx, mid - 3, 1.3, 6)
          const placed = xx + length * 0.5
          if (!s.song.lyrics && length >= 34 && unit >= 18 && mid > top + 25) {
            const actual = at(voice, f.t + (guide[j - 1].t - f.t) * 0.5)
            if (!actual?.hz || Math.abs(y(midi(actual.hz, tune)) - (mid - half - 9)) > 10) {
              c.font = '600 11px "Manrope Variable", sans-serif'
              c.textAlign = 'center'
              c.fillStyle = paper ? '#474c68' : '#ccd3cd'
              c.fillText(keyLabel(note, s.coach.naming), placed, mid - half - 8)
            }
          }
        }
      }
      note = next
      first = j
    }
  }
  // Use the space between the two centre lines for intonation. Leave the
  // outer contours free to show dynamics, including on a compressed scale.
  const pitchPaint = paired && drawPitchGap(c, voice, guide, x, y, tune, left, gw)
  // Keep the connector marks for the plain line view.
  c.lineCap = 'round'
  if (showGuide && !paired) {
    let lastX = -Infinity
    const guideAt = frameReader(guide)
    for (const f of voice) {
      const xx = x(f.t)
      if (xx - lastX < 3.6 || !f.hz || f.harmonic || (f.confidence ?? 1) < 0.5) continue
      const g = guideAt(f.t)
      if (!g?.hz || g.harmonic || (g.confidence ?? 1) < 0.5 || Math.abs(g.t - f.t) > 0.011) continue
      const from = y(midi(g.hz, tune)),
        to = y(midi(f.hz, tune))
      if (Math.abs(to - from) > 2 && Math.abs(to - from) < unit * 5)
        line(c, xx, from, xx, to, paper ? '#263fea64' : '#d5fca865', 1)
      lastX = xx
    }
  }
  trace(guide, guideColor, paired ? 2.35 : texture ? 2 : 1.55)
  trace(past, priorColor, 2.3)
  // Join both ends of each provisional run to the neighboring confirmed points.
  // Corrections can arrive out of order while a slow model catches up.
  for (let first = 0; first < voice.length;) {
    const confirmed = demo || voice[first].confidence != null
    let next = first + 1
    while (next < voice.length && (demo || voice[next].confidence != null) === confirmed) next++
    if (confirmed) trace(voice, voiceColor, 3, first, next)
    else trace(voice, voiceColor, 2, Math.max(0, first - 1), Math.min(voice.length, next + 1))
    first = next
  }
  c.restore()
  c.restore()
  if (cache) {
    if (reuseLower) {
      // Copy whole device pixels below the pitch clip. Leave the note
      // labels on the left from this paint intact.
      const scale = c.getTransform().a
      const x0 = Math.floor((left - 1) * scale)
      const y0 = Math.ceil((cut + 1) * scale)
      const width = backing.width - x0,
        height = backing.height - y0
      c.save()
      c.resetTransform()
      c.clearRect(x0, y0, width, height)
      c.drawImage(backing, x0, y0, width, height, x0, y0, width, height)
      c.restore()
    }
    const image = (cache.image ??= document.createElement('canvas'))
    if (image.width !== c.canvas.width) image.width = c.canvas.width
    if (image.height !== c.canvas.height) image.height = c.canvas.height
    const ctx = image.getContext('2d')!
    ctx.clearRect(0, 0, image.width, image.height)
    ctx.drawImage(c.canvas, 0, 0)
    const lyrics = saved && low === saved.range[0] && high === saved.range[1] ? saved.lyrics : undefined
    cache.saved = { range, focus, ink, from: before, to: after, lyrics, dynamics }
  }
  return overlay(dynamics)

  function overlay(dynamics?: PitchDynamics) {
    let reading: { cents: number; level: number } | undefined
    c.save()
    c.beginPath()
    // In free practice the recording head sits at the rightmost pixel.
    // Let the marker use the margin without shifting the measured time.
    c.rect(left, top, gw + (s.liveOn ? Math.min(8, right) : 0), bottom - top)
    c.clip()
    c.lineCap = 'round'
    if (px >= left && px <= w - right) {
      line(c, px, top, px, bottom, paper ? '#1a1b2bdd' : '#f6fcffce', 1.4)
      c.fillStyle = paper ? '#181b32' : '#f6fcff'
      c.beginPath()
      c.moveTo(px - 6, top)
      c.lineTo(px + 6, top)
      c.lineTo(px, top + 8)
      c.fill()
      const current = s.student ? (showVoice ? s.student : undefined) : showGuide ? s.frame : undefined
      if (current?.hz) {
        const xx = s.liveOn ? x(current.t) : px
        const yy = y(midi(current.hz, tune))
        const target = showGuide && s.student ? at(s.song.guide?.frames, current.t) : undefined
        const delta = current.leak || target?.leak ? undefined : pitchDelta(current, target)
        c.fillStyle = ink
        c.strokeStyle = paper ? '#faf9f5' : '#121c2d'
        c.lineWidth = 2.5
        c.beginPath()
        if (dynamics && delta != null && cut - pitchTop >= 40 && Math.abs(current.t - s.time) < 0.5) {
          const index = frameIndex(dynamics.frames, current.t)
          if (dynamics.frames[index]?.t === current.t)
            reading = { cents: delta, level: dynamics.levels.delta[index] }
        }
        if (yy >= pitchTop && yy < cut) {
          if (!target || !reading || !Number.isFinite(reading.level)) {
            if (reading) c.fillStyle = pitchInk(reading.cents)
            c.arc(xx, yy, 6, 0, Math.PI * 2)
            c.fill()
            c.stroke()
          } else {
            c.save()
            c.beginPath()
            c.rect(left, pitchTop, gw + right, cut - pitchTop)
            c.clip()
            drawPitchMatch(c, xx, yy, cut - pitchTop, reading.level, y(midi(target.hz, tune)), reading.cents)
            c.restore()
          }
        } else if (Number.isFinite(yy)) {
          // A transient outside the scale is not a note at the boundary.
          // Point towards it while the monitor continues to show the measurement.
          const direction = yy < pitchTop ? 1 : -1
          const edge = direction > 0 ? Math.max(pitchTop + 3, top + 12) : cut - 3
          c.moveTo(xx - 5, edge + direction * 5)
          c.lineTo(xx, edge)
          c.lineTo(xx + 5, edge + direction * 5)
          c.lineJoin = 'round'
          c.lineWidth = 5
          c.stroke()
          c.lineWidth = 2.5
          c.strokeStyle = ink
          c.stroke()
        }
        if (deviation && s.student && delta != null) {
          const radius = Math.min(4.6, deviation.padding * 0.75)
          c.beginPath()
          if (Math.abs(delta) <= 100) {
            c.arc(xx, deviation.y(delta), radius, 0, Math.PI * 2)
          } else {
            const d = Math.sign(delta)
            const tip = deviation.y(100 * d) - d * radius
            c.moveTo(xx, tip)
            c.lineTo(xx - radius, tip + d * radius * 1.6)
            c.lineTo(xx + radius, tip + d * radius * 1.6)
            c.closePath()
          }
          c.strokeStyle = paper ? '#faf9f5' : '#121c2d'
          c.lineWidth = 2
          c.stroke()
          c.fillStyle = ink
          c.fill()
        }
      }
    }
    const boxes =
      words && drawLyrics(c, s, x, (hz) => y(midi(hz, tune)), top, cut, alternate, cache?.saved, paper)
    c.restore()
    if (reading) drawDifferences(c, px, left, left + gw, top, reading.cents, reading.level, paper)
    return { ...size, range, boxes: boxes || [] }
  }
}
