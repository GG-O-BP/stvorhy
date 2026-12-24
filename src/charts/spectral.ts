import {
  clamp,
  detectTechniques,
  frameReader,
  techniques,
  SR,
  type Frame,
  type Technique,
  type Track,
} from '../audio/core.ts'
import { drawTimeScale, priorColor } from './pitch.ts'
import { powerDb, transform } from '../audio/fft.ts'
import type { Studio } from '../studio.ts'
import { drawPlayhead, type Pen } from './cues.ts'

export const palettes = {
  선셋: ['080e24', '241a51', '6e267c', 'c34268', 'f77f4a', 'ffd578', 'ffffec'],
  오션: ['08121e', '0c2e49', '115981', '039aa2', '30dfb1', 'c8ffbb', 'fffbdb'],
  흑백: ['ffffff', 'cccccc', '969696', '555555', '222222', '000000'],
}
export const initial = {
  n: 4096,
  min: 40,
  max: 6000,
  log: true,
  palette: '선셋' as keyof typeof palettes,
  range: 85,
  boost: 0,
  partials: true,
  sub: true,
  f0: 0,
}
export type Config = typeof initial
function palette(name: keyof typeof palettes) {
  const colors = palettes[name].map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  // Pack the same clamped RGBA bytes as ImageData, regardless of byte order.
  const bytes = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < 256; i++) {
    const p = (i / 255) * (colors.length - 1),
      a = Math.floor(p),
      b = Math.ceil(p)
    bytes.set(
      colors[a].map((v, j) => v + (colors[b][j] - v) * (p - a)),
      i * 4,
    )
    bytes[i * 4 + 3] = 255
  }
  return new Uint32Array(bytes.buffer)
}
const scales = { 선셋: palette('선셋'), 오션: palette('오션'), 흑백: palette('흑백') }
function axisSpan(c: Config) {
  return c.log ? Math.log(c.max / Math.max(1, c.min)) : c.max - c.min
}
export function position(f: number, c: Config, span = axisSpan(c)) {
  return (c.log ? Math.log(Math.max(f, 1) / Math.max(1, c.min)) : f - c.min) / span
}
export function frequency(frac: number, c: Config) {
  const low = Math.max(1, c.min)
  return c.log ? low * (c.max / low) ** frac : c.min + (c.max - c.min) * frac
}
export function spectralWidth(gw: number, start: number, end: number) {
  // Subtracting two moving timestamps can turn a 672-column window into
  // 672.0000000000001. Resizing the canvas would discard every cached FFT.
  return Math.min(Math.ceil(gw), Math.max(4, Math.ceil((end - start) * 96 - 1e-7)))
}
// Invert powerDb one dB inside the clipped part of the palette. A negative
// threshold simply disables this shortcut for very deep display ranges.
export function paletteFloor(cfg: Pick<Config, 'n' | 'range' | 'boost'>) {
  return cfg.range > 0 ? ((10 ** (-(cfg.range + cfg.boost + 1) / 10) - 1e-14) * cfg.n * cfg.n) / 16 : 0
}
function raster(cfg: Config, width: number, height: number) {
  const img = new ImageData(width, height)
  const ys = Uint32Array.from({ length: height }, (_, i) =>
    clamp(Math.round((frequency(1 - i / Math.max(1, height - 1), cfg) * cfg.n) / SR), 1, cfg.n / 2 - 1),
  )
  // Two rows may use the same low bin, but the first can cover a wider
  // band. Reuse only rows whose complete band contains that single bin.
  const repeat = Uint8Array.from(ys, (bin, y) =>
    Number(y > 0 && ys[y - 1] === bin && (y === 1 || ys[y - 2] <= bin + 1)),
  )
  return {
    img,
    repeat,
    offset: NaN,
    start: NaN,
    end: NaN,
    origin: NaN,
    available: NaN,
    pixels: new Uint32Array(img.data.buffer),
    ys,
    columns: new Array<Uint32Array | undefined>(width),
  }
}

