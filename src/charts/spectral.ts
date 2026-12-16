import { at, clamp, detectTechniques, techniques, SR, type Track } from '../audio/core.ts'
import { drawTimeScale, priorColor } from './pitch.ts'
import { spectrum } from '../audio/fft.ts'
import type { Studio } from '../studio.ts'
import type { Pen, Cursor } from './cues.ts'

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
  return Array.from({ length: 256 }, (_, i) => {
    const p = (i / 255) * (colors.length - 1),
      a = Math.floor(p),
      b = Math.ceil(p)
    return colors[a].map((v, j) => v + (colors[b][j] - v) * (p - a))
  })
}
const scales = { 선셋: palette('선셋'), 오션: palette('오션'), 흑백: palette('흑백') }
export function position(f: number, c: Config) {
  return c.log
    ? Math.log(Math.max(f, 1) / Math.max(1, c.min)) / Math.log(c.max / Math.max(1, c.min))
    : (f - c.min) / (c.max - c.min)
}
export function frequency(frac: number, c: Config) {
  const low = Math.max(1, c.min)
  return c.log ? low * (c.max / low) ** frac : c.min + (c.max - c.min) * frac
}
function spectrogram(
  track: Track,
  cfg: Config,
  available: number,
  start: number,
  end: number,
  height: number,
  width: number,
  cache: Map<number, Uint8ClampedArray>,
) {
  const img = new ImageData(width, height)
  const colors = scales[cfg.palette]
  const samples = track.samples.subarray(0, available)
  const hop = Math.max(1, Math.round(((end - start) * SR) / width))
  const ys = Array.from({ length: height }, (_, i) =>
    clamp(Math.round((frequency(1 - i / Math.max(1, height - 1), cfg) * cfg.n) / SR), 1, cfg.n / 2 - 1),
  )
  if (cache.size > width * 3) cache.clear()
  // A movie renderer slides the PCM window along this same timeline.
  const origin = Math.round(track.start * SR)
  for (let x = 0; x < width; x++) {
    const center = Math.round(((start + ((end - start) * x) / width) * SR) / hop) * hop
    const mid = center - origin
    if (mid < 0 || mid >= available) continue
    let column = cache.get(center)
    if (!column) {
      const bins = spectrum(samples, mid, cfg.n)
      column = new Uint8ClampedArray(height * 4)
      for (let y = 0; y < height; y++) {
        const i = ys[y],
          hi = y ? ys[y - 1] : i
        let v = bins[i]
        for (let k = i + 1; k < hi; k++) v = Math.max(v, bins[k])
        const [r, g, b] = colors[clamp(Math.round(255 * (1 + (v + cfg.boost) / cfg.range)), 0, 255)]
        const addr = y * 4
        column[addr] = r
        column[addr + 1] = g
        column[addr + 2] = b
        column[addr + 3] = 255
      }
      if (mid + cfg.n / 2 <= available) cache.set(center, column)
    }
    for (let y = 0; y < height; y++) {
      const pos = (y * width + x) * 4,
        j = y * 4
      img.data[pos] = column[j]
      img.data[pos + 1] = column[j + 1]
      img.data[pos + 2] = column[j + 2]
      img.data[pos + 3] = 255
    }
  }
  return img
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
  cache: Map<number, Uint8ClampedArray>
  buffer: HTMLCanvasElement | OffscreenCanvas
}
export function drawSpectro(
  c: Pen,
  s: Cursor & Pick<Studio, 'shown' | 'loop'>,
  track: Track | undefined,
  cfg: Config,
  w: number,
  h: number,
  l: number,
  right: number,
  available: number,
  { cache, buffer }: SpectralCache,
  ink: string,
  placeholder = '',
) {
  const [a, b] = s.bounds,
    gw = w - l - right,
    gh = spectralHeight(h)
  if (gw <= 0 || gh <= 0) return
  const x = (sec: number) => l + (gw * (sec - a)) / (b - a)
  const y = (f: number) => gh * (1 - position(f, cfg))
  c.fillStyle = '#10171c'
  c.fillRect(0, 0, w, h)
  const from = track ? clamp(x(track.start), l, w - right) : l
  const until = track ? clamp(x(track.start + available / SR), l, w - right) : l
  if (track) {
    const width = Math.min(Math.ceil(gw), Math.max(4, Math.ceil((b - a) * 96))),
      height = Math.round(gh)
    if (buffer.width !== width || buffer.height !== height) {
      cache.clear()
      buffer.width = width
      buffer.height = height
    }
    const ctx = buffer.getContext('2d')!
    const img = spectrogram(track, cfg, available, a, b, height, width, cache)
    ctx.putImageData(img, 0, 0)
    c.save()
    c.beginPath()
    c.rect(from, 0, until - from, gh)
    c.clip()
    c.drawImage(buffer, l, 0, gw, gh)
    for (const k of [
      ...(cfg.partials ? [1, 2, 3, 4, 5, 6, 7, 8] : []),
      ...(cfg.sub ? [0.5, 1 / 3, 0.25] : []),
    ]) {
      c.beginPath()
      let connected = false
      c.setLineDash(k < 1 ? [4, 4] : [])
      c.lineWidth = k === 1 ? 1.6 : 1
      c.strokeStyle = k < 1 ? '#fda3d5' : k === 1 ? ink : '#76f8e493'
      for (let i = 0; i <= gw; i += 3) {
        const hz = cfg.f0 || at(track.frames, a + (i / gw) * (b - a))?.hz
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
  if (track && h > gh)
    for (let x = from; x < until; x += 3) {
      const point = at(track.frames, a + ((b - a) * (x - l)) / gw)
      if (!point) continue
      for (const name of detectTechniques(point, s.shown).labels) {
        const i = techniques.indexOf(name)
        c.fillStyle = colors[i]
        c.fillRect(x, gh + Math.max(0, i - 1) * lane, Math.min(3, until - x), lane)
      }
    }
  if (s.loop) {
    const [from, to] = s.loop.map((t) => clamp(x(t), l, w - right))
    c.fillStyle = '#b2bdff1a'
    c.fillRect(from, 0, to - from, gh)
    c.fillStyle = priorColor
    for (const t of s.loop) if (t >= a && t <= b) c.fillRect(x(t) - 0.75, 0, 1.5, gh)
  }
  if (s.time >= a && s.time <= b) {
    c.fillStyle = '#0c1117ac'
    c.fillRect(x(s.time) - 2, 0, 4, h)
    c.fillStyle = '#fff'
    c.fillRect(x(s.time) - 0.75, 0, 1.5, h)
  }
}
