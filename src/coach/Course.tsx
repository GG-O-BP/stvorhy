import { DrillScore } from '../PracticeIndex.tsx'
import { Music2, Play, FolderOpen } from 'lucide-react'
import { Command } from '../Command.tsx'
import { ui, format, term, locale } from '../i18n/index.ts'
import { WorkshopFilm } from './WorkshopFilm.tsx'
import { ClipPlayer } from '../ClipPlayer.tsx'
import { useEffect, useState } from 'react'
import { seconds, clamp, noteName } from '../audio/core.ts'
import { drills, exercise } from '../audio/exercises.ts'
import { Box, Field, Num, Pick, type Props } from './fields.tsx'
import { piano, sequence } from './piano.ts'
import { single } from './session.ts'
import { Clip } from './MediaNotes.tsx'
import { matchingTake } from './submissions.ts'
import { adapt } from './performance.ts'
import {
  categories,
  elapsed,
  lessonStep,
  schedule,
  units,
  type Course as CoursePlan,
  type LessonStep,
} from './course.ts'

function stepGoal(step: LessonStep) {
  if (step.task || step.pattern) return step.goal
  const original =
    step.drill == null ? '연습한 음을 가사 한 줄로 다시 불러 보세요.' : lessonStep(step.drill).goal
  return step.goal === original ? term(original) : step.goal
}
export function Course({ s }: Props) {
  const c = s.coach,
    b = c.book,
    p = s.prefs
  const plan: CoursePlan = b.course ?? { day: 1, days: [] }
  const day = plan.day,
    unit = units[Math.floor((day - 1) / 5)]
  const row = plan.days.find((d) => d.day === day) ?? {
    day,
    steps: schedule(b, day),
    at: 0,
    done: [] as number[],
  }
  const { steps, done } = row
  const [i, select] = useState<number>()
  const current = steps.findIndex((_, j) => !done.includes(j))
  const j = i != null && i < steps.length ? i : Math.max(0, current)
  const step = steps[j],
    drill = step.drill,
    task = b.tasks.find((t) => t.id === step.task)
  const finished = task?.attempt === '한 번만 확인' && c.records.some((r) => matchingTake(task, r))
  const config = adapt({ ...b, focus: drill ?? b.focus }, c.records, p.bpm)
  const root = clamp(
    config.root,
    config.limit[0],
    Math.max(config.limit[0], config.limit[1] - Math.max(...drills[drill ?? 0].seq)),
  )
  const [who, choose] = useState('낮은 시범')
  const singer = who === '낮은 시범' ? 'm5' : 'f1',
    vowel = singer === 'm5' ? 'u' : 'a'
  const example =
    drill === 4
      ? 'long_messa'
      : drill === 5
        ? 'scales_vibrato'
        : drill === 2
          ? 'arpeggios_straight'
          : drill === 3
            ? 'long_straight'
            : 'scales_straight'
  const url = '/vocalset/' + singer + '_' + example + '_' + vowel + '.wav'
  const persist = (next: LessonStep[], checked = done) => {
    const entry = { day, steps: next, at: Date.now(), done: checked }
    return c.update({ course: { day, days: [entry, ...plan.days.filter((v) => v.day !== day)] } })
  }
  const jump = (day: number) => {
    select(undefined)
    c.update({ course: { ...plan, day } })
  }
  const modify = (x: Partial<LessonStep>) =>
    persist(
      steps.map((v, k) => (k === j ? { ...v, ...x } : v)),
      done.filter((k) => k !== j),
    )
  const add = (x: LessonStep) => {
    if (steps.length < 30 && persist([...steps, x])) select(steps.length)
  }
  function run(listen: boolean) {
    if (!listen && finished && task) return c.assignmentDesk(task)
    if (!persist(steps)) return
    if (step.task) {
      if (!task) return s.notify('이 과제를 다시 연결하세요.')
      void c
        .openTask(task)
        .then(() => {
          if (c.taskId === task.id && !listen) void c.beginTask().catch(s.error)
        })
        .catch(s.error)
      return
    }
    if (drill == null && !step.pattern) {
      if (c.before) c.before()
      c.show('곡 연습')
      return
    }
    try {
      const pat = step.pattern
      const bpm = pat?.bpm ?? (b.adaptive === false ? p.bpm : config.bpm)
      const song = pat
        ? piano(sequence(pat), pat.name, p.a4, 'pattern-' + JSON.stringify(pat))
        : exercise(drill!, root, bpm, 1, false, p.a4, config.limit[1])
      c.practice(song, bpm)
      s.goal = stepGoal(step)
      s.mix.guide = 0.65
      if (listen) s.play()
      else c.start({ ...single, fade: true, rounds: 2, rest: 3, intent: '따라 부르기' })
    } catch (e) {
      s.error(e)
    }
  }
  const complete = plan.days.filter((d) => d.steps.every((_, k) => d.done.includes(k))).length
  return (
    <Box collapsible={false} title={ui('30일 보컬 과정')}>
      <div className="lesson-path">
        <div className="day-score" aria-hidden="true">
          {Array.from({ length: 30 }, (_, k) => {
            const info = plan.days.find((item) => item.day === k + 1)
            return (
              <i
                key={k}
                data-current={k + 1 === day}
                data-complete={!!info && info.steps.every((_, i) => info.done.includes(i))}
              />
            )
          })}
        </div>
        <div className="tools course-duration">
          {[
            ['공연 전', 3],
            ['일일 연습', 10],
            ['정규 레슨', 30],
          ].map(([label, n]) => (
            <button
              key={n}
              aria-pressed={Number(n) === b.minutes}
              disabled={done.length > 0 || !!row.at}
              onClick={() => c.update({ minutes: +n })}
            >
              {term(String(label))} {n}
              {ui('분')}
            </button>
          ))}
        </div>
        {!!row.at && <small>{ui('진행 중인 날의 시간과 순서는 아래 과정 편집에서 바꿀 수 있습니다.')}</small>}
        <small>
          {format(
            '{}일차　/　{}　·　{}분　·　완료 {}일',
            day,
            term(unit),
            steps.reduce((n, x) => n + x.minutes, 0),
            complete,
          )}
        </small>
        <details>
          <summary>{ui('연습일 선택')}</summary>
          <div className="day-map">
            {Array.from({ length: 30 }, (_, i) => {
              const d = plan.days.find((v) => v.day === i + 1)
              return (
                <button key={i} aria-current={day === i + 1} onClick={() => jump(i + 1)}>
                  {i + 1}
                  {d && d.steps.every((_, k) => d.done.includes(k)) ? ' ✓' : ''}
                </button>
              )
            })}
          </div>
        </details>
        <div className="course-line">
          {steps.map((v, k) => (
            <button key={k} aria-pressed={j === k} onClick={() => select(k)}>
              <b>{done.includes(k) ? '✓' : String(k + 1).padStart(2, '0')}</b>
              <span>{v.pattern || v.task ? v.title : term(v.title)}</span>
              {v.drill != null ? <DrillScore index={v.drill} /> : <Music2 aria-hidden="true" />}
              <small>
                {v.minutes}
                {ui('분')}
              </small>
            </button>
          ))}
        </div>
        <p>{stepGoal(step)}</p>
        {task?.clip && (
          <Clip
            key={task.clip.id}
            compact
            s={s}
            note={{
              id: task.clip.id,
              range: task.range,
              media: task.clip.type,
              author: '강사',
              text: task.prompt ?? '',
              take: task.demo ?? '',
            }}
          />
        )}
        {drill != null && (
          <>
            <small>
              {format(
                '{}에서 시작　·　{} BPM　·　가이드와 함께 → 혼자',
                noteName(root),
                b.adaptive === false ? p.bpm : config.bpm,
              )}
            </small>
            <details>
              <summary>{ui('가수와 먼저 부르기 · 원래 높이')}</summary>
              <Pick title={ui('첫 시범')} items={['낮은 시범', '높은 시범']} value={who} set={choose} />
              <ClipPlayer key={url} url={url} label={ui('과정 시범')} />
              <small>
                VocalSet · {term(singer)} / {vowel}
                {'　'}
                {ui('가수의 녹음입니다. 아래 연습은 내 음역에 맞춘 합성 가이드입니다.')}
              </small>
              <p>{term(drills[drill].guide)}</p>
            </details>
            <WorkshopFilm drill={drill} key={day + '-' + j + '-' + drill} />
          </>
        )}
        <div className="tools">
          {(step.task || step.pattern || drill != null) && (
            <button
              title={step.task ? ui('문제 열기') : ui('음형 미리 듣기')}
              aria-label={step.task ? ui('문제 열기') : ui('음형 미리 듣기')}
              onClick={() => run(true)}
            >
              {step.task ? <FolderOpen /> : <Play />}
            </button>
          )}
          <button className="primary" disabled={!!step.task && !task} onClick={() => run(false)}>
            {finished
              ? task?.submission
                ? ui('제출 내역 보기')
                : ui('대표본 고르기')
              : step.task
                ? ui('과제 녹음')
                : step.pattern || drill != null
                  ? ui('두 번 녹음')
                  : ui('곡으로 연결')}
          </button>
          <Command
            symbol={done.includes(j) ? 'undo' : 'accept'}
            label={done.includes(j) ? ui('완료 취소') : ui('이 단계 완료')}
            onClick={() => {
              const next = done.includes(j) ? done.filter((k) => k !== j) : [...done, j]
              if (persist(steps, next)) select(undefined)
            }}
          />
          {current === -1 && day < 30 && (
            <Command symbol="forward" label={ui('다음 연습일')} onClick={() => jump(day + 1)} />
          )}
        </div>
      </div>
      <details>
        <summary>{ui('과정 편집 · 지시와 순서')}</summary>
        <Field title={ui('선택한 단계의 지시')} value={stepGoal(step)} set={(goal) => modify({ goal })} />
        <Num
          title={ui('단계 시간 (분)')}
          min={1}
          max={120}
          value={step.minutes}
          set={(minutes) => modify({ minutes })}
        />
        <div className="tools">
          <button
            disabled={!j}
            onClick={() => {
              const next = [...steps]
              next.splice(j - 1, 0, ...next.splice(j, 1))
              if (
                persist(
                  next,
                  done.map((k) => (k === j ? k - 1 : k === j - 1 ? k + 1 : k)),
                )
              )
                select(j - 1)
            }}
          >
            {ui('단계 앞으로')}
          </button>
          <Command
            symbol="delete"
            label={ui('선택한 단계 삭제')}
            disabled={steps.length < 2}
            onClick={() => {
              if (
                persist(
                  steps.filter((_, k) => k !== j),
                  done.filter((k) => k !== j).map((k) => (k > j ? k - 1 : k)),
                )
              )
                select(undefined)
            }}
          />
          <button
            onClick={() => {
              if (persist(schedule(b, day), [])) select(undefined)
            }}
          >
            {ui('오늘의 시간으로 다시 구성')}
          </button>
        </div>
        <p>
          {ui('단계 추가 ·')} {steps.length} / 30
        </p>
        <div className="tools">
          {drills.map((d, k) => (
            <button key={k} disabled={steps.length >= 30} onClick={() => add(lessonStep(k))}>
              ＋ {term(d.name)}
            </button>
          ))}
          {b.patterns.map((pattern, k) => (
            <button
              key={k}
              disabled={steps.length >= 30}
              onClick={() => add({ title: pattern.name, pattern, goal: pattern.vowel, minutes: 2 })}
            >
              {ui('＋ 음형 ·')} {pattern.name}
            </button>
          ))}
          {b.tasks.map((t) => (
            <button
              key={t.id}
              disabled={steps.length >= 30}
              onClick={() => add({ title: t.title, task: t.id, goal: t.goal, minutes: 3 })}
            >
              {ui('＋ 과제 ·')} {t.goal}
            </button>
          ))}
        </div>
      </details>
    </Box>
  )
}

