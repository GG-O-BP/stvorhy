import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, type Assignment } from '../src/coach/book.ts'
import { schedule } from '../src/coach/course.ts'
import type { Summary } from '../src/history.ts'
import {
  handIn,
  matchingTake,
  nextAssignment,
  retainSubmissions,
  setReply,
  submittedTake,
} from '../src/coach/submissions.ts'

const task: Assignment = {
  source: 'song',
  title: '멜로디',
  range: [0, 1],
  tempo: 1,
  key: 0,
  offset: 0,
  mix: { guide: 0.5, backing: 0, student: 1 },
  count: 0,
  bpm: 96,
  id: 't',
  goal: '목표',
  criteria: '기준',
  due: '',
  repeats: 2,
}
function take(id: string): Summary {
  return {
    id,
    source: 'song',
    taskId: 't',
    profile: 'a',
    alias: '이름',
    title: 'a',
    goal: 'goal',
    notes: [],
    match: null,
    low: 40,
    high: 60,
    created: 1,
    seconds: 1,
  }
}
test('each change of question uses a new receipt and keeps the old answer on the same take', () => {
  const first = handIn(task, 'a', '처음', 'r1', 1)
  const answered = setReply(first, '한 번 더', 2)
  assert.equal(handIn(answered, 'a', '처음', 'r2', 3), answered)
  assert.throws(() => handIn(answered, 'a', '다시', 'r1'))
  const revision = setReply(answered, '조금만 더', 4)
  const next = handIn(revision, 'a', '다시', 'r2', 5)
  assert.equal(next.reply, '')
  assert.deepEqual(next.prior, [{ receipt: 'r1', question: '처음', take: 'a', at: 1 }])
  assert.deepEqual(
    next.replies?.map((r) => [r.receipt, r.reply, r.at]),
    [
      ['r1', '한 번 더', 2],
      ['r1', '조금만 더', 4],
    ],
  )
  assert.equal(submittedTake(next, 'r1'), 'a')
  assert.equal(submittedTake(next, 'r2'), 'a')
  assert.equal(submittedTake(next, 'other'), undefined)
})
test('selection and deletion only retain replies and questions for the included recordings', () => {
  const older = setReply(handIn(task, 'a', '1', 'one'), 'A')
  const latest = setReply(handIn(older, 'b', '2', 'two'), 'B')
  const pruned = retainSubmissions(latest, (x) => x === 'a')
  assert.equal(pruned.reply, undefined)
  assert.equal(pruned.submission, undefined)
  assert.equal(pruned.replies?.[0].reply, 'A')
  assert.equal(pruned.prior?.[0].question, '1')
  const other = retainSubmissions(latest, (x) => x === 'b')
  assert.equal(other.reply, 'B')
  assert.deepEqual(other.prior, [])
  assert.deepEqual(other.replies, [])
  assert.equal(submittedTake({ ...task, submission: 'old' }, 'old'), 'old')
})
test('the course and today agree on the earliest due date and one-shot work routes to submission', () => {
  const first = { ...task, attempt: '한 번만 확인', due: '2026-12-12' } as const
  const list = [{ ...task, id: 'later', due: '2026-12-17' }, { ...task, id: 'undated' }, first]
  assert.equal(schedule({ ...blank(), tasks: list }, 1).at(-1)?.task, 't')
  const demo = { ...take('m'), role: '강사 시범' as const }
  assert.ok(!matchingTake(task, demo))
  const records = [demo, { ...take('x'), source: 'another' }]
  assert.equal(nextAssignment(list, records, false)?.action, '과제 이어 하기')
  assert.equal(nextAssignment(list, [...records, take('s')], false)?.action, '대표본 고르기')
  const reply = handIn(first, 's', '들었나요?', 'r', 2)
  assert.equal(nextAssignment([reply], records, true), undefined)
  assert.equal(nextAssignment([reply], [take('s')], true)?.detail, '들었나요?')
  assert.equal(nextAssignment([setReply(reply, '네')], [take('s')], false)?.detail, '네')
})
