import { SR, step, midi, type Track, type Segment, type Frame, type Cue } from '../audio/core.ts'
import { currentCue } from '../phrase.ts'
import { voiced, type Edit } from './analysis.ts'
import type { evaluate } from './performance.ts'

type Result = ReturnType<typeof evaluate>
export type Moment = {
  start: number
  end: number
  number?: number
  target?: number
  heard?: number
  syllable: string
  row?: Result['rows'][number]
  status: '차이' | '미대응' | '검토' | '대응'
  extra: boolean
  mark?: '확인' | '보류'
  weight: number
}

export function moments(result: Result, cues: Cue[], edits: Edit[], pitch: boolean, free: boolean) {
  const spec = result.criteria
  const withTime = !free && spec?.mode !== 'pitch'
  const marks = new Map<number, '확인' | '보류'>()
  for (const e of edits)
    if (e.action === '확인' || e.action === '보류') marks.set(Math.round(e.range[0] * 1000), e.action)
  const lyric = (t: number, end: number) => {
    const i = currentCue(cues, Math.min(end, t + 0.08))
    if (i < 0 || t - cues[i].t > 3) return ''
    return cues[i].text
  }
  const items: Moment[] = result.notes.map(({ goal: g, row, number }) => {
    const weight =
      row && !row.over && result.stable
        ? Math.max(
            pitch && spec?.mode !== 'rhythm'
              ? Math.abs(row.center ?? row.cents ?? 0) / Math.max(1, spec?.cents ?? 50)
              : 0,
            withTime ? Math.abs(row.onset ?? 0) / Math.max(1, spec?.entry ?? 110) : 0,
            withTime && row.onset != null ? Math.abs(row.duration) / Math.max(1, spec?.length ?? 140) : 0,
          )
        : 0
    return {
      start: g.start,
      end: g.end,
      target: g.pitch,
      heard: row?.pitch,
      number,
      row,
      weight,
      syllable: lyric(g.start, g.end),
      extra: false,
      mark: marks.get(Math.round(g.start * 1000)),
      status: !row ? '미대응' : !result.stable || row.over ? '검토' : weight > 1 ? '차이' : '대응',
    }
  })
  for (const n of result.unpaired)
    items.push({
      start: n.start,
      end: n.end,
      heard: n.pitch,
      extra: true,
      syllable: lyric(n.start, n.end),
      weight: 0,
      status: '미대응',
    })
  return items.sort((a, b) => a.start - b.start)
}

export function listenRange(item: Moment, bounds: Segment, padding: number): Segment {
  return [
    Math.max(bounds[0], Math.min(item.start, item.row?.heard ?? Infinity) - padding),
    Math.min(bounds[1], Math.max(item.end, item.row?.until ?? 0) + padding),
  ]
}

// All excerpts keep their wall-clock offset and level. Pad partial takes
// with silence and soften only the edges of the playback copy.
export function excerpt(track: Track, [a, b]: Segment) {
  const first = Math.round(a * SR),
    length = Math.round(b * SR) - first
  const start = Math.round(track.start * SR) - first
  const left = Math.max(0, start),
    right = Math.min(length, start + track.samples.length)
  if (right <= left || length > SR * 1800 || !Number.isSafeInteger(length)) return
  const clip = new Float32Array(length)
  clip.set(track.samples.subarray(left - start, right - start), left)
  const fade = Math.min(Math.round(0.004 * SR), Math.floor((right - left) / 2))
  for (let k = 0; k < fade; k++) {
    const gain = 0.5 - 0.5 * Math.cos((k * Math.PI) / fade)
    clip[left + k] *= gain
    clip[right - 1 - k] *= gain
  }
  return clip
}

export function framesIn(data: Frame[], [a, b]: Segment) {
  let lo = 0,
    hi = data.length
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (data[m].t < a) lo = m + 1
    else hi = m
  }
  let end = lo
  while (end < data.length && data[end].t < b) end++
  return data.slice(lo, end)
}

export function pitchTrace(data: Frame[], x: (time: number) => number, y: (pitch: number) => number) {
  let prior = -Infinity,
    path = ''
  for (const frame of data) {
    if (!voiced(frame)) {
      prior = -Infinity
      continue
    }
    const command = frame.t - prior > step * 1.6 || frame.boundary === 'start' ? 'M' : 'L'
    path += command + x(frame.t).toFixed(2) + ' ' + y(midi(frame.hz)).toFixed(2)
    prior = frame.t
  }
  return path
}
