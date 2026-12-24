import type { Book, Assignment } from '../book.ts'
import type { Song, Segment } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { classBars, individualTask, lessonBars } from '../tools/teaching.ts'
import { observerKey } from './evaluations.ts'
import { lessonCut, sourceRange } from './assignment.ts'
import { matchingTake } from '../submissions.ts'

export function commonPassages(book: Book, records: Summary[], head: Assignment, song?: Song) {
  if (!song || head.source !== song.uid || !book.teacher || !head.origin) return []
  const byID = new Set<string>()
  const active = book.tasks.flatMap((task) => {
    const record = book.entries?.find((e) => e.tool === 'K01' && e.link === task.id)
    if (
      task.origin !== head.origin ||
      task.source !== head.source ||
      task.tempo !== head.tempo ||
      task.range.some((v, i) => v !== head.range[i]) ||
      !record?.done
    )
      return []
    const id = observerKey(record.text)
    if (!id || byID.has(id)) return []
    const takes = records.filter(
      (v) => matchingTake(task, v) && v.conditions && !v.observation?.assessment?.reason,
    )
    if (!takes.length) return []
    byID.add(id)
    return [{ task, id, consent: true, takes }]
  })
  return classBars(active, head.range, lessonBars(song, head.range, head.tempo)).filter(
    (v) => Math.max(v.pitch, v.rhythm, v.tries, v.held) > 1,
  )
}

export function followupPart(song: Song, head: Assignment, r: Segment, lyrics: boolean) {
  const part = lessonCut(
    song,
    {
      ...head,
      key: head.initialKey ?? head.key,
      backingKey: head.initialBed ?? head.initialKey ?? head.backingKey ?? head.key,
      range: r,
    },
    { lyrics, count: head.count, bed: true, score: true },
    crypto.randomUUID(),
  )
  const [start, end] = sourceRange(head, [part.excerpt.start, part.excerpt.end])
  const bar = part.excerpt.bar
  part.excerpt = {
    start,
    end,
    tempo: head.excerpt?.tempo ?? head.tempo,
    bar: bar != null ? bar + (head.excerpt?.bar ?? 1) - 1 : head.excerpt?.bar,
  }
  return part
}
export function followupCopies(
  part: ReturnType<typeof followupPart>,
  parents: Assignment[],
  goal: string,
  criteria: string,
) {
  const group = crypto.randomUUID()
  return parents.map((t) => ({
    ...individualTask(part.setting, { key: t.key, part: t.part ?? '', alias: '', criteria }, goal, group),
    backingKey: t.backingKey ?? t.key,
    excerpt: part.excerpt,
    parent: t.id,
  }))
}
