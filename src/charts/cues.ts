import { at, clamp, type Cue } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { currentCue } from '../phrase.ts'

export type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Cursor = Pick<Studio, 'song' | 'time' | 'bounds' | 'showLyrics'>

// Waveforms clip the cursor to the sample area. Spectrograms extend it
// through the technique lanes, including the two edge positions.
export function drawPlayhead(
  c: Pen,
  { time, bounds: [a, b] }: Pick<Cursor, 'time' | 'bounds'>,
  left: number,
  width: number,
  height: number,
  clip: boolean,
) {
  if (width <= 0 || height <= 0 || (!clip && (time < a || time > b))) return
  const x = left + (width * (time - a)) / (b - a)
  if (clip) {
    c.save()
    c.beginPath()
    c.rect(left, 0, width, height)
    c.clip()
  }
  c.fillStyle = '#0c1117ac'
  c.fillRect(x - 2, 0, 4, height)
  c.fillStyle = '#fff'
  c.fillRect(x - 0.75, 0, 1.5, height)
  if (clip) c.restore()
}

export type CueBox = { x: number; y: number; half: number; cue: Cue; current: boolean }
// Owned by a single stationary pitch chart. A viewport, font or data
// change invalidates it together with the chart behind the lyrics.
export type CueLayout = { active: number; paint: CueBox[]; targets: CueBox[] }
export function drawLyrics(
  c: Pen,
  s: Cursor,
  x: (time: number) => number,
  y: (hz: number) => number,
  top: number,
  bottom: number,
  alternate = false,
  cache?: { lyrics?: CueLayout },
) {
  const cues = s.song.lyrics?.cues,
    frames = s.song.guide?.frames
  if (!cues || !s.showLyrics || !frames) return
  const [start, end] = s.bounds
  const active = currentCue(cues, s.time)
  const left = x(start),
    right = x(end)
  if (right - left < 30) return
  const highlight = active >= 0 && s.time - cues[active].t < 0.85 && cues[active].t < end ? active : -1
  c.save()
  const small = bottom - top < 85
  // In a short plot a label centered on its note can block both adjacent
  // rows. Start at the top so an overlapping next syllable can use row two.
  const compact = bottom - top < 72
  c.font = small ? '700 12px "Pretendard Variable", sans-serif' : '700 15px "Pretendard Variable", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  let layout = cache?.lyrics
  if (!layout || layout.active !== highlight) {
    const occupied: CueBox[] = []
    const widths = new Map<string, number>()
    // Only boxes intersecting a shared column can collide. A wide syllable
    // occupies every column it spans, including both clipped edges.
    const columns: CueBox[][] = []
    function label(i: number, current: boolean) {
      const cue = cues![i]
      const { t, text } = cue
      const anchor = t + Math.min(0.08, 0.4 * ((cues![i + 1]?.t ?? end) - t))
      let half = widths.get(text)
      if (half == null) {
        half = clamp(c.measureText(text).width / 2 + 5, 12, (right - left) / 2)
        widths.set(text, half)
      }
      const xx = clamp(Math.max(x(anchor), x(t) + half), left + half, right - half)
      // Consonants can precede the first voiced frame of a syllable.
      let hz = 0
      if (!compact)
        for (const d of [0, 0.04, -0.04, 0.08, -0.08, 0.12]) {
          hz = at(frames, anchor + d)?.hz ?? 0
          if (hz) break
        }
      const above = clamp(hz ? y(hz) - (small ? 16 : 21) : top + 12, top + 12, bottom - 12)
      const first = Math.floor((xx - half) / 32)
      const last = Math.floor((xx + half) / 32)
      candidates: for (const yy of [above, above - 24, above + 24, above - 48, above + 48]) {
        if (!(yy >= top + 11 && yy <= bottom - 11)) continue
        for (let k = first; k <= last; k++) {
          const column = columns[k]
          if (!column) continue
          for (const box of column) {
            if (Math.abs(xx - box.x) < half + box.half && Math.abs(yy - box.y) < 24) continue candidates
          }
        }
        const box = { x: xx, y: yy, half, cue, current }
        for (let k = first; k <= last; k++) (columns[k] ??= []).push(box)
        occupied.push(box)
        break
      }
    }
    if (highlight >= 0) label(highlight, true)
    for (let i = Math.max(0, currentCue(cues, start)); i < cues.length && cues[i].t < end; i++) {
      if (cues[i].t >= start && i !== highlight) label(i, false)
    }
    // The active syllable claims space first, but keyboard navigation is chronological.
    const targets = highlight < 0 ? occupied : occupied.slice().sort((a, b) => a.cue.t - b.cue.t)
    layout = { active: highlight, paint: occupied, targets }
    if (cache) cache.lyrics = layout
  }
  for (const { x: xx, y: yy, half, cue, current } of layout.paint) {
    const { text } = cue
    const breath = alternate ? cue.alternate : cue.breath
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
  c.restore()
  return layout.targets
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
      c.globalAlpha = Math.min(1, (w / 2 - offset) / Math.min(260, w * 0.35), (3 - delay) * 2)
      c.fillText(item.text, center + side * (offset + width / 2), mid, width)
      offset += width + clamp(Math.abs(item.t - (cues[k + side]?.t ?? item.t)) * 56, 16, 54)
    }
  }
  c.globalAlpha = 1
}