function spectrogram(
  track: Track,
  cfg: Config,
  available: number,
  start: number,
  end: number,
  height: number,
  width: number,
  layer: SpectralCache,
) {
  const { cache, buffer } = layer
  if (!layer.raster || buffer.width !== width || buffer.height !== height) {
    cache.clear()
    buffer.width = width
    buffer.height = height
    layer.raster = raster(cfg, width, height)
  }
  const r = layer.raster
  const origin = Math.round(track.start * SR)
  if (
    r.start === start &&
    r.end === end &&
    r.origin === origin &&
    r.available === available &&
    available === track.samples.length &&
    cache.size
  )
    return
  r.start = start
  r.end = end
  r.available = available
  r.origin = origin
  const { img, pixels, ys, repeat, columns } = r
  const colors = scales[cfg.palette]
  const floor = paletteFloor(cfg)
  const samples = track.samples.subarray(0, available)
  const hop = Math.max(1, Math.round(((end - start) * SR) / width))
  if (cache.size > width * 3) {
    // Retain the overlapping window when scrolling, including at a block boundary.
    const low = start * SR - hop,
      high = end * SR + hop
    for (const center of cache.keys()) if (center < low || center > high) cache.delete(center)
  }
  // Shift the overlapping raster in one contiguous copy. Rounded FFT hops
  // can move adjacent columns differently. Check each one against the cache
  // and overwrite the exposed edges, including any gaps between tracks.
  const offset = Math.round((start * SR) / hop)
  const delta = offset - layer.raster.offset
  layer.raster.offset = offset
  let first = width,
    last = -1,
    left = 0,
    right = width
  if (delta && Math.abs(delta) < width) {
    left = Math.max(0, -delta)
    right = width - Math.max(0, delta)
    columns.copyWithin(left, Math.max(0, delta))
    pixels.copyWithin(left, Math.max(0, delta))
    first = 0
    last = width - 1
  }
  for (let x = 0; x < width; x++) {
    const center = Math.round(((start + ((end - start) * x) / width) * SR) / hop) * hop
    const mid = center - origin
    const visible = mid >= 0 && mid < available
    let column = visible ? cache.get(center) : undefined
    if (visible && !column) {
      const bins = transform(cfg.n).forward(samples, mid - cfg.n / 2)
      column = new Uint32Array(height)
      for (let y = 0; y < height; y++) {
        if (repeat[y]) {
          column[y] = column[y - 1]
          continue
        }
        const i = ys[y],
          hi = y ? ys[y - 1] : i
        // dB is monotone. Reduce the visible band first, then round once
        // to the same Float32 dB value returned by spectrum() at the probe.
        let power = bins[2 * i] ** 2 + bins[2 * i + 1] ** 2
        for (let k = i + 1; k < hi; k++) power = Math.max(power, bins[2 * k] ** 2 + bins[2 * k + 1] ** 2)
        if (power < floor) {
          column[y] = colors[0]
          continue
        }
        const v = Math.fround(powerDb(power, cfg.n))
        column[y] = colors[clamp(Math.round(255 * (1 + (v + cfg.boost) / cfg.range)), 0, 255)]
      }
      if (mid + cfg.n / 2 <= available) cache.set(center, column)
    }
    // Reuse stationary columns while the cursor moves. Incomplete FFTs at
    // the live edge always get a fresh column. Clear any newly exposed gap.
    if (x >= left && x < right && columns[x] === column) continue
    columns[x] = column
    first = Math.min(first, x)
    last = x
    for (let y = 0; y < height; y++) pixels[y * width + x] = column ? column[y] : 0
  }
  if (last >= first) buffer.getContext('2d')!.putImageData(img, 0, 0, first, 0, last - first + 1, height)
}
export const colors = ['#48d8ba', '#ff9288', '#ffd664', '#b4c9ff', '#f0a3e0', '#b8a1f3']
const lane = 2
// Clean and distorted share the first lane. Other cues keep their own row.
export const spectralHeight = (h: number) => h - (h >= 80 ? (techniques.length - 1) * lane : 0)

