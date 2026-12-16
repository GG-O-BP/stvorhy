import { at, clamp, type Cue } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { currentCue } from '../phrase.ts'

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Cursor = Pick<Studio, 'song' | 'time' | 'bounds' | 'showLyrics'>

export type CueBox = { x: number; y: number; half: number; cue: Cue; current: boolean }
export function drawLyrics(
  c: Pen,
  s: Cursor,
  x: (time: number) => number,
  y: (hz: number) => number,
  top: number,
  bottom: number,
  alternate = false,
) {
  const cues = s.song.lyrics?.cues,
    frames = s.song.guide?.frames
  if (!cues || !s.showLyrics || !frames) return
  const [start, end] = s.bounds
  const active = currentCue(cues, s.time)
  const left = x(start),
    right = x(end)
  if (right - left < 30) return
  const occupied: CueBox[] = []
  c.save()
  const small = bottom - top < 85
  c.font = small ? '700 12px "Pretendard Variable", sans-serif' : '700 15px "Pretendard Variable", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  function label(i: number, current: boolean) {
    const cue = cues![i]
    const { t, text } = cue
    const breath = alternate ? cue.alternate : cue.breath
    const anchor = t + Math.min(0.08, 0.4 * ((cues![i + 1]?.t ?? end) - t))
    const half = clamp(c.measureText(text).width / 2 + 5, 12, (right - left) / 2)
    const xx = clamp(Math.max(x(anchor), x(t) + half), left + half, right - half)
    // Consonants can precede the first voiced frame of a syllable.
    let hz = 0
    for (const d of [0, 0.04, -0.04, 0.08, -0.08, 0.12]) {
      hz = at(frames, anchor + d)?.hz ?? 0
      if (hz) break
    }
    const above = clamp(hz ? y(hz) - (small ? 16 : 21) : top + 12, top + 12, bottom - 12)
    const candidates = [above, above - 24, above + 24, above - 48, above + 48]
    const yy = candidates.find(
      (p) =>
        p >= top + 11 &&
        p <= bottom - 11 &&
        !occupied.some((box) => Math.abs(xx - box.x) < half + box.half && Math.abs(p - box.y) < 24),
    )
    if (yy == null) return
    occupied.push({ x: xx, y: yy, half, cue, current })
    if (current) {
      c.beginPath()
      c.roundRect(xx - half, yy - 10, half * 2, 20, 5)
      c.fillStyle = '#c6ceff'
      c.fill()
    } else {
      c.strokeStyle = '#10182c'
      c.lineWidth = 4
      c.strokeText(text, xx, yy, half * 2 - 5)
    }
    if (breath) {
      c.fillStyle = '#f2bf81'
      c.fillText('↟', xx - half + 2, yy - 6)
    }
    c.fillStyle = current ? '#121c2d' : '#e0e5ff'
    c.fillText(text, xx, yy, half * 2 - 5)
  }
  const highlight = active >= 0 && s.time - cues[active].t < 0.85 && cues[active].t < end
  if (highlight) label(active, true)
  for (let i = Math.max(0, currentCue(cues, start)); i < cues.length && cues[i].t < end; i++) {
    if (cues[i].t >= start && (!highlight || i !== active)) label(i, false)
  }
  c.restore()
  return occupied.sort((a, b) => a.cue.t - b.cue.t)
}

// A separate, clipped subtitle strip. The current syllable stays on the
// reading axis, even when many consonants fall within a few graph pixels.
export function drawCaption(c: Pen, cues: Cue[], time: number, w: number, h: number) {
  const i = currentCue(cues, time)
  const cue = cues[i]
  const end = cue && Math.min(cues[i + 1]?.t ?? Infinity, cue.t + 0.85)
  const active = !!cue && time < end
  const center = w / 2,
    mid = h / 2 - 1
  c.fillStyle = '#0c1217'
  c.fillRect(0, 0, w, h)
  c.fillStyle = '#34414d'
  c.fillRect(0, 0, w, 1)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold 28px "Pretendard Variable",sans-serif'
  const half = active ? clamp(c.measureText(cue.text).width * 0.5 + 20, 36, 165) : 22
  if (active) {
    c.fillStyle = '#24352c'
    c.beginPath()
    c.roundRect(center - half, 6, half * 2, h - 12, 12)
    c.fill()
    c.fillStyle = '#d3ff98'
    c.fillText(cue.text, center, mid, half * 2 - 20)
    const length = half * 2 - 20,
      start = center - length / 2
    c.fillStyle = '#546759'
    c.fillRect(start, h - 11, length, 2)
    c.fillStyle = '#c3ff72'
    const progress = length * clamp((time - cue.t) / (end - cue.t), 0, 1)
    c.fillRect(start, h - 11, progress, 2)
    c.beginPath()
    c.arc(start + progress, h - 10, 2.6, 0, Math.PI * 2)
    c.fill()
  } else {
    c.fillStyle = '#708278'
    for (const dx of [-7, 0, 7]) c.fillRect(center + dx - 1.5, mid - 1.5, 3, 3)
  }
  for (const side of [-1, 1]) {
    let offset = half + 22
    for (let k = side > 0 ? i + 1 : active ? i - 1 : i; k >= 0 && k < cues.length; k += side) {
      const item = cues[k],
        delay = Math.abs(item.t - time)
      if (delay > 3 || offset > w / 2) break
      const size = offset < half + 25 ? 21 : 18
      c.font = '600 ' + size + 'px "Pretendard Variable",sans-serif'
      const width = Math.min(c.measureText(item.text).width, 180)
      if (offset + width > w / 2 - 10) break
      c.fillStyle = side > 0 ? '#e2e5ff' : '#b1c0cc'
      c.globalAlpha = Math.min(1, (w / 2 - offset) / 260, (3 - delay) * 2)
      c.fillText(item.text, center + side * (offset + width / 2), mid, width)
      offset += width + clamp(Math.abs(item.t - (cues[k + side]?.t ?? item.t)) * 56, 16, 54)
    }
  }
  c.globalAlpha = 1
}
