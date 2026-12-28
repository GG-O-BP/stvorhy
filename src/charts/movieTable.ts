import { harmonicLabels, harmonicLevel, type Acoustics } from '../audio/acoustics.ts'
import { clamp, seconds, SR } from '../audio/core.ts'
import type { Pen } from './cues.ts'
import type { movieLayout } from './layout.ts'
import { guideColor, voiceColor } from './pitch.ts'
import { frequency, position, type Config } from './spectral.ts'

// Eight readings per second align with both the 24 fps encoder and 8 fps recovery path.
export const tableRate = 8
type Pair<T> = { guide?: T; voice?: T }
type Box = NonNullable<ReturnType<typeof movieLayout>['metrics']>
type Labels = { guideLabel: string; voiceLabel: string }
type PartialFrame = { curve: Uint8Array; levels: string[] }
export type MovieTable = {
  title: string
  labels: string[]
  first: number
  readings: Pair<string[]>[]
  partials?: Pair<PartialFrame>[]
}

// Keep the strongest bin per column so a narrow peak survives downsampling.
// 0 is an empty column, 1–201 represent -100 to 0 dB in half-decibel steps.
// As in the lab, display gain affects the trace, never the measured levels.
export function movieSpectrum(a: Acoustics | null, cfg: Config): PartialFrame | undefined {
  if (!a) return
  const curve = new Uint8Array(768)
  const stop = Math.min(a.bins.length, (cfg.max * cfg.n) / SR)
  for (let j = Math.max(1, Math.ceil((cfg.min * cfg.n) / SR)); j < stop; j++) {
    const x = Math.round(position((j * SR) / cfg.n, cfg) * (curve.length - 1))
    const level = 201 + Math.round(clamp(a.bins[j] + cfg.boost, -100, 0) * 2)
    if (level > curve[x]) curve[x] = level
  }
  return { curve, levels: harmonicLabels.map((_, i) => harmonicLevel(a, i)) }
}

// Keep the original sample indices when sending a slice to the movie worker.
export function tableWindow(table: MovieTable, from: number, to: number): MovieTable {
  const first = Math.floor(from * tableRate)
  const end = Math.ceil(to * tableRate)
  return {
    ...table,
    first,
    readings: table.readings.slice(first, end),
    partials: table.partials?.slice(first, end),
  }
}

function drawCells(
  c: Pen,
  { x, y, width, height, side }: Box,
  labels: string[],
  reading: Pair<string[]>,
  title: string,
  headerText: string,
  { guideLabel, voiceLabel }: Labels,
  guide: boolean,
) {
  const columns = side ? 1 : 2
  const rows = labels.length / columns
  const col = width / columns
  const line = height / (rows + (side ? 2 : 1))
  const size = Math.min(line * 0.67, col / (guide ? 16 : 13))
  const pad = size * 0.72
  const cell = Math.min(size * 4.35, col * (guide ? 0.26 : 0.34))
  const labelWidth = col - pad * 2 - cell * (guide ? 2 : 1)
  c.save()
  c.translate(x, y)
  c.fillStyle = '#141e28'
  c.fillRect(0, 0, width, height)
  c.fillStyle = '#22303c'
  c.fillRect(0, 0, width, line * (side ? 2 : 1))
  c.fillStyle = '#1c2834'
  for (let j = 2; j <= rows; j += 2) c.fillRect(0, (j + Number(side)) * line, width, line)
  c.fillStyle = '#465561'
  c.fillRect(side ? 0 : col, 0, 1, height)
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  if (side) {
    c.font = '700 ' + size + 'px sans-serif'
    c.fillStyle = guideColor
    c.fillText(title, pad, line * 0.56, col - 2 * pad)
  }
  for (let group = 0; group < columns; group++) {
    const left = group * col + pad
    const right = (group + 1) * col - pad
    for (let row = 0; row <= rows; row++) {
      const k = group * rows + row - 1
      const mid = (row + Number(side) + 0.53) * line
      const header = !row
      c.textAlign = 'left'
      c.font = (header ? '700 ' : '500 ') + size + 'px sans-serif'
      c.fillStyle = header ? guideColor : '#b9c8d4'
      c.fillText(header ? (side || group ? headerText : title) : labels[k], left, mid, labelWidth)
      c.textAlign = 'right'
      c.font = '600 ' + size + 'px sans-serif'
      if (guide) {
        c.fillStyle = guideColor
        c.fillText(header ? guideLabel : (reading.guide?.[k] ?? '—'), right - cell, mid, cell - 4)
      }
      c.fillStyle = voiceColor
      c.fillText(header ? voiceLabel : (reading.voice?.[k] ?? '—'), right, mid, cell - 4)
    }
  }
  c.restore()
}

