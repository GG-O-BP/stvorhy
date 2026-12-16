import { at, clamp, midi, seconds, keyLabel, type Frame, type Track, type Segment } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { drawLyrics, type CueBox, type Pen, type Cursor } from './cues.ts'

export type PitchView = Cursor &
  Pick<Studio, 'student' | 'frame' | 'conditions' | 'comparison' | 'demo' | 'notes' | 'loop' | 'liveOn'> & {
    prefs: Pick<Studio['prefs'], 'a4'>
    coach: Pick<Studio['coach'], 'naming' | 'tempo'> & {
      book: Pick<Studio['coach']['book'], 'pitchWindow' | 'holds' | 'sections'>
    }
  }

export const voiceColor = '#c3ff72',
  guideColor = '#b1bfff',
  priorColor = '#ffad78'
function line(c: Pen, x: number, y: number, x2: number, y2: number, color: string, width = 1) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.stroke()
}
export function dataIn(track: Track | undefined, start: number, end: number) {
  if (!track) return []
  const data = track.frames
  let lo = 0,
    hi = data.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (data[mid].t < start) lo = mid + 1
    else hi = mid
  }
  const begin = Math.max(0, lo - 1)
  while (lo < data.length && data[lo].t <= end) lo++
  return data.slice(begin, lo + 1)
}
// Pointer hit testing and the chart share exactly the same vertical scale.
export function plotSize(h: number, ruler = true, words = false) {
  const bottom = h - (ruler ? 24 : 4)
  const cut = bottom - clamp(0.21 * h, Math.min(34, h * 0.28), 96)
  const top = h < 130 ? 5 : 11
  const pitchTop = top + (words ? Math.min(22, (cut - top) * 0.42) : 0)
  return { top, pitchTop, bottom, cut }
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
  for (let t = tick; t < end + 0.0001; t += spacing) {
    const xx = x(t)
    c.fillStyle = '#bbc6d5'
    const text = stamp(t, spacing < 1),
      half = c.measureText(text).width / 2
    const center = clamp(xx, 32 + half, w - half - 3)
    if (labels && center - half >= textEnd + 8) {
      c.fillText(text, center, bottom + 11)
      textEnd = center + half
    }
    c.setLineDash([2, 4])
    line(c, xx, top, xx, bottom, '#ffffff29')
    c.setLineDash([])
  }
}

