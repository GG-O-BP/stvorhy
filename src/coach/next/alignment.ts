import { clamp, SR, type Frame, type Segment } from '../../audio/core.ts'
import { barPositions, clock, checkScore, type Sheet } from '../score.ts'
import { notePositions } from '../notes.ts'
import { attacks } from '../tools/music.ts'
import { probeChanges, type Anchor } from '../tools/arrange.ts'
export { probeChanges }
export type Pair = { i: number; j: number; distance: number }
// Edit alignment of discrete events. Insertions and deletions are real gaps, never duplicated notes.
export function sequencePairs(a: number[], b: number[], pitch = true): Pair[] {
  const cols = b.length + 1
  if (cols * (a.length + 1) > 32e6) throw Error('더 짧은 구간으로 나눠 주세요.')
  const path = new Uint8Array((a.length + 1) * cols)
  let costs = Float64Array.from({ length: cols }, (_, i) => i)
  const diff = (i: number, j: number) => {
    const d = Math.abs(a[i] - b[j])
    return pitch ? Math.min(d, 0.24 + Math.abs(d - 12), 0.48 + Math.abs(d - 24)) : d
  }
  for (let i = 1; i <= a.length; i++) {
    const row = new Float64Array(cols)
    row[0] = i
    for (let j = 1; j < cols; j++) {
      const v = diff(i - 1, j - 1)
      const exact = costs[j - 1] + (pitch ? Math.min(2.1, v * 1.6) : v ? 2.1 : 0)
      const skip = costs[j] + 1,
        added = row[j - 1] + 1
      const best = (row[j] = Math.min(exact, skip, added))
      path[i * cols + j] = best === exact ? 1 : best === skip ? 2 : 3
    }
    costs = row
  }
  let i = a.length,
    j = b.length
  const pairs: Pair[] = []
  while (i && j) {
    const dir = path[i * cols + j]
    if (dir === 1) {
      i--
      j--
      pairs.push({ i, j, distance: diff(i, j) })
    } else if (dir === 2) i--
    else j--
  }
  return pairs.reverse()
}
export type Suggestion = {
  beat: number
  time: number
  bar?: number
  skip?: boolean
  locked?: boolean
  uncertain?: boolean
  end?: boolean
}
export function alignBars(sheet: Sheet, frames: Frame[], r: Segment, shift = 0, rate = 1) {
  const edges = barPositions(sheet),
    heard = notePositions(frames, r)
  const notes = sheet.parts[sheet.selected].notes,
    sec = clock(sheet.tempo)
  const locked = (sheet.sync ?? []).filter((x) => x.locked)
  // Split the search at confirmed downbeats. Repeated verses on either side
  // of a pin can have identical notes, but must not compete for the same audio.
  const pairs: Pair[] = []
  let a = 0,
    b = 0
  for (const pin of [...locked, { beat: Infinity, time: Infinity }]) {
    let nextA = a,
      nextB = b
    while (nextA < notes.length && notes[nextA].start < pin.beat - 1e-5) nextA++
    while (nextB < heard.length && heard[nextB].start * rate < pin.time - 0.09 * rate) nextB++
    if (nextA > a && nextB > b) {
      const part = sequencePairs(
        notes.slice(a, nextA).map((x) => x.note + shift),
        heard.slice(b, nextB).map((x) => x.pitch),
      )
      for (const x of part) if (x.distance < 0.65) pairs.push({ ...x, i: x.i + a, j: x.j + b })
    }
    a = nextA
    b = nextB
  }
  if (!pairs.length) return []
  const evidence = pairs.map((p) => ({
    beat: notes[p.i].start,
    time: heard[p.j].start * rate,
    end: heard[p.j].end * rate,
    stop: notes[p.i].end,
    delta: p.distance,
  }))
  const last = evidence.at(-1)!
  const points: Suggestion[] = []
  let cursor = 0,
    first = 0
  for (let bar = 0; bar < edges.length; bar++) {
    const beat = edges[bar],
      next = edges[bar + 1] ?? Infinity
    while (cursor < evidence.length && evidence[cursor].beat < beat - 1e-5) cursor++
    while (first < notes.length && notes[first].start < beat - 1e-5) first++
    const right = evidence[cursor],
      left = evidence[cursor - 1]
    const manual = locked.find((l) => Math.abs(l.beat - beat) < 1e-5)
    const skip =
      !manual &&
      !locked.some((l) => l.beat > beat && l.beat < next) &&
      notes[first]?.start < next &&
      (!right || right.beat >= next)
    let time = sec(beat)
    if (right && Math.abs(right.beat - beat) < 1e-5) time = right.time
    else if (left && right) {
      const ratio = (sec(beat) - sec(left.beat)) / (sec(right.beat) - sec(left.beat))
      time = left.time + (right.time - left.time) * ratio
    } else if (!left && right) time = right.time - (sec(right.beat) - sec(beat))
    else time = last.end + Math.max(0, sec(beat) - sec(last.stop))
    const uncertain =
      skip || !right || right.beat > beat + 0.25 || right.delta > 0.25 || !!points.at(-1)?.skip
    points.push({
      beat: manual?.beat ?? beat,
      bar,
      time: manual?.time ?? clamp(time, r[0] * rate, r[1] * rate),
      skip,
      locked: !!manual,
      uncertain: !manual && (uncertain || time < r[0] * rate || time > r[1] * rate),
      end: bar === edges.length - 1,
    })
  }
  for (const m of locked) if (!points.some((p) => Math.abs(p.beat - m.beat) < 1e-5)) points.push({ ...m })
  points.sort((a, b) => a.beat - b.beat)
  return omitBars(points)
}
function omitBars(points: Suggestion[]) {
  for (let i = points.length - 2; i >= 0; i--) if (points[i].skip) points[i].time = points[i + 1].time
  return points
}
export function adjustBar(points: Suggestion[], index: number, patch: Partial<Suggestion>) {
  const next = points.map((x) => ({ ...x }))
  const p = next[index]
  if (!p || (p.locked && patch.locked !== false) || (p.end && patch.skip)) return points
  if (p.skip && patch.skip === false) {
    const a = next
        .slice(0, index)
        .reverse()
        .find((x) => !x.skip),
      b = next[index + 1]
    if (b) {
      const ratio = a ? (p.beat - a.beat) / (b.beat - a.beat) : 0.5
      p.time = (a?.time ?? 0) * (1 - ratio) + b.time * ratio
      p.uncertain = true
    }
  }
  Object.assign(p, patch)
  return omitBars(next)
}
export function mappedSheet(sheet: Sheet, points: Suggestion[]) {
  if (points.length < 2) throw Error('두 지점 이상 선택하세요.')
  if (points.some((p) => p.skip && (p.end || p.locked))) throw Error('잠근 위치를 확인하세요.')
  const sync = points.filter((p) => !p.skip).map(({ beat, time, locked }) => ({ beat, time, locked }))
  if (sync.length < 2 || sync.some((v, i) => i && v.time - sync[i - 1].time < 0.025))
    throw Error('지점의 순서와 간격을 확인하세요.')
  if (
    sheet.sync?.some((x) => x.locked && !sync.some((y) => y.beat === x.beat && y.time === x.time && y.locked))
  )
    throw Error('잠근 위치를 확인하세요.')
  const omitted = points.flatMap((p) => (p.skip && p.bar != null && !p.end ? [p.bar] : []))
  if (omitted.length) {
    const edges = barPositions(sheet)
    if (omitted.some((i) => sync.some((p) => p.beat >= edges[i] && p.beat < edges[i + 1])))
      throw Error('잠근 위치를 확인하세요.')
  }
  return checkScore({ ...sheet, sync, omitted })
}
export function savedAnchors(data?: string) {
  if (!data) return
  try {
    const xs: Anchor[] = JSON.parse(data)
    if (
      Array.isArray(xs) &&
      xs.every((x) => x && typeof x === 'object' && (x.skip == null || typeof x.skip === 'boolean')) &&
      probeChanges(xs, Infinity, Infinity)?.every((x) => !x.outside)
    )
      return xs
  } catch {
    /* unrelated or obsolete entry */
  }
}
export function initialAnchors(length: number, duration: number, offset: number): Anchor[] {
  const start = Math.max(0, offset),
    end = Math.min(duration, length + offset)
  if (end - start < 0.025)
    return [
      { bar: 0, audio: 0 },
      { bar: duration, audio: length },
    ]
  return [
    { bar: start, audio: start - offset },
    { bar: end, audio: end - offset },
  ]
}
export function residuals(pairs: Anchor[], events: number[], targets: number[], offset = 0) {
  const windows = probeChanges(pairs, Infinity, Infinity)
  if (!windows) return []
  const sorted = [...events].sort((a, b) => a - b)
  const nearby = (t: number, scale: number) => {
    let lo = 0,
      hi = sorted.length
    while (lo < hi) {
      const j = (hi + lo) >> 1
      if (sorted[j] < t) lo = j + 1
      else hi = j
    }
    let d = Infinity
    for (const v of [sorted[lo - 1], sorted[lo]]) if (Math.abs(v - t) < Math.abs(d)) d = v - t
    if (Math.abs(d / scale) < 0.45) return Math.round((1000 * d) / scale)
  }
  return windows.map((part) => {
    const { a, b, rate } = part
    const values = targets
      .filter((t) => t >= a.bar && t < b.bar)
      .map((t) => ({
        t,
        before: nearby(t - offset, 1),
        after: a.skip ? undefined : nearby(a.audio + (t - a.bar) * rate, rate),
      }))
    return { ...part, values }
  })
}
export function backingBeats(samples: Float32Array) {
  return attacks({ start: 0, samples, frames: [] }, -49)
}
export function twoBeats(t: number, bpm: number, duration: number): Segment {
  return [clamp(t - 120 / bpm, 0, duration), clamp(t + 120 / bpm, 0, duration)]
}
export function shiftedExcerpt(samples: Float32Array, offset: number, [a, b]: Segment) {
  const n = Math.round(b * SR) - Math.round(a * SR),
    start = Math.round(a * SR) - Math.round(offset * SR)
  const dst = new Float32Array(n)
  if (start + n > 0 && start < samples.length)
    dst.set(samples.subarray(Math.max(0, start), start + n), Math.max(0, -start))
  return dst
}
