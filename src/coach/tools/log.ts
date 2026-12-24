import type { Segment } from '../../audio/core.ts'
import type { Studio } from '../../studio.ts'
export type LogItem = {
  id: string
  tool: string
  at: number
  source?: string
  take?: string
  range: Segment
  key: number
  tempo: number
  text: string
  tag: string
  value?: number
  values?: number[]
  due?: number
  link?: string
  author?: string
  media?: string
  done?: boolean
  data?: string
}
export type Details = Partial<Omit<LogItem, 'id' | 'tool' | 'at'>>
export function item(s: Studio, tool: string, range: Segment, props: Details): LogItem {
  return {
    id: crypto.randomUUID(),
    tool,
    at: Date.now(),
    source: s.song.uid,
    take: s.current?.id,
    range: [...range],
    key: s.coach.key,
    tempo: s.coach.tempo,
    tag: '',
    text: '',
    ...props,
  }
}
export function log(s: Studio, tool: string, range: Segment, props: Details) {
  const next = item(s, tool, range, props)
  if (s.coach.update({ entries: [next, ...(s.coach.book.entries ?? [])] })) return next
}
export function amend(s: Studio, target: LogItem, patch?: Details) {
  const entries = s.coach.book.entries ?? []
  if (!entries.some((e) => e.id === target.id)) return false
  return s.coach.update({
    entries: patch
      ? entries.map((e) => (e.id === target.id ? { ...e, ...patch } : e))
      : entries.filter((e) => e.id !== target.id),
  })
}
export function recallDate(e: LogItem, entries: LogItem[]) {
  if (!e.due) return Infinity
  const recent = entries.reduce(
    (last, v) => (v.tool === 'B03' && v.link === e.id ? Math.max(last, v.at) : last),
    0,
  )
  return recent ? Math.max(e.due, daysAfter(recent, e.values?.[0] ?? Math.max(2, (e.value ?? 1) * 3))) : e.due
}
export const day = (t = Date.now()) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}
export function daysAfter(t: number, n: number) {
  const d = new Date(day(t))
  d.setDate(d.getDate() + n)
  return +d
}