export function drawPitch(
  c: Pen,
  s: PitchView,
  w: number,
  h: number,
  left: number,
  right: number,
  showGuide = true,
  showVoice = true,
  ruler = true,
  alternate = false,
): { range: Segment; boxes: CueBox[] } | undefined {
  if (w <= left + right || h < 38) return
  const [start, end] = s.bounds
  const gw = w - left - right
  const x = (t: number) => left + ((t - start) * gw) / (end - start)
  const px = x(s.time)
  const guide = showGuide ? dataIn(s.song.guide, start, end) : [],
    voice = showVoice ? dataIn(s.song.student, start, end) : [],
    past = dataIn(s.comparison, start, end)
  const tune = s.prefs.a4
  const pitches = [...guide, ...voice, ...past]
    .filter((f) => f.hz > 0)
    .map((f) => midi(f.hz, tune))
    .sort((a, b) => a - b)
  const focus = Math.round(midi(s.frame?.hz || 0, tune))
  const min = Math.min(
      pitches[Math.floor(0.02 * pitches.length)] ?? 59,
      Number.isFinite(focus) ? focus : Infinity,
    ),
    max = Math.max(pitches[Math.floor(0.98 * pitches.length)] ?? 70, focus)
  const middle = Math.round((min + max) / 2)
  const size = Math.max(9, Math.ceil(max - min) + 3)
  const speech = s.conditions?.speech
  const fixed = speech
    ? [Math.floor(midi(speech.hz[0], tune)) - 4, Math.ceil(midi(speech.hz[1], tune)) + 4]
    : s.coach.book.pitchWindow
  const low = fixed?.[0] ?? Math.floor(middle - size / 2),
    high = fixed?.[1] ?? low + size
  const words = showGuide && s.showLyrics && s.song.lyrics?.cues.length
  const { top, pitchTop, bottom, cut } = plotSize(h, ruler, !!words)
  const unit = (cut - pitchTop) / (high - low + 1)
  const y = (n: number) => cut - unit * (n - low + 0.5)
  const levelY = (n: number) => bottom - clamp((n + 60) / 60, 0, 1) * (bottom - cut - Math.min(10, h * 0.05))
  c.font = '600 11px "Manrope Variable", sans-serif'
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  const ink = s.student ? voiceColor : guideColor
  const labelStep = Math.max(1, Math.ceil(15 / unit))
  for (let i = low; i <= high; i++) {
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
    if (i === focus || (Math.abs(i - focus) * unit >= 15 && i % labelStep === 0)) {
      c.fillStyle = i === focus ? '#111925' : name.includes('♯') ? '#9eabbd' : '#d5ddea'
      c.fillText(name, 18, y0)
    }
    if (name.startsWith('C') && !name.includes('♯')) line(c, left, y0, w - right, y0, '#c5dae43a')
    else line(c, left, y0, w - right, y0, i === focus ? ink + '40' : '#ffffff11')
    c.fillStyle = name.includes('♯') ? '#637279' : '#a8b1b3'
    c.fillRect(left - (name.includes('♯') ? 5 : 9), y0 - 0.5, name.includes('♯') ? 5 : 9, 1)
  }
  for (const level of bottom - cut >= 60 ? [0, -20, -40, -60] : bottom - cut >= 42 || ruler ? [0, -60] : []) {
    const p = levelY(level)
    line(c, left, p, w - right, p, '#ffffff1a')
    c.fillStyle = '#b6c1d3'
    c.fillText(String(level), 18, p)
  }
  if (ruler) c.fillText('dB', 12, bottom + 11)
  else if (bottom - cut < 42) c.fillText('dB', 18, (bottom + cut) / 2 + 2)
  drawTimeScale(c, s.bounds, w, gw, x, top, bottom, ruler)
  c.save()
  c.beginPath()
  c.rect(left, top, gw, bottom - top)
  c.clip()
  if (speech) {
    c.fillStyle = '#81e5ce24'
    for (const [y1, y2] of [
      [y(midi(speech.hz[1], tune)), y(midi(speech.hz[0], tune))],
      [levelY(speech.level[1]), levelY(speech.level[0])],
    ]) {
      c.fillRect(left, y1, gw, y2 - y1)
      for (const h of [y1, y2]) line(c, left, h, left + gw, h, '#81e5ce8f')
    }
  }
  // Saved boundaries are in source time, so they follow the guide through tempo changes.
  for (const mark of s.coach.book.holds)
    if (mark.source === s.song.uid) {
      const xx = x(mark.t / s.coach.tempo)
      line(c, xx, top, xx, bottom, '#ffd48790')
      c.fillStyle = '#ffd487'
      c.fillRect(xx - 4, top, 3, 10)
      c.fillRect(xx + 1, top, 3, 10)
    }
  let occupied = left
  for (const section of s.coach.book.sections
    .filter((u) => u.source === s.song.uid)
    .sort((a, b) => a.range[0] * a.tempo - b.range[0] * b.tempo)) {
    const xx = x((section.range[0] * section.tempo) / s.coach.tempo)
    if (xx < left || xx > w - right) continue
    line(c, xx, top, xx, bottom, '#edb27777')
    if (xx >= occupied) {
      c.fillStyle = '#f7c18c'
      c.textAlign = 'left'
      c.fillText(section.label, xx + 5, top + 9, 110)
      c.textAlign = 'center'
      occupied = xx + Math.min(c.measureText(section.label).width, 110) + 14
    }
  }
  if (s.loop) {
    const a = x(s.loop[0]),
      b = x(s.loop[1])
    c.fillStyle = '#b2bdff1a'
    c.fillRect(a, top, b - a, bottom - top)
    for (const p of [a, b]) line(c, p, top, p, bottom, priorColor, 1.5)
  }
  for (const n of s.notes) {
    const p = x(n.t)
    line(c, p, top, p, bottom, '#edaa48')
    c.fillStyle = priorColor
    c.fillRect(p, top, 8, 7)
  }
  function trace(frames: Frame[], color: string, width: number, level = false, fill = false) {
    if (frames.length === 0) return
    c.beginPath()
    let last: Frame | undefined
    if (fill) c.moveTo(x(frames[0].t), bottom)
    for (const f of frames) {
      if (!level && !f.hz) {
        last = undefined
        continue
      }
      const xx = x(f.t),
        yy = level ? levelY(f.level) : y(midi(f.hz, tune))
      if (!fill && (!last || f.t - last.t > 0.09 || (!level && Math.abs(midi(last.hz) - midi(f.hz)) > 5)))
        c.moveTo(xx, yy)
      // A single voiced frame between gaps still needs a round dot.
      c.lineTo(xx, yy)
      last = f
    }
    if (fill) {
      c.lineTo(x(frames.at(-1)!.t), bottom)
      c.closePath()
      const grad = c.createLinearGradient(0, cut, 0, bottom)
      grad.addColorStop(0, color + '75')
      grad.addColorStop(1, color + '10')
      c.fillStyle = grad
      c.fill()
    } else {
      c.lineJoin = 'round'
      c.lineCap = 'round'
      c.strokeStyle = color
      c.lineWidth = width
      if (color === priorColor) c.setLineDash([3, 5])
      c.stroke()
      c.setLineDash([])
    }
  }
  for (const [frames, color] of [
    [guide, guideColor],
    [past, priorColor],
    [voice, voiceColor],
  ] as const) {
    trace(frames, color, 1, true, true)
    trace(frames, color, 1.55, true)
  }
  c.save()
  c.beginPath()
  c.rect(left, top, gw, cut - top)
  c.clip()
  if (guide.length) {
    let first = 0
    for (let j = 1; j <= guide.length; j++) {
      const f = guide[first]
      if (
        j < guide.length &&
        guide[j].t - guide[j - 1].t <= 0.09 &&
        Math.round(midi(guide[j].hz, tune)) === Math.round(midi(f.hz, tune))
      )
        continue
      if (f.hz) {
        const xx = x(f.t),
          length = x(guide[j - 1].t) - xx
        if (length > 4) {
          const mid = y(Math.round(midi(f.hz, tune)))
          const half = clamp(unit * 0.35, 2, 12)
          c.fillStyle = px >= xx && px <= xx + length ? '#aebdff55' : '#aebdff25'
          c.fillRect(xx, mid - half, length, 2 * half)
          c.fillStyle = guideColor
          c.fillRect(xx, mid - half, 1.3, half * 2)
          const placed = xx + length * 0.5
          const actual = at(voice, f.t + (guide[j - 1].t - f.t) * 0.5)
          if (
            !s.song.lyrics &&
            length >= 34 &&
            unit >= 18 &&
            mid > top + 25 &&
            (!actual?.hz || Math.abs(y(midi(actual.hz, tune)) - (mid - half - 9)) > 10)
          ) {
            c.font = '600 11px "Manrope Variable", sans-serif'
            c.textAlign = 'center'
            c.fillStyle = '#bac9e3'
            c.fillText(keyLabel(midi(f.hz, tune), s.coach.naming), placed, mid - half - 8)
            c.textAlign = 'center'
          }
        }
      }
      first = j
    }
  }
  // A fine comb joins synchronized measurements to their reference. Its length is pitch error.
  let lastX = -Infinity
  if (showGuide)
    for (const f of voice) {
      const xx = x(f.t)
      if (xx - lastX < 3.6 || !f.hz || f.harmonic || (f.confidence ?? 1) < 0.5) continue
      const g = at(guide, f.t)
      if (!g?.hz || g.harmonic || (g.confidence ?? 1) < 0.5 || Math.abs(g.t - f.t) > 0.011) continue
      const from = y(midi(g.hz, tune)),
        to = y(midi(f.hz, tune))
      if (Math.abs(to - from) > 2 && Math.abs(to - from) < unit * 5) line(c, xx, from, xx, to, '#d5fca865', 1)
      lastX = xx
    }
  trace(guide, guideColor, 1.55)
  trace(past, priorColor, 2.3)
  // Join both ends of each provisional run to the neighboring confirmed points.
  // Corrections can arrive out of order while a slow model catches up.
  for (let first = 0; first < voice.length;) {
    const confirmed = s.demo || voice[first].confidence != null
    let next = first + 1
    while (next < voice.length && (s.demo || voice[next].confidence != null) === confirmed) next++
    if (confirmed) trace(voice.slice(first, next), voiceColor, 3)
    else trace(voice.slice(Math.max(0, first - 1), next + 1), voiceColor, 2)
    first = next
  }
  c.restore()
  if (px >= left && px <= w - right) {
    line(c, px, top, px, bottom, '#f6fcffce', 1.4)
    c.fillStyle = '#f6fcff'
    c.beginPath()
    c.moveTo(px - 6, top)
    c.lineTo(px + 6, top)
    c.lineTo(px, top + 8)
    c.fill()
    const current = s.student ? (showVoice ? s.student : undefined) : showGuide ? s.frame : undefined
    if (current?.hz && y(midi(current.hz, tune)) >= top && y(midi(current.hz, tune)) < cut) {
      c.fillStyle = ink
      c.strokeStyle = '#121c2d'
      c.lineWidth = 2.5
      c.beginPath()
      c.arc(s.liveOn ? x(current.t) : px, y(midi(current.hz, tune)), 6, 0, Math.PI * 2)
      c.fill()
      c.stroke()
    }
  }
  const boxes = words && drawLyrics(c, s, x, (hz) => y(midi(hz, tune)), top, cut, alternate)
  c.restore()
  return { range: [low, high], boxes: boxes || [] }
}
