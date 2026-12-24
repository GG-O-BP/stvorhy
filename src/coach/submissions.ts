import { format } from '../i18n/index.ts'
import type { Summary } from '../history.ts'
import { isModel, type Assignment } from './book.ts'

export type PriorSubmission = { receipt: string; take: string; question: string; at: number }
type Replies = NonNullable<Assignment['replies']>

export function receiptOf(task: Assignment) {
  return task.receipt ?? task.submission
}

export function matchingTake(task: Assignment, record: Summary) {
  return record.taskId === task.id && record.source === task.source && !isModel(record)
}

export function attemptCount(task: Assignment, n: number) {
  return task.attempt === '한 번만 확인' && n
    ? format('녹음 완료 · {}개', n)
    : n >= task.repeats
      ? format('목표 달성 · 녹음 {}회', n)
      : format('녹음 {} / {}회', n, task.repeats)
}

// Dates entered by the app are local ISO calendar dates. Keep user order
// on a tie and put undated assignments behind dated work.
export function pendingAssignment(tasks: Assignment[]) {
  const due = (x: Assignment) => (/^\d{4}-\d\d-\d\d$/.test(x.due) ? x.due : '9999-99-99')
  return tasks
    .filter((t) => !t.submission)
    .sort((x, y) => due(x).localeCompare(due(y)))
    .at(0)
}

export function nextAssignment(tasks: Assignment[], records: Summary[], teacher: boolean) {
  const byId = new Map(records.map((r) => [r.id, r]))
  const submitted = tasks.filter((t) => {
    const r = byId.get(t.submission ?? '')
    return !!r && matchingTake(t, r)
  })
  if (teacher) {
    const task = submitted
      .filter((x) => !x.reply)
      .sort((a, b) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0))[0]
    if (task)
      return { task, action: '제출본 확인', record: byId.get(task.submission!), detail: task.question }
    return
  }
  const task = pendingAssignment(tasks)
  if (task) {
    const takes = records.filter((r) => matchingTake(task, r))
    const ready = takes.length > 0 && (task.attempt === '한 번만 확인' || takes.length >= task.repeats)
    return {
      task,
      practice: !ready,
      action: ready ? '대표본 고르기' : '과제 이어 하기',
      count: takes.length,
      detail: task.prompt || task.criteria,
    }
  }
  const latest = submitted.filter((t) => t.reply).sort((a, b) => (b.answeredAt ?? 0) - (a.answeredAt ?? 0))[0]
  if (latest) return { task: latest, action: '답변과 녹음 확인', detail: latest.reply }
}

// A receipt identifies a particular hand-in, not an audio file. A student
// can ask another question about the same take without losing an answer.
export function keepReply(task: Assignment): Replies {
  const receipt = receiptOf(task)
  const rows = task.replies ?? []
  if (
    !receipt ||
    !task.reply?.trim() ||
    rows.some((r) => r.receipt === receipt && r.reply === task.reply && r.at === (task.answeredAt ?? 0))
  )
    return rows
  return [...rows, { id: crypto.randomUUID(), receipt, at: task.answeredAt ?? 0, reply: task.reply }]
}
export function setReply(task: Assignment, reply: string, at = Date.now()): Assignment {
  if (!task.submission || !reply.trim()) throw Error('제출본과 답변 내용을 확인하세요.')
  if (task.reply === reply) return task
  return { ...task, replies: keepReply(task), reply, answeredAt: at }
}
export function handIn(
  task: Assignment,
  take: string,
  question: string,
  receipt: string = crypto.randomUUID(),
  at = Date.now(),
): Assignment {
  if (!take || !receipt) throw Error('제출할 녹음을 선택하세요.')
  if (task.submission === take && (task.question ?? '') === question) return task
  const prior = [...(task.prior ?? [])]
  const previous = receiptOf(task)
  if (receipt === previous || prior.some((row) => row.receipt === receipt))
    throw Error('이미 연결된 제출본입니다.')
  if (previous && task.submission)
    prior.push({
      take: task.submission,
      receipt: previous,
      question: task.question ?? '',
      at: task.submittedAt ?? 0,
    })
  return {
    ...task,
    submission: take,
    receipt,
    question,
    reply: '',
    submittedAt: at,
    answeredAt: undefined,
    prior,
    replies: keepReply(task),
  }
}
export function submittedTake(task: Assignment, receipt: string) {
  return receiptOf(task) === receipt
    ? task.submission
    : task.prior?.find((row) => row.receipt === receipt)?.take
}

// History follows the selected recordings through backup and deletion.
export function retainSubmissions(task: Assignment, keep: (id: string) => boolean): Assignment {
  const include = task.submission && keep(task.submission)
  const prior = task.prior?.filter((row) => keep(row.take))
  const receipts = new Set(prior?.map((row) => row.receipt))
  const current = include ? receiptOf(task) : undefined
  if (current) receipts.add(current)
  return {
    ...task,
    prior,
    submission: include ? task.submission : undefined,
    receipt: current,
    submittedAt: include ? task.submittedAt : undefined,
    answeredAt: include ? task.answeredAt : undefined,
    replies: task.replies?.filter((row) => receipts.has(row.receipt)),
    question: include ? task.question : undefined,
    reply: include ? task.reply : undefined,
  }
}
