import { seconds } from '../audio/core.ts'
import type { Pen } from './cues.ts'
import type { movieLayout } from './layout.ts'
import { guideColor, voiceColor } from './pitch.ts'

// Eight readings per second align with both the 24 fps encoder and 8 fps recovery path.
export const tableRate = 8
export type MovieTable = {
  title: string
  labels: string[]
  first: number
  readings: { guide?: string[]; voice?: string[] }[]
}

// Keep the original sample indices when sending a slice to the movie worker.
export function tableWindow(table: MovieTable, from: number, to: number): MovieTable {
  const first = Math.floor(from * tableRate)
  return { ...table, first, readings: table.readings.slice(first, Math.ceil(to * tableRate)) }
}

export function drawMovieTable(
  c: Pen,
  box: NonNullable<ReturnType<typeof movieLayout>['metrics']>,
  table: MovieTable,
  elapsed: number,
  { start, guideLabel, voiceLabel }: { start: number; guideLabel: string; voiceLabel: string },
  guide: boolean,
) {
  const { x, y, width, height, side } = box
  const i = Math.min(Math.floor(elapsed * tableRate) - table.first, table.readings.length - 1)
  const reading = table.readings[i]
  const time = seconds(start + (table.first + i) / tableRate, true)
  const columns = side ? 1 : 2
  const rows = table.labels.length / columns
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
  if (side) {
    c.font = '700 ' + size + 'px sans-serif'
    c.fillStyle = guideColor
    c.fillText(table.title, pad, line * 0.56, col - 2 * pad)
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
      c.fillText(header ? (side || group ? time : table.title) : table.labels[k], left, mid, labelWidth)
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
