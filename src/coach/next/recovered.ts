import { SR, type Song, type Segment } from '../../audio/core.ts'
import { bedVersion } from '../criteria.ts'
import type { Setting } from '../book.ts'
export type CaptureInfo = {
  source: string
  name: string
  library?: string
  guide?: string
  guideStart?: number
  backing?: string
  offset: number
  start: number
  end?: number
  tempo: number
  key: number
  backingKey: number
  at: number
}
export function captureInfo(
  song: Song,
  setting: Setting,
  start: number,
  end?: number,
  library?: string,
): CaptureInfo {
  return {
    source: song.uid ?? '',
    name: song.name,
    library,
    start,
    end,
    offset: setting.offset,
    tempo: setting.tempo,
    key: setting.key,
    backingKey: setting.backingKey ?? setting.key,
    guide: bedVersion(song.guide?.samples) || undefined,
    guideStart: song.guide?.start,
    backing: bedVersion(song.backing) || undefined,
    at: Date.now(),
  }
}
export function recoveryTarget(song: Song, offset: number) {
  return JSON.stringify([
    song.uid,
    song.duration,
    song.guide?.start,
    bedVersion(song.guide?.samples),
    song.backing ? offset : undefined,
    bedVersion(song.backing),
  ])
}
export function sameVersion(info: CaptureInfo, song: Song, offset: number) {
  return (
    !!info.source &&
    song.uid === info.source &&
    (info.guideStart == null || info.guideStart === song.guide?.start) &&
    (!song.backing || info.offset === offset) &&
    info.guide === (bedVersion(song.guide?.samples) || undefined) &&
    info.backing === (bedVersion(song.backing) || undefined)
  )
}
export type Damaged = { info?: CaptureInfo; samples: Float32Array; chunks: Segment[]; holes: Segment[] }
// Every sample belongs to exactly one block or one explicit gap. Imported
// references are also used for raw previews, so declared gaps must be silent.
function validTimeline(v: Damaged) {
  let block = 0,
    hole = 0,
    pos = 0
  const frame = (t: number) => Math.round(t * SR)
  while (block < v.chunks.length || hole < v.holes.length) {
    const chunk = v.chunks[block],
      gap = v.holes[hole]
    const empty = gap && (!chunk || gap[0] < chunk[0])
    const [a, b] = empty ? v.holes[hole++] : v.chunks[block++]
    const end = frame(b)
    if (frame(a) !== pos || end <= pos || end > v.samples.length) return false
    for (; pos < end; pos++) {
      if (!Number.isFinite(v.samples[pos]) || (empty && v.samples[pos] !== 0)) return false
    }
  }
  return pos === v.samples.length
}
export function validDamaged(v: Damaged) {
  const info = v?.info
  const valid = (r: Segment) =>
    Array.isArray(r) &&
    r.length === 2 &&
    r.every(Number.isFinite) &&
    r[0] >= 0 &&
    r[1] > r[0] &&
    r[1] <= v.samples.length / SR + 0.00001
  return (
    !!v &&
    v.samples instanceof Float32Array &&
    v.samples.length <= SR * 7200 &&
    v.samples.length > 0 &&
    Array.isArray(v.holes) &&
    v.holes.length <= 50000 &&
    v.holes.every(valid) &&
    Array.isArray(v.chunks) &&
    v.chunks.length > 0 &&
    v.chunks.length < 50000 &&
    v.chunks.every(valid) &&
    validTimeline(v) &&
    (info == null ||
      (typeof info.name === 'string' &&
        typeof info.source === 'string' &&
        [info.guide, info.backing, info.library].every((x) => x == null || typeof x === 'string') &&
        [info.start, info.tempo, info.key, info.backingKey, info.at, info.offset].every(Number.isFinite) &&
        info.start >= 0 &&
        info.tempo > 0 &&
        (info.guideStart == null || Number.isFinite(info.guideStart)) &&
        (info.end == null || (Number.isFinite(info.end) && info.end >= info.start))))
  )
}

// Feed blocks in ascending sample order. Modern takes carry their final
// extent, so reconstruction needs one allocation and one block of scratch.
export function recoveryBuffer(info?: CaptureInfo, extent = 0) {
  const limit = SR * 7200
  let length = Number.isSafeInteger(extent) && extent >= 0 && extent <= limit ? extent : 0
  let samples = new Float32Array(0)
  const holes: Segment[] = [],
    chunks: Segment[] = []
  let last = 0
  function append(i: number, x: unknown) {
    if (
      !Number.isSafeInteger(i) ||
      i < 0 ||
      !(x instanceof Float32Array) ||
      !x.length ||
      i + x.length > limit
    )
      return
    length = Math.max(length, i + x.length)
    if (length > samples.length) {
      const next = new Float32Array(Math.min(limit, Math.max(length, Math.ceil(samples.length * 1.5))))
      next.set(samples)
      samples = next
    }
    if (i < last) return
    if (i > last) holes.push([last / SR, i / SR])
    samples.set(x, i)
    last = i + x.length
    chunks.push([i / SR, last / SR])
  }
  function finish(): Damaged {
    if (!chunks.length) length = 0
    if (last < length) holes.push([last / SR, length / SR])
    return { samples: samples.length === length ? samples : samples.slice(0, length), info, holes, chunks }
  }
  return { append, finish }
}

export function reassemble(
  parts: { i: number; x?: Float32Array }[],
  info?: CaptureInfo,
  extent = 0,
): Damaged {
  const buffer = recoveryBuffer(info, extent)
  for (const { i, x } of parts.filter((v) => Number.isSafeInteger(v.i)).sort((a, b) => a.i - b.i))
    buffer.append(i, x)
  return buffer.finish()
}

export function placement(v: Damaged, local: Segment, guide: Segment, duration: number) {
  const scale = (guide[1] - guide[0]) / (local[1] - local[0])
  if (!(
    local[0] >= 0 &&
    local[1] <= v.samples.length / SR + 0.00001 &&
    local[1] - local[0] > 0.05 &&
    guide[0] >= 0 &&
    guide[1] <= duration + 0.00001 &&
    scale >= 0.5 &&
    scale <= 2
  ))
    return
  if (local.some((t) => v.holes.some(([a, b]) => a < t && t < b))) return
  const start = guide[0] - scale * local[0],
    end = start + (v.samples.length / SR) * scale
  return {
    scale,
    start,
    end,
    holes: v.holes.map(([a, b]): Segment => [start + a * scale, start + b * scale]),
  }
}
export function referenceSlice(v: Damaged, map: NonNullable<ReturnType<typeof placement>>, [a, b]: Segment) {
  const length = Math.round((b - a) * SR)
  if (!Number.isSafeInteger(length) || length <= 0 || length > 90 * SR) return
  const out = new Float32Array(length)
  for (let i = 0; i < out.length; i++) {
    const x = ((a - map.start) * SR + i) / map.scale
    if (x < 0 || x >= v.samples.length) continue
    const k = Math.floor(x),
      frac = x - k
    out[i] = v.samples[k] * (1 - frac) + (v.samples[k + 1] ?? 0) * frac
  }
  for (const [from, to] of map.holes) {
    if (to <= a || from >= b) continue
    out.fill(0, Math.max(0, Math.floor((from - a) * SR)), Math.min(out.length, Math.ceil((to - a) * SR)))
  }
  return out
}
