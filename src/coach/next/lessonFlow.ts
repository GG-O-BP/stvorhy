import { type Segment } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import type { Assignment, Book } from '../book.ts'
import { matchingTake, receiptOf, submittedTake, handIn, keepReply } from '../submissions.ts'
import type { Archive } from '../transfer.ts'
import { differences } from '../criteria.ts'
export function submissions(t: Assignment) {
  return [
    ...[...(t.prior ?? [])].sort((a, b) => a.at - b.at),
    ...(t.submission
      ? [{ take: t.submission, at: t.submittedAt ?? 0, receipt: receiptOf(t)!, question: t.question ?? '' }]
      : []),
  ]
}
export function evidenceForTask(t: Assignment, takes: Summary[]) {
  const rows = submissions(t).map((x) => ({
    ...x,
    record: takes.find((r) => r.id === x.take && matchingTake(t, r)),
  }))
  return {
    rows,
    first: rows[0],
    last: rows.at(-1),
    diff:
      rows[0]?.record && rows.at(-1)?.record
        ? differences(rows[0].record, rows.at(-1)!.record!)
        : ['unknown'],
  }
}
// Only the exact recording that the teacher used is a valid original.
// A shared song ID, key and tempo can belong to any number of pupils.
export function originalRecording(b: Book, task: Assignment, takes: Summary[]) {
  let id: string | undefined = task.id
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    seen.add(id)
    const link = b.entries?.find((x) => x.tool === 'K01' && x.link === id)
    if (link) {
      try {
        const owner = JSON.parse(link.data ?? '')?.original
        if (typeof owner === 'string')
          return takes.find(
            (x) =>
              x.id === owner &&
              x.source === link.source &&
              x.conditions?.key === link.key &&
              x.conditions?.tempo === link.tempo,
          )
      } catch {
        /* legacy entry with no explicit reference */
      }
      return
    }
    const parent = b.tasks.find((t) => t.id === id)
    if (parent?.source !== task.source) return
    id = parent?.parent
  }
}
export function listenRange(t: Summary, origin: Segment, tempo: number) {
  const c = t.conditions
  if (!c) return origin
  const range: Segment = [
    Math.max(c.range[0], (origin[0] * tempo) / c.tempo),
    Math.min(c.range[1], (origin[1] * tempo) / c.tempo),
  ]
  if (range[1] > range[0] + 0.025) return range
}
export function pendingVideos(b: Book, records: Summary[]) {
  const extra = b.comments.flatMap((v) => {
    if (v.media !== 'video') return []
    const take = records.find((x) => x.id === v.take)
    if (!take) return []
    const origin = {
      source: take.source,
      key: take.conditions?.key ?? 0,
      tempo: take.conditions?.tempo ?? 1,
      at: take.created,
      tool: 'K07',
      range: v.range,
      take: take.id,
    }
    const marks = v.marks?.length ? v.marks : v.text ? [{ t: v.sync ?? 0, text: v.text }] : []
    return [
      { ...origin, media: v.id, id: 'video-' + v.id, tag: '▶', text: v.author },
      ...marks.map((m, i) => ({
        ...origin,
        id: 'q-' + v.id + '-' + i + '-' + m.t,
        tag: '?',
        text: m.text,
        value: m.t,
        link: 'video-' + v.id,
      })),
    ]
  })
  const list: import('../tools/log.ts').LogItem[] = [...(b.entries ?? []), ...extra]
  return list
    .flatMap((q) => {
      if (q.tool !== 'K07' || q.tag !== '?' || !q.link || !Number.isFinite(q.value)) return []
      const film = list.find((v) => v.id === q.link && v.tool === 'K07' && v.media)
      if (!film) return []
      const done = list.find(
        (v) =>
          v.tool === 'N114' &&
          v.link === q.id &&
          v.tag === 'submitted' &&
          v.take &&
          records.some((t) => t.id === v.take),
      )
      const trial = list.find(
        (v) =>
          v.tool === 'N114' &&
          v.link === q.id &&
          v.tag === 'practice' &&
          v.take &&
          records.some((t) => t.id === v.take),
      )
      return [{ q, film, done, trial }]
    })
    .sort((a, b) => (a.film.id === b.film.id ? a.q.value! - b.q.value! : b.film.at - a.film.at))
}
function earlier(t: Assignment, revision: number | undefined, at: number, previous: number | undefined) {
  return (revision ?? 1) < (t.revision ?? 1) || (previous != null && at <= previous)
}
export function mergeSubmission(
  t: Assignment,
  take: string,
  receipt: string,
  question: string,
  at: number,
  revision?: number,
) {
  if (submittedTake(t, receipt)) return t
  if (t.submission && earlier(t, revision, at, t.submittedAt))
    return { ...t, prior: [...(t.prior ?? []), { take, receipt, question, at }].sort((a, b) => a.at - b.at) }
  return handIn(t, take, question, receipt, at)
}
type Reply = NonNullable<Archive['feedback']>
export function linkedReply(t: Assignment, f: Reply, attached: boolean) {
  if (t.replies?.some((x) => x.id === f.id)) return true
  if (attached) return false
  // A local draft/saved answer is not itself a received file. Re-exporting
  // the same answer can change its file ID. A later revision may legitimately
  // repeat earlier words, so compare the original answer time as well.
  return !!t.replies?.some((x) => x.receipt === f.receipt && x.reply === f.reply && x.at === f.at)
}
export function mergeReply(t: Assignment, f: Reply, attached = false) {
  if (!submittedTake(t, f.receipt)) throw Error('제출본이 없습니다.')
  if (linkedReply(t, f, attached)) return t
  const current = receiptOf(t) === f.receipt
  const sameAnswer = current && t.reply === f.reply && t.answeredAt === f.at
  const replies = [
    ...(current && !sameAnswer ? keepReply(t) : (t.replies ?? [])),
    { id: f.id, reply: f.reply, receipt: f.receipt, at: f.at },
  ]
  if (!current || earlier(t, f.revision, f.at, t.answeredAt)) return { ...t, replies }
  return { ...t, replies, reply: f.reply, answeredAt: f.at }
}
export function incomingFile(b: Book, a: Archive) {
  const feedback = a.feedback,
    incoming = a.book.tasks[0]
  const task = feedback?.task ?? incoming?.id
  const local = b.tasks.find((x) => x.id === task)
  const receipt = feedback?.receipt ?? (incoming && receiptOf(incoming))
  const prior = local && receipt ? submittedTake(local, receipt) : undefined
  const existing = feedback && local && linkedReply(local, feedback, !!a.response)
  const duplicate = !!(feedback ? existing : prior)
  const unknown =
    !local || local.source !== (feedback?.source ?? incoming?.source) || !receipt || (!!feedback && !prior)
  const at = feedback?.at ?? incoming?.submittedAt ?? a.entries[0]?.summary.created ?? 0
  const previous = feedback
    ? local?.replies?.filter((x) => x.receipt === receipt).sort((a, b) => b.at - a.at)[0]
    : undefined
  const current = receipt && local && receiptOf(local) === receipt
  const localAt = feedback ? (current ? local?.answeredAt : previous?.at) : local?.submittedAt
  const parent = feedback?.parent ?? incoming?.parent
  const revision = feedback?.revision ?? incoming?.revision
  const conflict =
    !!local &&
    ((revision ?? 1) !== (local.revision ?? 1) ||
      (!!(incoming || parent) && parent !== local.parent) ||
      (!!incoming &&
        (incoming.goal !== local.goal ||
          incoming.criteria !== local.criteria ||
          incoming.key !== local.key ||
          incoming.tempo !== local.tempo ||
          incoming.range.some((n, i) => n !== local.range[i]))))
  return {
    unknown,
    duplicate,
    local,
    task,
    receipt,
    at,
    localAt,
    older: !!local && ((!!feedback && !current) || earlier(local, revision, at, localAt)),
    parent,
    conflict,
    oldText: feedback ? (current ? local?.reply : previous?.reply) : local?.question,
    text: feedback?.reply ?? incoming?.question,
  }
}
export function dateStamp(t: number) {
  const d = new Date(t)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function validDay(raw: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && new Date(raw + 'T00:00:00Z').toJSON()?.slice(0, 10) === raw
}
export function timeline(b: Book, takes: Summary[], sort: string, now = Date.now()) {
  const rows = b.tasks.map((task) => {
    const lesson = b.entries?.find((x) => x.tool === 'N118' && x.link === task.id)?.text ?? ''
    const record = takes.find((x) => x.id === task.submission && matchingTake(task, x))
    const region = record && listenRange(record, task.range, task.tempo)
    const length = region ? region[1] - region[0] : task.range[1] - task.range[0]
    const submitted = task.submittedAt ?? record?.created
    const late = !!(validDay(task.due) && dateStamp(submitted ?? now) > task.due)
    return { task, record, lesson, length, submitted, late, unread: !!record && !task.reply?.trim() }
  })
  const day = (x: string) => (validDay(x) ? x : '9999-99-99')
  return rows.sort((a, b) =>
    sort === 'length'
      ? a.length - b.length
      : sort === 'submitted'
        ? (a.submitted ?? Infinity) - (b.submitted ?? Infinity)
        : sort === 'lesson'
          ? day(a.lesson).localeCompare(day(b.lesson))
          : day(a.task.due).localeCompare(day(b.task.due)),
  )
}
type Appointment = { id: string; date: string; title: string }
const escapeText = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/[\r\n]+/g, '\\n')
    .replace(/[;,]/g, (m) => '\\' + m)
function fold(s: string) {
  let line = '',
    result = '',
    size = 0
  for (const v of s) {
    const n = new TextEncoder().encode(v).length
    if (size + n > 75) {
      result += line + '\r\n'
      line = ' '
      size = 1
    }
    line += v
    size += n
  }
  return result + line
}
export function calendar(rows: Appointment[], now = new Date()) {
  const at = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
  const events = rows
    .filter((x) => validDay(x.date))
    .flatMap(({ id, title, date }) => [
      'BEGIN:VEVENT',
      'UID:' + escapeText(id) + '@stvorhy.local',
      'DTSTAMP:' + at,
      'DTSTART;VALUE=DATE:' + date.replace(/-/g, ''),
      'SUMMARY:' + escapeText(title),
      'END:VEVENT',
    ])
  if (!events.length) throw Error('날짜가 있는 일정을 고르세요.')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Stvorhy//Lesson//EN', ...events, 'END:VCALENDAR', '']
    .map(fold)
    .join('\r\n')
}