export function ClassTime({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [now, tick] = useState(Date.now)
  const clock = b.clock ?? { started: now, index: -1, values: [0, 0, 0, 0] }
  useEffect(() => {
    if (clock.index < 0) return
    const handle = setInterval(() => tick(Date.now()), 400)
    return () => clearInterval(handle)
  }, [clock.index])
  const values = elapsed(clock, now)
  function resume(index: number) {
    const started = Date.now()
    tick(started)
    c.update({ clock: { started, index, values: elapsed(clock, started) } })
  }
  const history = b.classes ?? []
  return (
    <Box
      title={ui('수업 시간 기록')}
      detail={ui('활동을 바꿀 때 눌러 주세요. 이 창을 닫아도 일시 정지할 때까지 시간이 흐릅니다.')}
    >
      <div className="course-line">
        {categories.map((v, i) => (
          <button key={v} aria-pressed={clock.index === i} onClick={() => resume(i)}>
            <b>{i + 1}</b>
            {term(v)}
            <span>{seconds(values[i])}</span>
          </button>
        ))}
      </div>
      <div className="tools">
        <button disabled={clock.index < 0} onClick={() => resume(-1)}>
          {ui('시간 일시 정지')}
        </button>
        <Command
          symbol="save"
          label={ui('수업 시간 저장')}
          disabled={!values.some((n) => n > 0)}
          onClick={() => {
            const at = Date.now()
            c.update({ classes: [{ at, values: elapsed(clock, at) }, ...history], clock: undefined })
          }}
        />
      </div>
      {history.map((v) => (
        <p key={v.at}>
          {new Date(v.at).toLocaleString(locale)}　
          {v.values.map((x, i) => term(categories[i]) + ' ' + seconds(x)).join('　')}
        </p>
      ))}
    </Box>
  )
}
