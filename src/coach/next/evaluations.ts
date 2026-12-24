import type { Segment } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { isModel, type Book } from '../book.ts'
import type { LogItem } from '../tools/log.ts'
import { matchingTake } from '../submissions.ts'

export function criteriaOf(text: string) {
  return Array.from(
    new Set(
      text
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ).slice(0, 12)
}
export const observerKey = (value: string) =>
  value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
export function ballots(sample: LogItem, entries: LogItem[]) {
  const people = new Map<string, LogItem>()
  if (sample.done && sample.tool === 'N117' && sample.tag === 'sample') {
    for (const e of entries) {
      if (
        e.tool !== 'N117' ||
        e.link !== sample.id ||
        e.tag !== 'vote' ||
        e.take !== sample.take ||
        !e.author ||
        !e.values
      )
        continue
      if (e.range[0] < sample.range[0] || e.range[1] > sample.range[1] || e.range[0] >= e.range[1]) continue
      const key = observerKey(e.author)
      const old = people.get(key)
      if (key && (!old || old.at < e.at)) people.set(key, e)
    }
  }
  return [...people.values()]
}

// Pairwise denominator changes by criterion. Abstention never becomes zero marks.
export function raterStats(terms: string[], votes: LogItem[]) {
  return terms
    .map((term, i) => {
      const rows = votes.flatMap((e) => {
        const value = e.values?.[i]
        return value != null && Number.isInteger(value) && value >= 1 && value <= 4 ? [{ e, value }] : []
      })
      let pairs = 0,
        different = 0,
        wide = 0,
        max = 0
      for (let j = 0; j < rows.length; j++)
        for (let k = 0; k < j; k++) {
          const d = Math.abs(rows[j].value - rows[k].value)
          pairs++
          different += Number(d > 0)
          wide += Number(d > 1)
          max = Math.max(max, d)
        }
      return {
        term,
        i,
        rows,
        unknown: votes.length - rows.length,
        pairs,
        different,
        wide,
        max,
        rate: pairs ? different / pairs : undefined,
      }
    })
    .sort((a, b) => b.max - a.max || (b.rate ?? -1) - (a.rate ?? -1) || a.i - b.i)
}

export function bounds(t: Summary): Segment {
  return t.conditions?.range ?? [0, t.seconds]
}
export function soundRange(t: Summary, range: Segment, max = 30): Segment | undefined {
  const [a, b] = bounds(t)
  if (
    !range.every(Number.isFinite) ||
    range[0] < a ||
    range[1] > b + 0.00001 ||
    range[1] - range[0] < 0.05 ||
    range[1] - range[0] > max + 0.00001
  )
    return
  return range
}
export function portfolioItems(goal: string, book: Book, takes: Summary[]) {
  const data = book.entries?.filter((e) => e.tool === 'N121') ?? []
  return data
    .filter((e) => e.link === goal && ['first', 'latest', 'new', 'unattempted'].includes(e.tag))
    .map((e) => {
      const t = takes.find((v) => v.id === e.take && !isModel(v))
      const task = book.tasks.find((v) => v.id === (e.data || t?.taskId))
      const allowed =
        t &&
        (!e.source || e.source === t.source) &&
        ((!e.data && !t.taskId) || (task && matchingTake(task, t))) &&
        soundRange(t, e.range, 90)
      const teacher = data.filter((v) => v.tag === 'evidence' && v.link === e.id && v.take === e.take)
      return {
        e,
        t: allowed ? t : undefined,
        task,
        teacher,
        share: !!(t && allowed && e.done),
        unattempted: e.tag === 'unattempted',
      }
    })
}
// The person exporting must choose each permitted item. Do not trust a cached preview.
export function exportSelection(goal: string, book: Book, records: Summary[], ids: string[]) {
  if (!book.entries?.some((e) => e.id === goal && e.tool === 'N121' && e.tag === 'goal')) return []
  const wanted = new Set(ids)
  return portfolioItems(goal, book, records).filter(
    (x) => wanted.has(x.e.id) && x.share && x.t && !x.unattempted,
  )
}
