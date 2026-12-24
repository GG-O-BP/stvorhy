import { transposeProgression } from '../tools/music.ts'
import { clamp, type Segment } from '../../audio/core.ts'
import { audioClock, barPositions, checkScore, type Sheet } from '../score.ts'
import type { FileInfo } from './mediaCut.ts'
export function barRange(s: Sheet, start: number, count: number, rate: number, countPickup = true) {
  const edges = barPositions(s),
    to = audioClock(s)
  const pickup =
    edges[1] < (s.meter[0] * 4) / s.meter[1] - 0.001 && !s.changes?.some((t) => t.at === edges[1])
  const skipped = new Set(s.omitted)
  const present = edges
    .slice(0, -1)
    .map((_, i) => i)
    .filter((i) => i >= start && !skipped.has(i))
  const picks = present.slice(0, count + Number(!countPickup && present[0] === 0 && pickup))
  if (
    !picks.length ||
    !(rate > 0 && Number.isInteger(start) && start >= 0 && Number.isInteger(count) && count > 0)
  )
    return
  const left = edges[picks[0]],
    right = edges[picks.at(-1)! + 1]
  return {
    pickup: pickup && picks[0] === 0,
    first: picks[0] + 1,
    range: [to(left) / rate, to(right) / rate] as Segment,
    beats: [left, right] as Segment,
    count: picks.length - Number(!countPickup && picks[0] === 0 && pickup),
    last: picks.at(-1)! + 1,
    total: edges.length - 1,
  }
}
export function auditionTime(
  range: Segment,
  intro: number,
  includeIntro: boolean,
  prelude: number,
  hold: number,
  limit: number,
) {
  const cut: Segment = [Math.max(0, range[0] - prelude), range[1]]
  const lead = range[0] - cut[0]
  const song = cut[1] - cut[0] + hold
  const total = song + (includeIntro ? intro : 0)
  return { lead, cut, total, song, over: total > limit + 0.0001, remaining: limit - total }
}
export function scoreCut(sheet: Sheet, beats: Segment, shift = 0, rate = 1) {
  const [from, to] = beats
  const edges = barPositions(sheet),
    omit = new Set(sheet.omitted)
  const barlines = [0]
  const spans: { start: number; end: number; dest: number }[] = []
  for (let i = 0; i < edges.length - 1; i++) {
    if (omit.has(i)) continue
    const start = Math.max(from, edges[i]),
      end = Math.min(to, edges[i + 1])
    if (end <= start) continue
    const dest = barlines.at(-1)!
    spans.push({ start, end, dest })
    barlines.push(dest + (end - start))
  }
  if (!spans.length) throw Error('마디를 선택하세요.')
  const length = barlines.at(-1)!
  const project = (beat: number) => {
    let lo = 0,
      hi = spans.length
    while (lo < hi) {
      const j = (lo + hi) >> 1
      if (spans[j].end <= beat) lo = j + 1
      else hi = j
    }
    const active = spans[lo]
    return active ? active.dest + Math.max(0, beat - active.start) : length
  }
  const parts = sheet.parts
    .map((v, i) => ({
      i,
      ...v,
      notes: v.notes.flatMap((n) => {
        if (n.start >= to || n.end <= from) return []
        const start = project(n.start),
          end = project(n.end)
        if (end <= start) return []
        const attack = n.start >= from && project(n.start + 1e-6) > start
        let chord = n.chord
        if (shift && chord) {
          try {
            chord = transposeProgression(chord, shift)
          } catch {
            // Keep annotations intact but transpose identifiable roots and slash basses.
            chord = chord.replace(
              /(^|\/)([A-G][#b♭♯]?)/g,
              (_, sep: string, root: string) => sep + transposeProgression(root, shift),
            )
          }
        }
        return [
          {
            ...n,
            chord,
            grace: attack ? n.grace?.map((k) => k + shift) : undefined,
            note: n.note + shift,
            start,
            end,
          },
        ]
      }),
    }))
    .filter((p) => p.notes.length > 0)
  // If a tempo or meter change occurs in an omitted measure the last change
  // still governs the first retained beat that follows it.
  const timeline = audioClock(sheet)
  const events = new Set([...sheet.tempo.map((x) => x.at), ...(sheet.sync ?? []).map((x) => x.beat)])
  const anchors = [...events].sort((a, b) => a - b)
  const tempos = new Map<number, number>()
  let next = 0,
    previous = 0
  for (const { start, end, dest } of spans) {
    let at = start
    while (at < end) {
      while (next < anchors.length && anchors[next] <= at) next++
      const right = Math.min(anchors[next] ?? end, end)
      const seconds = timeline(right) - timeline(at)
      const bpm = Math.round((((right - at) * 60 * rate) / seconds) * 1e6) / 1e6
      if (previous !== bpm) tempos.set(dest + (at - start), bpm)
      previous = bpm
      at = right
    }
  }
  const meters = new Map<number, Sheet['meter']>([[0, sheet.meter]])
  for (const x of sheet.changes ?? [])
    if (x.at < to && project(x.at) < length) meters.set(project(x.at), x.meter)
  const root = (((7 * (sheet.fifths ?? 0) + shift) % 12) + 12) % 12
  const fifths = Array.from({ length: 13 }, (_, i) => i - 6)
    .filter((i) => (7 * i + 48) % 12 === root)
    .sort((a, b) => Math.abs(a - (sheet.fifths ?? 0)) - Math.abs(b - (sheet.fifths ?? 0)))[0]
  return checkScore({
    title: sheet.title,
    minor: sheet.minor,
    fifths,
    clef: sheet.clef,
    meter: meters.get(0)!,
    selected: Math.max(
      0,
      parts.findIndex((x) => x.i === sheet.selected),
    ),
    parts: parts.map(({ name, gain, mute, notes }) => ({ name, gain, mute, notes })),
    barlines,
    tempo: [...tempos].map(([at, bpm]) => ({ at, bpm })),
    changes: [...meters].slice(1).map(([at, meter]) => ({ at, meter })),
  })
}
export type Rules = {
  limit: number
  intro: 'all' | 'omit' | 'separate'
  layout: string
  format: string
  codec: string
  name: string
  continuous: boolean
}
export function checkFile(
  info: FileInfo,
  name: string,
  opts: Rules,
  intro: number | undefined,
  continuous: boolean | undefined,
) {
  const issues: string[] = []
  const validIntro = intro != null && Number.isFinite(intro) && intro >= 0 && intro < info.duration
  const ignored = opts.intro === 'omit' && validIntro ? clamp(intro, 0, info.duration) : 0
  const duration = info.duration - ignored
  const video = info.video
  const layout = video
    ? video.width > video.height
      ? 'wide'
      : video.width < video.height
        ? 'tall'
        : 'square'
    : 'audio'
  if (!video) issues.push('video')
  if (!info.audio.length) issues.push('audio')
  if ((video && !video.ok) || info.audio.some((x) => !x.ok)) issues.push('unsupported')
  if (opts.intro !== 'all' && !validIntro) issues.push('intro?')
  if (opts.intro === 'separate' && intro != null && intro > 0.01) issues.push('intro')
  if (duration > opts.limit + 0.0001) issues.push('time')
  if (opts.layout && opts.layout !== layout) issues.push('layout')
  if (opts.name.trim() && opts.name.trim() !== name) issues.push('name')
  if (opts.format && !info.mime.toLowerCase().includes(opts.format.toLowerCase())) issues.push('format')
  if (opts.codec && opts.codec !== video?.codec) issues.push('codec')
  if (opts.continuous && continuous !== true) issues.push('continuous')
  return { issues, layout, duration }
}
export function continuity(s?: string) {
  if (!s) return
  try {
    const v = JSON.parse(s)
    if (v?.capture === 1 && typeof v.uninterrupted === 'boolean' && typeof v.marked === 'boolean')
      return {
        continuous: v.uninterrupted,
        marked: v.marked,
        limit: typeof v.limit === 'number' && v.limit >= 1 && v.limit <= 900 ? v.limit : undefined,
        includeIntro: typeof v.includeIntro === 'boolean' ? v.includeIntro : undefined,
      }
  } catch {
    /* older file */
  }
}

export function cutLimits(raw: string | undefined, uid?: string) {
  const fallback = { limit: 60, inc: false, intro: 0 }
  if (!raw || !uid) return fallback
  try {
    const [song, limit, intro, inc] = JSON.parse(raw)
    if (
      song === uid &&
      Number.isFinite(limit) &&
      limit >= 1 &&
      limit <= 900 &&
      Number.isFinite(intro) &&
      intro >= 0 &&
      intro <= 300 &&
      typeof inc === 'boolean'
    )
      return { limit: limit as number, inc: inc as boolean, intro: intro as number }
  } catch {
    /* discard obsolete values */
  }
  return fallback
}
