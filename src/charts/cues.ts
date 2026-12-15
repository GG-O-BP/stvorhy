import { at, clamp } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { currentCue } from '../phrase.ts'

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Cursor = Pick<Studio, 'song' | 'time' | 'bounds' | 'showLyrics'>

export function drawLyrics(
  c: Pen,
  s: Cursor,
  x: (time: number) => number,
  y: (hz: number) => number,
  top: number,
  bottom: number,
  dark = false,
) {
  const cues = s.song.lyrics?.cues,
    frames = s.song.guide?.frames
  if (!cues || !s.showLyrics || !frames) return
  const [start, end] = s.bounds
  const active = currentCue(cues, s.time)
  const left = x(start),
    right = x(end)
  if (right - left < 30) return
  const occupied: { x: number; y: number; half: number }[] = []
  c.save()
  c.font = '700 14px "Pretendard Variable", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  function label(i: number, current: boolean) {
    const { t, text } = cues![i]
    const anchor = t + Math.min(0.08, 0.4 * ((cues![i + 1]?.t ?? end) - t))
    const half = Math.min(c.measureText(text).width / 2 + 3, (right - left) / 2)
    const xx = clamp(x(anchor), left + half, right - half)
    // Consonants can precede the first voiced frame of a syllable.
    let hz = 0
    for (const d of [0, 0.04, -0.04, 0.08, -0.08, 0.12]) {
      hz = at(frames, anchor + d)?.hz ?? 0
      if (hz) break
    }
    let yy = clamp(hz ? y(hz) - 19 : top + 12, top + 12, bottom - 14)
    for (const box of occupied) {
      if (Math.abs(xx - box.x) < half + box.half && Math.abs(yy - box.y) < 20) yy = box.y - 21
    }
    if (yy < top + 10 || occupied.some((b) => Math.abs(xx - b.x) < half + b.half && Math.abs(yy - b.y) < 20))
      return
    occupied.push({ x: xx, y: yy, half })
    if (current) {
      c.beginPath()
      c.roundRect(xx - half, yy - 10, half * 2, 20, 5)
      c.fillStyle = '#643eb3'
      c.fill()
    } else {
      c.strokeStyle = dark ? '#10182c' : 'white'
      c.lineWidth = 4
      c.strokeText(text, xx, yy, half * 2 - 5)
    }
    c.fillStyle = current ? 'white' : dark ? '#e5deff' : '#634abd'
    c.fillText(text, xx, yy, half * 2 - 5)
  }
  const highlight = active >= 0 && s.time - cues[active].t < 0.85 && cues[active].t < end
  if (highlight) label(active, true)
  for (let i = Math.max(0, currentCue(cues, start)); i < cues.length && cues[i].t < end; i++) {
    if (cues[i].t >= start && (!highlight || i !== active)) label(i, false)
  }
  c.restore()
}