function drawSpectrum(
  c: Pen,
  { x, y, width, height }: Box,
  frame: Pair<PartialFrame>,
  { spectrum: cfg, guideLabel, voiceLabel }: Labels & { spectrum: Config },
  guide: boolean,
) {
  const size = Math.min(width / 26, height / 10.5)
  const left = 4 * size
  const top = 2.1 * size
  const w = width - left - 2 * size
  const h = height - top - 2.1 * size
  c.save()
  c.translate(x, y)
  c.fillStyle = '#0d1520'
  c.fillRect(0, 0, width, height)
  c.font = '600 ' + size + 'px sans-serif'
  c.textBaseline = 'middle'
  c.textAlign = 'right'
  c.fillStyle = '#b9c8d4'
  c.fillText('dBFS', left - size * 0.5, size * 0.8)
  c.fillText('Hz', left - size, height - size * 0.8)
  for (let i = 0; i <= 4; i++) {
    const y = top + (h * i) / 4
    c.fillStyle = '#34414d'
    c.fillRect(left, y, w, 0.8)
    c.fillStyle = '#b9c8d4'
    c.fillText(String(-i * 25 - cfg.boost), left - size * 0.5, y)
  }
  for (let i = 0; i <= 5; i++) {
    const x = left + (w * i) / 5
    c.fillStyle = '#2a3642'
    c.fillRect(x, top, 0.8, h)
    c.fillStyle = '#b9c8d4'
    c.textAlign = i ? 'center' : 'left'
    c.fillText(String(Math.round(frequency(i / 5, cfg))), x, height - size * 0.8, w / 6)
  }
  c.textAlign = 'left'
  c.lineJoin = 'round'
  for (const [key, label, color] of [
    ['guide', guideLabel, guideColor],
    ['voice', voiceLabel, voiceColor],
  ] as const) {
    if (!guide && key === 'guide') continue
    const x = left + (guide && key === 'voice' ? w / 2 : 0)
    c.fillStyle = c.strokeStyle = color
    c.setLineDash(key === 'guide' ? [size * 0.46, size * 0.24] : [])
    c.lineWidth = size * 0.14
    c.beginPath()
    c.moveTo(x, size * 0.8)
    c.lineTo(x + 2.5 * size, size * 0.8)
    c.stroke()
    c.fillText(label, x + size * 3, size * 0.8, w / 2 - size * 3)
    const curve = frame[key]?.curve
    if (!curve) continue
    c.beginPath()
    for (let j = 0; j < curve.length; j++) {
      if (curve[j]) c.lineTo(left + (j * w) / (curve.length - 1), top + ((201 - curve[j]) * h) / 200)
    }
    c.stroke()
  }
  c.restore()
}

export function drawMovieTable(
  c: Pen,
  box: Box,
  table: MovieTable,
  elapsed: number,
  settings: Labels & { start: number; spectrum: Config },
  guide: boolean,
) {
  const i = Math.min(Math.floor(elapsed * tableRate) - table.first, table.readings.length - 1)
  const time = seconds(settings.start + (table.first + i) / tableRate, true)
  const partials = table.partials?.[i]
  const { x, y, width, height, side } = box
  // In a narrow sidebar the plot spans both tables. In a bottom strip the
  // taller metrics table sits next to the plot and two groups of six harmonics.
  const split = Math.round(width * (side ? 0.56 : 0.38))
  const plot = Math.round(height * (side ? 0.3 : 0.55))
  const metrics = partials
    ? { x, y: side ? y + plot : y, width: split, height: side ? height - plot : height, side: true }
    : box
  drawCells(c, metrics, table.labels, table.readings[i], table.title, time, settings, guide)
  if (!partials) return
  const levels = { x: x + split, y: y + plot, width: width - split, height: height - plot, side }
  drawSpectrum(
    c,
    { ...box, x: side ? x : levels.x, width: side ? width : levels.width, height: plot },
    partials,
    settings,
    guide,
  )
  drawCells(
    c,
    levels,
    harmonicLabels,
    { guide: partials.guide?.levels, voice: partials.voice?.levels },
    side ? 'H1–H12' : 'dBFS',
    'dBFS',
    settings,
    guide,
  )
}