export function spectrumSettings(): Config {
  try {
    return JSON.parse(localStorage.getItem('expert') || 'null') ?? initial
  } catch {
    return initial
  }
}
export type SpectralCache = {
  cache: Map<number, Uint32Array>
  buffer: HTMLCanvasElement | OffscreenCanvas
  raster?: ReturnType<typeof raster>
}
export function drawSpectro(
  c: Pen,
  s: Pick<Studio, 'bounds' | 'shown' | 'loop'> & { time?: number; labels?: Map<Frame, Technique[]> },
  track: Track | undefined,
  cfg: Config,
  w: number,
  h: number,
  l: number,
  right: number,
  available: number,
  layer: SpectralCache,
  ink: string,
  placeholder = '',
) {
  const [a, b] = s.bounds,
    gw = w - l - right,
    gh = spectralHeight(h)
  if (gw <= 0 || gh <= 0) return
  const x = (sec: number) => l + (gw * (sec - a)) / (b - a)
  const span = axisSpan(cfg)
  const y = (f: number) => gh * (1 - position(f, cfg, span))
  c.fillStyle = '#10171c'
  c.fillRect(0, 0, w, h)
  const from = track ? clamp(x(track.start), l, w - right) : l
  const until = track ? clamp(x(track.start + available / SR), l, w - right) : l
  const pointAt = frameReader(track?.frames ?? [])
  if (track) {
    const width = spectralWidth(gw, a, b),
      height = Math.round(gh)
    spectrogram(track, cfg, available, a, b, height, width, layer)
    c.save()
    c.beginPath()
    c.rect(from, 0, until - from, gh)
    c.clip()
    c.drawImage(layer.buffer, l, 0, gw, gh)
    const harmonics = [
      ...(cfg.partials ? [1, 2, 3, 4, 5, 6, 7, 8] : []),
      ...(cfg.sub ? [0.5, 1 / 3, 0.25] : []),
    ]
    const pitches = []
    if (harmonics.length) {
      for (let i = 0; i <= gw; i += 3) pitches.push(cfg.f0 || pointAt(a + (i / gw) * (b - a))?.hz)
    }
    for (const k of harmonics) {
      c.beginPath()
      let connected = false
      c.setLineDash(k < 1 ? [4, 4] : [])
      c.lineWidth = k === 1 ? 1.6 : 1
      c.strokeStyle = k < 1 ? '#fda3d5' : k === 1 ? ink : '#76f8e493'
      for (let i = 0; i <= gw; i += 3) {
        const hz = pitches[i / 3]
        if (!hz) {
          connected = false
          continue
        }
        if (connected) c.lineTo(l + i, y(k * hz))
        else c.moveTo(l + i, y(k * hz))
        connected = true
      }
      c.stroke()
    }
    c.restore()
  } else {
    c.fillStyle = '#9ba8c3'
    c.font = '13px "Pretendard Variable"'
    c.textAlign = 'center'
    c.fillText(placeholder, l + gw / 2, gh / 2, Math.max(1, gw - 12))
  }
  c.fillStyle = '#c4cce1'
  c.font = '11px "Manrope Variable"'
  c.textBaseline = 'alphabetic'
  c.textAlign = 'right'
  const marks = cfg.log
    ? [10, 20, 40, 80, 100, 200, 300, 500, 800, 1000, 2000, 3000, 5000, 8000, 10000, 16000, 20000]
    : Array.from({ length: 6 }, (_, i) => Math.round(frequency(i / 5, cfg)))
  let prev = h + 40
  for (const f of marks) {
    const py = y(f)
    if (py < 19 || py > gh || prev - py < 19) continue
    prev = py
    c.fillText(String(f), l - 8, clamp(py + 4, 11, gh - 2))
    c.fillStyle = '#9fb2d22a'
    c.fillRect(l, py, gw, 1)
    c.fillStyle = '#c4cce1'
  }
  c.textAlign = 'center'
  c.fillStyle = ink
  c.fillRect(0, 0, 2.5, gh)
  c.font = '600 11px "Manrope Variable", sans-serif'
  c.textBaseline = 'middle'
  c.fillText('Hz', l / 2, 10)
  c.font = '600 11px "Manrope Variable", sans-serif'
  drawTimeScale(c, [a, b], w, gw, x, 0, gh, false)
  if (track && h > gh) {
    // Keep only a few screens of classifications as the viewport moves.
    // A single frame can also cover many pixels when zoomed in.
    const { labels, shown } = s
    if (labels && labels.size > gw) labels.clear()
    let last = -1
    for (let x = from; x < until; x += 3) {
      const point = pointAt(a + ((b - a) * (x - l)) / gw)
      if (!point) continue
      let active = labels?.get(point)
      if (!active) {
        active = detectTechniques(point, shown).labels
        labels?.set(point, active)
      }
      for (const name of active) {
        const i = techniques.indexOf(name)
        if (last !== i) c.fillStyle = colors[i]
        last = i
        c.fillRect(x, gh + Math.max(0, i - 1) * lane, Math.min(3, until - x), lane)
      }
    }
  }
  if (s.loop) {
    const [from, to] = s.loop.map((t) => clamp(x(t), l, w - right))
    c.fillStyle = '#b2bdff1a'
    c.fillRect(from, 0, to - from, gh)
    c.fillStyle = priorColor
    for (const t of s.loop) if (t >= a && t <= b) c.fillRect(x(t) - 0.75, 0, 1.5, gh)
  }
  if (s.time != null) drawPlayhead(c, { time: s.time, bounds: [a, b] }, l, gw, h, false)
}
