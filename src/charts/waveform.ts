import { clamp, SR, type Track } from '../audio/core.ts'
import { drawPlayhead, type Pen } from './cues.ts'
import { drawTimeScale, priorColor, type PitchView } from './pitch.ts'

const stride = 128
const pageSize = 512
// Summarize only complete blocks that have actually arrived. Edges are read
// directly so an impulse never leaks across a selection or the recording head.
export function waveReader(samples: Float32Array) {
  // Allocate only the visible spans of long tracks, even at high zoom.
  const pages: Float64Array[] = []
  function read(begin: number, end: number) {
    let low = Infinity,
      high = -Infinity,
      power = 0
    for (let i = begin; i < end; i++) {
      const v = samples[i]
      low = Math.min(low, v)
      high = Math.max(high, v)
      power += v * v
    }
    return { low, high, power }
  }
  return (from: number, to: number, available = samples.length) => {
    const start = Math.max(0, Math.ceil(from))
    const end = Math.min(Math.ceil(to), samples.length, available)
    if (start >= end) return
    const first = Math.ceil(start / stride)
    const last = Math.floor(end / stride)
    if (last <= first) return read(start, end)
    const edge = read(start, first * stride)
    const tail = read(last * stride, end)
    let low = Math.min(edge.low, tail.low),
      high = Math.max(edge.high, tail.high),
      power = edge.power + tail.power
    for (let i = first; i < last; i++) {
      const page = Math.floor(i / pageSize)
      const blocks = (pages[page] ??= new Float64Array(pageSize * 3).fill(NaN))
      const j = (i % pageSize) * 3
      if (Number.isNaN(blocks[j])) {
        const b = read(i * stride, (i + 1) * stride)
        blocks[j] = b.low
        blocks[j + 1] = b.high
        blocks[j + 2] = b.power
      }
      low = Math.min(low, blocks[j])
      high = Math.max(high, blocks[j + 1])
      power += blocks[j + 2]
    }
    return { low, high, power }
  }
}

export type WaveReader = ReturnType<typeof waveReader>

// Every track uses the same fixed gain. The compressed scale keeps quiet
// attacks visible without normalizing one singer against the other.
export function amplitude(v: number, decibels: boolean) {
  const magnitude = decibels ? 1 + (20 * Math.log10(Math.abs(v))) / 48 : Math.abs(v)
  return Math.sign(v) * clamp(magnitude, 0, 1)
}

