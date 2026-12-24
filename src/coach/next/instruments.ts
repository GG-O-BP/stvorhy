import { SR, type Segment } from '../../audio/core.ts'
import { percentile } from '../analysis.ts'
export function clock([s0, s1]: Segment, [a0, a1]: Segment) {
  if (![s0, s1, a0, a1].every(Number.isFinite) || s1 <= s0 || a1 <= a0) return
  const rate = (a1 - a0) / (s1 - s0)
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(a0 - s0) || !Number.isFinite(a1 - s1)) return
  return {
    rate,
    delay: a0 - s0,
    drift: a1 - s1 - (a0 - s0),
    audio: (s: number) => a0 + (s - s0) * rate,
    sensor: (t: number) => s0 + (t - a0) / rate,
  }
}
export type Clock = NonNullable<ReturnType<typeof clock>>
export type SensorChannel = { name: string; role: string; unit: string; zero: string; gain: string }
export type Measurement = {
  times: number[]
  channels: SensorChannel[]
  data: number[][]
  period: number
  missing: Segment[][]
}
// A row is a single timestamp. Empty/NA values stay missing, never silently converted to zero.
export function columns(row: string, sep: string) {
  if (!row.includes('"')) return row.split(sep).map((x) => x.trim())
  const parts: string[] = []
  let active = false,
    v = ''
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '"') {
      if (active && row[i + 1] === '"') {
        v += '"'
        i++
      } else active = !active
    } else if (!active && row[i] === sep) {
      parts.push(v.trim())
      v = ''
    } else v += row[i]
  }
  if (active) throw Error('CSV')
  return [...parts, v.trim()]
}
export const csvCell = (v: unknown) => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
  const s = String(v ?? '')
  return '"' + (/^\s*[+=@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
}
export const csv = (rows: unknown[][]) =>
  '\ufeff' + rows.map((list) => list.map(csvCell).join(',')).join('\r\n') + '\r\n'
export function readSensors(text: string): Measurement {
  const rows = text
    .replace(/^\ufeff/, '')
    .split(/\r\n?|\n/)
    .filter((line) => line.trim())
  if (rows.length < 3 || rows.length > 1000001) throw Error('time')
  const sep = rows[0].includes('\t') ? '\t' : rows[0].includes(';') ? ';' : ','
  const [t, ...names] = columns(rows[0], sep)
  if (
    !/^(?:t|sec|time|s|ms|seconds?|timestamp)(?:[ _(\[]*m?s(?:ec(?:onds?)?)?[)\]]?)?$/i.test(t) ||
    !names.length ||
    names.some((n) => !n) ||
    names.length > 16 ||
    names.length * rows.length > 4000000
  )
    throw Error('header')
  const ms = /ms/i.test(t)
  const channels = names.map((n) => {
    const m = n.match(/^(.*?)\s*[\[(]([^()\[\]]+)[\])]$/)
    return { name: m?.[1] || n, role: 'raw', unit: m?.[2] ?? '', zero: '', gain: '' }
  })
  const data = names.map(() => [] as number[]),
    times: number[] = [],
    steps: number[] = []
  for (let i = 1; i < rows.length; i++) {
    const [raw, ...values] = columns(rows[i], sep)
    const now = Number(raw) / (ms ? 1000 : 1)
    if (
      raw === '' ||
      !Number.isFinite(now) ||
      Math.abs(now) > 1e11 ||
      now <= (times.at(-1) ?? -Infinity) ||
      values.length !== names.length
    )
      throw Error('time')
    if (times.length) steps.push(now - times.at(-1)!)
    times.push(now)
    values.forEach((v, j) => {
      if (v === '' || /^(n\/?a|nan|null|-)$/i.test(v)) data[j].push(NaN)
      else if (Number.isFinite(+v)) data[j].push(+v)
      else throw Error('value')
    })
  }
  const period = percentile(steps, 0.499999)
  if (!(period > 0) || !Number.isFinite(period)) throw Error('time')
  const missing = data.map((list) => {
    const gaps: Segment[] = []
    const add = (a: number, b: number) => {
      const last = gaps.at(-1)
      if (last && last[1] >= a - period * 0.1) last[1] = Math.max(last[1], b)
      else gaps.push([a, b])
    }
    for (let j = 0; j < times.length; j++) {
      if (j > 0 && times[j] - times[j - 1] > period * 1.6) add(times[j - 1] + period, times[j])
      if (!Number.isFinite(list[j])) add(times[j], times[j] + period)
    }
    return gaps
  })
  return { channels, data, times, period, missing }
}
export function channelScale({ unit, zero, gain }: SensorChannel) {
  if (!unit.trim() || !zero.trim() || !gain.trim() || ![+zero, +gain].every(Number.isFinite) || +gain === 0)
    return
  return (v: number) => (v - Number(zero)) * Number(gain)
}
export function sensorLayer(m: Measurement, i: number, clk: Clock, [lo, hi]: Segment) {
  const ch = m.channels[i],
    scale = channelScale(ch)
  const out: { t: number; y: number }[] = []
  const a = clk.sensor(lo),
    b = clk.sensor(hi)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return out
  // Keep both extrema of every display column, in time order. Do not
  // connect two spans separated by missing timestamps or empty cells.
  let low = 0,
    high = m.times.length
  while (low < high) {
    const k = (low + high) >>> 1
    if (m.times[k] < a) low = k + 1
    else high = k
  }
  const values = m.data[i]
  const push = (j: number) => out.push({ t: clk.audio(m.times[j]), y: scale ? scale(values[j]) : values[j] })
  let bin = -1,
    min = -1,
    max = -1,
    prev = -Infinity
  const flush = () => {
    if (min < 0) return
    push(Math.min(min, max))
    if (min !== max) push(Math.max(min, max))
    min = max = -1
  }
  for (let j = low; j < m.times.length; j++) {
    const x = m.times[j],
      v = values[j]
    if (x > b) break
    const cell = Math.floor(((x - a) / (b - a)) * 700)
    if (!Number.isFinite(v) || x - prev > m.period * 1.6) {
      flush()
      if (out.length && Number.isFinite(out.at(-1)!.y)) out.push({ t: clk.audio(x), y: NaN })
    } else if (bin !== cell) flush()
    prev = x
    bin = cell
    if (!Number.isFinite(v)) continue
    if (min < 0 || v < values[min]) min = j
    if (max < 0 || v > values[max]) max = j
  }
  flush()
  return out
}
// Scaling belongs to the display. The source values and the exported units
// stay unchanged, including sub-millivolt signals.
export function plotRange(points: { y: number }[]): Segment | undefined {
  let lo = Infinity,
    hi = -Infinity
  for (const p of points)
    if (Number.isFinite(p.y)) {
      lo = Math.min(lo, p.y)
      hi = Math.max(hi, p.y)
    }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return
  if (lo === hi) {
    const pad = Math.max(Math.abs(lo) * 0.05, 1e-6)
    return [lo - pad, hi + pad]
  }
  return [lo, hi]
}
export function assignChannel(channels: SensorChannel[], index: number, update: Partial<SensorChannel>) {
  const current = channels[index]
  const linked = update.role === 'oral' || update.role === 'nasal'
  return channels.map((ch, i) =>
    i === index
      ? { ...ch, ...update }
      : linked && ch.role === update.role && current.role !== ch.role
        ? { ...ch, role: current.role === 'oral' || current.role === 'nasal' ? current.role : 'raw' }
        : ch,
  )
}
export function annotated(m: Measurement, clk: Clock, [a, b]: Segment, word: string) {
  return csv([
    [
      'annotation',
      'audio_from_s',
      'audio_to_s',
      'sensor_from_s',
      'sensor_to_s',
      'channel',
      'role',
      'unit',
      'zero',
      'gain',
      'period_s',
      'samples',
      'missing_ranges_s',
      'rate',
      'offset_s',
      'declared_unit',
      'calibrated',
    ],
    ...m.channels.map((ch, i) => {
      const calibrated = channelScale(ch)
      const start = clk.sensor(a),
        end = clk.sensor(b)
      const count = m.times.reduce(
        (n, t, j) => n + Number(t >= start && t < end && Number.isFinite(m.data[i][j])),
        0,
      )
      return [
        word,
        a,
        b,
        start,
        end,
        ch.name,
        ch.role,
        calibrated ? ch.unit : 'raw',
        calibrated ? +ch.zero : '',
        calibrated ? +ch.gain : '',
        m.period,
        count,
        m.missing[i]
          .filter(([x, y]) => x < end && y > start)
          .map(([x, y]) => [Math.max(start, x), Math.min(end, y)].join('..'))
          .join(' / '),
        clk.rate,
        clk.audio(0),
        ch.unit,
        calibrated ? 1 : 0,
      ]
    }),
  ])
}
export const pairChannels = (x: Float32Array, y?: Float32Array) =>
  !!y && x.length === y.length && x.length > 0 && y.some((v, i) => Math.abs(v - x[i]) > 1e-7)
export type Drop = { kind: 'electrode' | 'quiet'; range: Segment }
export function drops(mic: Float32Array, egg: Float32Array, clk: Clock) {
  // Centred RMS in 20 ms blocks. A low band is only a candidate, not an event classification.
  const rms = (buf: Float32Array, from: number, to: number) => {
    const a = Math.round(from * SR),
      b = Math.round(to * SR)
    if (a < 0 || b > buf.length || b <= a) return NaN
    let sum = 0,
      sum2 = 0
    for (let j = a; j < b; j++) {
      sum += buf[j]
      sum2 += buf[j] * buf[j]
    }
    return Math.sqrt(Math.max(0, sum2 / (b - a) - (sum / (b - a)) ** 2))
  }
  const frames = [] as { t: number; m: number; e: number }[]
  for (let i = 0; i < Math.floor((mic.length / SR) * 50); i++) {
    const t = i / 50
    const m = rms(mic, t, t + 0.02),
      e = rms(egg, clk.sensor(t), clk.sensor(t + 0.02))
    if (Number.isFinite(e)) frames.push({ t, m, e })
  }
  const ref = percentile(
    frames.map((x) => x.e),
    0.85,
  )
  if (!frames.length) return []
  const baseline = ref > 1e-7 ? ref : frames.reduce((z, f) => Math.max(z, f.e), 0)
  if (!(baseline > 1e-7)) return []
  const gate = Math.max(
    1e-6,
    percentile(
      frames.map((x) => x.m),
      0.85,
    ) * 0.06,
  )
  const rows: Drop[] = []
  let previous = baseline
  for (const { t, e, m } of frames) {
    const last = rows.at(-1)
    const kind = m > gate ? 'electrode' : 'quiet'
    if (
      e < 0.035 * baseline ||
      e < 0.1 * previous ||
      (last?.kind === kind && t < last.range[1] + 0.001 && e < 0.1 * baseline)
    ) {
      if (last && last.kind === kind && t < last.range[1] + 0.001) last.range[1] = t + 0.02
      else rows.push({ kind, range: [t, t + 0.02] })
    }
    previous = e
  }
  return rows.filter((row) => row.range[1] - row.range[0] >= 0.039)
}
export function waveform(signal: Float32Array, [a, b]: Segment, clk: Clock, sign = 1, diff = false) {
  const n = Math.max(0, Math.ceil(clk.sensor(a) * SR)),
    z = Math.min(signal.length, Math.ceil(clk.sensor(b) * SR))
  const out = [] as { t: number; y: number }[]
  const stride = Math.max(1, Math.floor((z - n) / 640))
  for (let i = n; i < z; i += stride) {
    // Keep a peak per display bucket to avoid losing brief discontinuities.
    let best = 0,
      index = i
    for (let j = i; j < Math.min(z, i + stride); j++) {
      const sample = diff ? (j ? signal[j] - signal[j - 1] : 0) : signal[j]
      if (Math.abs(sample) > Math.abs(best)) {
        best = sample
        index = j
      }
    }
    out.push({ t: clk.audio(index / SR), y: sign * best })
  }
  return out
}
