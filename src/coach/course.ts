import { pendingAssignment } from './submissions.ts'
import { drills } from '../audio/exercises.ts'
import { coaching, type Book, type Pattern } from './book.ts'
export type LessonStep = {
  title: string
  goal: string
  drill?: number
  task?: string
  pattern?: Pattern
  minutes: number
}
export type Course = { day: number; days: { day: number; at: number; steps: LessonStep[]; done: number[] }[] }
export const sequence30 = [
  [3, 1, 0, 7, 3],
  [1, 6, 1, 2, 0],
  [7, 4, 3, 7, 0],
  [2, 6, 1, 5, 0],
  [4, 5, 7, 4, 0],
  [3, 1, 2, 7, 0],
]
export const units = [
  '한 음과 연결',
  '간격과 도약',
  '모음과 강약',
  '속도와 전환',
  '긴 음과 표현',
  '곡에 적용',
]
export function lessonStep(drill: number, minutes = 2): LessonStep {
  return { title: drills[drill].name, goal: coaching[drill], drill, minutes }
}
export function schedule(b: Book, day: number) {
  const drill = sequence30[Math.floor((day - 1) / 5)][(day - 1) % 5]
  const minutes = b.minutes,
    warm = Math.max(1, Math.round(minutes * 0.2))
  const task = pendingAssignment(b.tasks)
  const apply = minutes >= 6 ? Math.round(minutes * 0.3) : 0
  const all: LessonStep[] = [
    lessonStep(drill === 0 ? 1 : 0, warm),
    lessonStep(drill, minutes - warm - apply),
    task
      ? { task: task.id, minutes: apply, title: task.title, goal: task.goal }
      : {
          title: '곡에 적용',
          minutes: apply,
          goal: b.target || '연습한 음을 가사 한 줄로 다시 불러 보세요.',
        },
  ]
  return b.order.map((i) => all[i]).filter((x) => x.minutes)
}
export const categories = ['학생 가창', '시범·설명', '도구 조작', '듣기·휴식']
export type LessonClock = { started: number; index: number; values: number[] }
export function elapsed(clock: LessonClock, now: number) {
  return clock.values.map((n, i) => n + (i === clock.index ? Math.max(0, (now - clock.started) / 1000) : 0))
}
export function validCourse(b: Book) {
  const c = b.course
  const valid = (day: number) => Number.isInteger(day) && day > 0 && day <= 30
  const time = (n: number) => Number.isFinite(n) && n >= 0
  if (
    b.clock &&
    (!time(b.clock.started) ||
      !Number.isInteger(b.clock.index) ||
      b.clock.index < -1 ||
      b.clock.index > 3 ||
      !Array.isArray(b.clock.values) ||
      b.clock.values.length !== 4 ||
      !b.clock.values.every(time))
  )
    return false
  if (
    b.classes &&
    (!Array.isArray(b.classes) ||
      !b.classes.every(
        (x) => time(x.at) && Array.isArray(x.values) && x.values.length === 4 && x.values.every(time),
      ))
  )
    return false
  return (
    !c ||
    (valid(c.day) &&
      Array.isArray(c.days) &&
      c.days.length <= 30 &&
      c.days.every(
        (d) =>
          valid(d.day) &&
          time(d.at) &&
          Array.isArray(d.done) &&
          d.done.every(Number.isInteger) &&
          Array.isArray(d.steps) &&
          d.steps.length > 0 &&
          d.steps.length <= 30 &&
          d.steps.every(
            (v) =>
              typeof v.title === 'string' &&
              typeof v.goal === 'string' &&
              Number.isInteger(v.minutes) &&
              v.minutes > 0 &&
              v.minutes <= 120 &&
              (v.drill == null || (Number.isInteger(v.drill) && !!drills[v.drill])) &&
              (!v.task || typeof v.task === 'string') &&
              (!v.pattern ||
                (typeof v.pattern.name === 'string' &&
                  typeof v.pattern.score === 'string' &&
                  typeof v.pattern.vowel === 'string' &&
                  [v.pattern.root, v.pattern.bpm, v.pattern.rounds, v.pattern.shift].every(Number.isFinite))),
          ),
      ))
  )
}