export function drawWaveform(
  c: Pen,
  s: Pick<PitchView, 'bounds' | 'loop'> & { time?: number },
  track: Track | undefined,
  read: WaveReader | undefined,
  w: number,
  h: number,
  left: number,
  right: number,
  available: number,
  {
    ink,
    name,
    decibels,
    ruler,
    pixelColumns,
  }: {
    ink: string
    name: string
    decibels: boolean
    ruler: boolean
    pixelColumns?: boolean
  },
) {
  const [a, b] = s.bounds,
    gw = w - left - right,
    gh = h - (ruler ? 20 : 0)
  if (gw <= 0 || gh <= 0) return
  const x = (time: number) => left + (gw * (time - a)) / (b - a)
  const mid = gh / 2,
    y = (v: number) => mid - amplitude(v, decibels) * (mid - 2)
  c.fillStyle = '#10171c'
  c.fillRect(0, 0, w, h)
  c.fillStyle = ink + '0c'
  c.fillRect(0, 0, w, gh)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = '600 11px "Manrope Variable", sans-serif'
  drawTimeScale(c, s.bounds, w, gw, x, 0, gh, ruler)
  if (gh >= 56) {
    c.fillStyle = '#a8bbca'
    c.fillText(decibels ? '0 dB' : '+1', left / 2, 10)
    c.fillText(decibels ? '0 dB' : '−1', left / 2, gh - 9)
    c.fillStyle = ink + '26'
    for (const v of [-1, 1]) c.fillRect(left, y(v * (decibels ? 10 ** (-24 / 20) : 0.5)), gw, 1)
  }
  c.font = '700 11px "Pretendard Variable", sans-serif'
  c.fillStyle = ink
  c.fillText(name, left / 2, mid, left - 7)
  c.fillRect(0, 0, 2.5, gh)
  c.fillStyle = ink + '45'
  c.fillRect(left, Math.floor(mid), gw, 1)
  c.save()
  c.beginPath()
  c.rect(left, 0, gw, gh)
  c.clip()
  if (track && read) {
    const origin = (a - track.start) * SR
    const density = pixelColumns ? c.getTransform().a : Math.min(2, c.getTransform().a)
    const columns = Math.round(gw * density),
      samplesPerColumn = ((b - a) * SR) / columns
    const limit = Math.min(available, track.samples.length)
    const start = Math.max(0, Math.floor(origin)),
      end = Math.min(limit, Math.ceil(origin + (b - a) * SR) + 1)
    if (samplesPerColumn <= 4) {
      c.beginPath()
      c.strokeStyle = ink
      c.lineWidth = 1.4
      for (let i = start; i < end; i++) {
        const xx = left + ((i - origin) * gw) / (SR * (b - a)),
          yy = y(track.samples[i])
        c.lineTo(xx, yy)
        if (samplesPerColumn < 0.21) {
          c.fillStyle = ink
          c.fillRect(xx - 1.5, yy - 1.5, 3, 3)
        }
        if (Math.abs(track.samples[i]) >= 1) {
          c.fillStyle = '#ff8174'
          c.fillRect(xx - 1.5, yy - 2, 3, 4)
        }
      }
      c.stroke()
    } else {
      // A single column contains the actual signed extrema. Highlight only
      // the portion inside ±RMS, including on asymmetric transients.
      const peaks = new Path2D(),
        body = new Path2D(),
        overload = new Path2D()
      // On a software movie canvas a compound path of thousands of touching
      // rectangles is expensive to antialias. Each column is one output pixel.
      const bars = pixelColumns ? new Float32Array(columns * 2) : undefined
      const dx = bars ? 1 / density : gw / columns
      c.fillStyle = ink + '60'
      const first = Math.max(0, Math.floor(-origin / samplesPerColumn))
      for (let j = first; j < columns; j++) {
        const from = Math.max(0, Math.ceil(origin + j * samplesPerColumn))
        if (from >= limit) break
        const to = Math.min(limit, Math.ceil(origin + (j + 1) * samplesPerColumn))
        const data = read(from, to, limit)
        if (!data) continue
        const { low, high, power } = data,
          rms = Math.sqrt(power / (to - from))
        const xx = left + j * dx,
          top = y(high),
          bottom = y(low)
        if (bars) c.fillRect(xx, top, dx, Math.max(0.75, bottom - top))
        else peaks.rect(xx, top, dx + 0.1, Math.max(0.75, bottom - top))
        const above = y(Math.min(rms, high)),
          below = y(Math.max(-rms, low))
        if (bars) {
          bars[2 * j] = above
          bars[2 * j + 1] = below
        } else if (below > above) body.rect(xx, above, dx, below - above)
        if (high >= 1) overload.rect(xx, 0, Math.max(dx, 1.5), 3)
        if (low <= -1) overload.rect(xx, gh - 3, Math.max(dx, 1.5), 3)
      }
      if (!bars) c.fill(peaks)
      const depth = c.createLinearGradient(0, 0, 0, gh)
      depth.addColorStop(0, ink)
      depth.addColorStop(0.18, ink)
      depth.addColorStop(0.48, ink + '38')
      depth.addColorStop(0.5, '#142330')
      depth.addColorStop(0.52, ink + '38')
      depth.addColorStop(0.82, ink)
      depth.addColorStop(1, ink)
      c.fillStyle = depth
      if (bars) {
        for (let j = first; j < columns; j++) {
          const top = bars[2 * j],
            bottom = bars[2 * j + 1]
          if (bottom > top) c.fillRect(left + j * dx, top, dx, bottom - top)
        }
      } else c.fill(body)
      c.fillStyle = '#091522b0'
      c.fillRect(left, Math.floor(mid), gw, 1)
      c.fillStyle = '#ff8174'
      c.fill(overload)
    }
  }
  if (s.loop) {
    const [from, to] = s.loop.map(x)
    c.fillStyle = '#b2bdff1a'
    c.fillRect(from, 0, to - from, gh)
    c.fillStyle = priorColor
    for (const edge of [from, to]) c.fillRect(edge - 0.75, 0, 1.5, gh)
  }
  c.restore()
  if (s.time != null) drawPlayhead(c, { time: s.time, bounds: [a, b] }, left, gw, gh, true)
}
