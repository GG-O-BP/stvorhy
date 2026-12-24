import { clamp, SR, type Segment, type Track } from '../audio/core.ts'
export type Cut = { take: string; range: Segment }
export type Fade = { ms: number; balance: number; margin: number }
export type Playlist = { source: string; key: number; tempo: number; cuts: Cut[]; fade?: Fade }
export function replaceCut(cuts: Cut[], range: Segment, take?: string) {
  const [a, b] = range
  const next: Cut[] = []
  for (const old of cuts) {
    const [u, v] = old.range
    if (v <= a || u >= b) next.push(old)
    else {
      if (a - u >= 0.01) next.push({ take: old.take, range: [u, a] })
      if (v - b >= 0.01) next.push({ take: old.take, range: [b, v] })
    }
  }
  if (take && b > a) next.push({ take, range })
  next.sort((a, b) => a.range[0] - b.range[0])
  const result: Cut[] = []
  for (const item of next) {
    const last = result.at(-1)
    if (last?.take === item.take && Math.abs(last.range[1] - item.range[0]) < 1 / SR)
      last.range[1] = item.range[1]
    else result.push({ ...item, range: [...item.range] })
  }
  return result
}
const sample = (n: number) => Math.round(n * SR)
export function envelope(track: Track, range: Segment) {
  const [a, b] = range.map(sample)
  const offset = sample(track.start)
  const width = (b - a) / 420
  let d = ''
  for (let k = 0; k < 420; k++) {
    let peak = 0
    const lo = Math.max(0, Math.floor(a + k * width) - offset),
      hi = Math.min(track.samples.length, Math.ceil(a + (k + 1) * width) - offset)
    for (let i = lo; i < hi; i++) peak = Math.max(peak, Math.abs(track.samples[i]))
    if (hi > lo) {
      const v = 0.35 + 15 * Math.sqrt(peak)
      d += 'M' + k + ' ' + (16 - v).toFixed(1) + 'V' + (16 + v).toFixed(1)
    }
  }
  return d
}
// The source clock is never warped. Retain only one decoded take and its right handle.
export async function assemble(
  cuts: Cut[],
  load: (id: string) => Promise<Track>,
  fadeMs: number,
  balance = 0.5,
) {
  if (!cuts.length || !Number.isFinite(fadeMs) || !Number.isFinite(balance) || fadeMs < 0 || fadeMs > 100)
    throw Error('연결할 구간을 확인하세요.')
  const range: Segment = [cuts[0].range[0], cuts.at(-1)!.range[1]]
  const start = sample(range[0]),
    len = sample(range[1]) - start
  if (start < 0 || len < 1 || len > 1800 * SR) throw Error('한 번에 30분 안에서 이어 붙이세요.')
  const output = new Float32Array(len)
  let prev: { data: Float32Array; left: number } | undefined,
    last = -1
  const left = sample((fadeMs * clamp(balance, 0, 1)) / 1000)
  const after = sample((fadeMs * (1 - clamp(balance, 0, 1))) / 1000)
  const handle = Math.max(left, after)
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i],
      tr = await load(cut.take)
    const from = sample(cut.range[0]) - start,
      to = sample(cut.range[1]) - start
    const pos = sample(tr.start) - start
    if (from < last || from < pos - 1 || to <= from || to > len || to > pos + tr.samples.length + 1)
      throw Error('녹음 밖으로 나가는 구간이 있습니다.')
    output.set(tr.samples.subarray(Math.max(0, from - pos), to - pos), Math.max(from, pos))
    const n = Math.min(handle, Math.floor((to - from) / 2))
    let blend = false
    if (prev && last === from && from >= pos) {
      // Use only available source samples on either side. A tolerated
      // one-sample rounding gap before the track must not index from its end.
      const l = Math.min(prev.left, Math.max(0, from - pos), n, left),
        r = Math.min(prev.data.length - prev.left, n, after)
      const width = l + r
      if (width > 2) {
        const a = prev.data.subarray(prev.left - l, prev.left + r)
        const b = tr.samples.subarray(from - pos - l, from - pos + r)
        let ab = 0,
          aa = 0,
          bb = 0
        for (let j = 0; j < width; j++) {
          ab += a[j] * b[j]
          aa += a[j] ** 2
          bb += b[j] ** 2
        }
        const rho = clamp(ab / Math.sqrt(1e-20 + aa * bb), 0, 1)
        for (let j = 0; j < width; j++) {
          const t = 0.5 - 0.5 * Math.cos((Math.PI * j) / (width - 1)),
            u = 1 - t
          output[from - l + j] = (u * a[j] + t * b[j]) / Math.sqrt(u * u + t * t + 2 * u * t * rho)
        }
        blend = true
      }
    }
    if (!blend) {
      for (let j = 0; j < n; j++) output[from + j] *= j / n
      if (prev) for (let j = 0; j < prev.left; j++) output[last - 1 - j] *= j / prev.left
    }
    const right = Math.max(0, Math.min(n, tr.samples.length + pos - to))
    const end = Math.min(tr.samples.length, to - pos)
    prev = { data: tr.samples.slice(end - n, end + right), left: n }
    last = to
  }
  const tail = Math.min(handle, Math.floor((last - (sample(cuts.at(-1)!.range[0]) - start)) / 2))
  for (let j = 0; j < tail; j++) output[last - 1 - j] *= j / tail
  let peak = 1
  for (let j = 0; j < len; j++) peak = Math.max(peak, Math.abs(output[j]))
  if (peak > 1) for (let i = 0; i < len; i++) output[i] /= peak
  return { samples: output, range }
}

// Apply the preceding sources only within this selection. Preserve any later
// changes made elsewhere on the timeline, even if neighbouring cuts merged.
export function restorePiece(current: Cut[], prior: Cut[], range: Segment) {
  let next = replaceCut(current, range)
  for (const v of prior) {
    const a = Math.max(v.range[0], range[0]),
      b = Math.min(v.range[1], range[1])
    if (b > a) next = replaceCut(next, [a, b], v.take)
  }
  return next
}
export function boundary(cuts: Cut[], index: number, t: number, left: Segment, right: Segment) {
  const a = cuts[index - 1],
    b = cuts[index]
  if (!a || !b || Math.abs(a.range[1] - b.range[0]) > 1 / SR) return
  const lo = Math.max(right[0], a.range[0] + 0.04),
    hi = Math.min(left[1], b.range[1] - 0.04)
  if (lo > hi) return
  const value = clamp(t, lo, hi)
  const next = cuts.map((v, i): Cut =>
    i === index - 1
      ? { ...v, range: [v.range[0], value] }
      : i === index
        ? { ...v, range: [value, v.range[1]] }
        : v,
  )
  return { lo, hi, value, next }
}
