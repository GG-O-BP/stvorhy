import { deferred } from '../deferred.tsx'
import { songTitle, takeTitle } from '../i18n/display.ts'
import { ui, term, locale } from '../i18n/index.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keyLabel } from './keys.ts'
import { midi } from '../audio/core.ts'
import { List, CalendarDays, Music2, AudioLines, Headphones, NotebookPen, Square } from 'lucide-react'
import { Reading } from './Sight.tsx'
import { pages } from './session.ts'
import { currentCue } from '../phrase.ts'
import type { Props } from './fields.tsx'
// Keep the original cascade before the shared studio and locale styles.
import './classroom.css'
import './study.css'
import './follow.css'
import './repetition.css'
import './ear.css'
import './noteReview.css'
import './delivery.css'

type Tools = typeof import('./panels.ts')
const panels = deferred(() => import('./panels.ts'))
export const prepareWorkspace = panels.prepare
export function Workspace({ s }: Props) {
  return <panels.Content>{(tools) => <LessonPanel s={s} tools={tools} />}</panels.Content>
}

function LessonPanel({ s, tools }: Props & { tools: Tools }) {
  const coach = s.coach,
    ref = useRef<HTMLDivElement>(null)
  const [host, join] = useState<boolean>()
  const previous = useRef<'teacher' | 'student' | null>(null)
  const [index, list] = useState<HTMLHeadingElement[]>([])
  const icons = [CalendarDays, AudioLines, Music2, Headphones, NotebookPen]
  const { Classroom, ClassEntry } = tools
  const Content = tools.panels[coach.page]
  useLayoutEffect(() => {
    list([])
    if (ref.current?.parentElement) ref.current.parentElement.scrollTop = 0
  }, [coach.page])
  useLayoutEffect(() => {
    if (host == null && previous.current) {
      const target = ref.current?.querySelector<HTMLButtonElement>('[data-join="' + previous.current + '"]')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'center' })
      previous.current = null
    }
  }, [host])
  if (host != null) return <Classroom host={host} s={s} exit={() => join(undefined)} />
  return (
    <div ref={ref} className="coach">
      <div className="coach-tabs" role="group" aria-label={ui('수업 메뉴')}>
        {pages.map((p, i) => {
          const Icon = icons[i]
          return (
            <button
              key={p}
              aria-label={term(p)}
              aria-pressed={p === coach.page}
              onClick={() => coach.show(p)}
            >
              <Icon />
              {locale === 'en' && (p === '훈련' || p === '곡 연습') ? (
                <>
                  <span className="coach-long">{term(p)}</span>
                  <span className="coach-short">{p === '훈련' ? ui('드릴') : ui('곡')}</span>
                </>
              ) : (
                term(p)
              )}
            </button>
          )
        })}
        <button
          className="coach-list"
          title={ui('이 화면의 도구 찾기')}
          aria-label={ui('이 화면의 도구 찾기')}
          aria-expanded={!!index.length}
          onClick={() => {
            if (index.length || !ref.current) return list([])
            list(Array.from(ref.current.querySelectorAll<HTMLHeadingElement>('.coach-box > h3')))
          }}
        >
          <List />
        </button>
        {!!index.length && (
          <nav className="coach-index" aria-label={ui('현재 화면의 도구')}>
            {index.map((h, i) => (
              <button
                key={i}
                onClick={() => {
                  list([])
                  h.tabIndex = -1
                  h.focus({ preventScroll: true })
                  h.scrollIntoView({ block: 'start' })
                }}
              >
                <small>{String(i + 1).padStart(2, '0')}</small>
                {h.textContent}
              </button>
            ))}
          </nav>
        )}
      </div>
      {!coach.run && coach.page === '레슨' && (
        <ClassEntry
          join={(v) => {
            if (s.liveOn || s.stage) return s.notify('먼저 현재 연습을 마치세요.')
            s.stop()
            list([])
            previous.current = v ? 'teacher' : 'student'
            join(v)
          }}
        />
      )}
      {coach.before && (
        <button className="return-song" onClick={coach.before}>
          {ui('↩ 연습하던 곡에 적용하기')}
        </button>
      )}
      {coach.run ? <button onClick={() => s.stop()}>{ui('진행 중인 연습 중지')}</button> : <Content s={s} />}
    </div>
  )
}
function Concert({ s }: Props) {
  const c = s.coach,
    { index, cue } = c.recital!,
    list = c.book.sets
  const cues = s.song.lyrics?.cues ?? [],
    i = currentCue(cues, s.time)
  const next = list[index + 1],
    song = next && c.records.find((r) => r.id === next.take)
  const active = cues[i]
  const range = s.loop!
  const start = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => start.current?.focus(), [index])
  return (
    <div className="stage-mode in-set" role="region" aria-label={ui('공연 세트')}>
      <span>
        {index + 1} / {list.length}　{list[index].name}　·　{songTitle(s.song)}　·　
        {s.current?.conditions?.bpm ?? s.prefs.bpm} BPM
      </span>
      <div>
        <p>{cue}</p>
        <strong>{active?.original || active?.text || ui('간주')}</strong>
        <p>
          {cues
            .slice(i + 1, i + 7)
            .filter((v) => v.t < range[1])
            .map((t) => t.original || t.text)
            .join(' ')}
        </p>
      </div>
      <progress
        max={range[1] - range[0]}
        value={Math.max(0, s.time - range[0])}
        aria-label={ui('세트 진행')}
      />
      <div className="tools">
        <button ref={start} onClick={() => s.play()}>
          {s.mode ? ui('무대 일시 정지') : ui('무대 재생')}
        </button>
        {s.song.guide && !!s.song.backing && (
          <button aria-pressed={!!s.mix.guide} onClick={() => s.gain('guide', s.mix.guide ? 0 : 0.5)}>
            {ui('가이드')} {s.mix.guide ? ui('끄기') : ui('켜기')}
          </button>
        )}
        {index > 0 && <button onClick={() => void c.concert(index - 1)}>{ui('이전 곡')}</button>}
        {next && (
          <button disabled={!song} onClick={() => void c.concert(index + 1)}>
            {ui('다음 곡 ·')} {song && takeTitle(song)}
          </button>
        )}
        <button onClick={() => c.leaveSet()}>{ui('세트 종료')}</button>
      </div>
    </div>
  )
}
function RestTime({ until }: { until: number }) {
  const remaining = () => Math.max(0, Math.ceil((until - performance.now()) / 1000))
  const [left, set] = useState(remaining)
  useEffect(() => {
    const id = window.setInterval(() => set(Math.max(0, Math.ceil((until - performance.now()) / 1000))), 200)
    return () => window.clearInterval(id)
  }, [until])
  return (
    <>
      {ui('휴식')} {left}
      {ui('초')}
    </>
  )
}
export function RunStatus({ s }: Props) {
  const c = s.coach,
    r = c.run
  const stop = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (r?.stage) stop.current?.focus()
  }, [r?.stage])
  if (s.conducting)
    return (
      <div className="run-status director" role="region" aria-label={ui('반주 지휘')}>
        {s.conducting.replay ? (
          <span>
            {ui('저장한 지휘')}
            {'　'}
            {Math.round(100 * s.conducting.rate)}% · {s.conducting.paused ? ui('늘임표') : ui('진행')}
            {ui('가이드')} {Math.round(100 * s.conducting.level)}%
          </span>
        ) : (
          <>
            <label>
              {ui('속도')} {Math.round(100 * s.conducting.rate)}%
              <input
                aria-label={ui('지휘 속도')}
                type="range"
                min={55}
                max={140}
                value={Math.round(100 * s.conducting.rate)}
                onChange={(e) => {
                  if (s.conducting) {
                    s.conducting.rate = +e.target.value / 100
                    s.emit()
                  }
                }}
              />
            </label>
            {s.song.guide && (
              <label>
                {ui('가이드')}
                <input
                  aria-label={ui('지휘 가이드')}
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(s.mix.guide * 100)}
                  onChange={(e) => s.gain('guide', +e.target.value / 100)}
                />
              </label>
            )}
            <button
              onClick={() => {
                s.conducting!.paused = !s.conducting!.paused
                s.emit()
              }}
            >
              {s.conducting.paused ? ui('이어가기') : ui('늘임표')}
            </button>
          </>
        )}
        <button onClick={() => s.stop()}>{ui('중지')}</button>
      </div>
    )
  if (c.recital) return <Concert s={s} />
  if (!r) return null
  const cues = s.song.lyrics?.cues ?? [],
    index = currentCue(cues, s.time)
  return (
    <div className={r.stage ? 'stage-mode' : 'run-status'} role="region" aria-label={ui('진행 중인 연습')}>
      {r.stage === '시창' && <Reading s={s} blind />}
      {r.stage === '가사' && (
        <div>
          <strong>{cues[index]?.original || cues[index]?.text}</strong>
          <p>{cues[index + 1]?.original || cues[index + 1]?.text}</p>
        </div>
      )}
      <span role="status">
        {s.countIn ? (
          ui('준비') + ' ' + s.countIn
        ) : r.follow ? (
          r.follow.gate ? (
            keyLabel(midi(r.follow.gate.point.hz, s.prefs.a4), c.naming) + ' ' + ui('진입 대기')
          ) : (
            term(r.follow.follower.state) + ' · ' + Math.round(r.follow.follower.rate * 100) + '%'
          )
        ) : r.check ? (
          ui('입력 지연 점검')
        ) : r.stage ? (
          r.stage === '시창' ? (
            ui('시창 녹음')
          ) : (
            ui('실전 녹음')
          )
        ) : r.phase === '휴식' && r.restEnd ? (
          <>
            <RestTime until={r.restEnd} />　{r.round} / {r.rounds}
          </>
        ) : (
          term(r.phase) + '　' + r.round + ' / ' + r.rounds
        )}
      </span>
      {r.follow?.gate && !s.countIn && (
        <small className="entry-count">
          {r.follow.waitRemaining}
          {ui('초')}
        </small>
      )}
      {r.follow?.gate && !s.countIn && <button onClick={() => r.follow?.continue()}>{ui('이어가기')}</button>}
      {r.pattern && r.pattern.shift !== 0 && r.round < r.rounds && (
        <button
          onClick={() => {
            r.pattern!.shift *= -1
            s.emit()
          }}
        >
          {r.pattern.shift > 0 ? ui('하행으로') : ui('상행으로')}
        </button>
      )}
      {r.alternate && (
        <span>
          {ui('숨')} {c.planB ? 'B' : 'A'}
        </span>
      )}
      {(!r.stage || r.stage === '시창') &&
        !r.follow &&
        (s.countIn > 0 || ['휴식', '시범 듣기', '내 소리 듣기'].includes(r.phase)) && (
          <button disabled={s.waiting} onClick={() => c.skip()}>
            {s.countIn ? ui('준비 생략') : ui('건너뛰기')}
          </button>
        )}
      <button ref={stop} onClick={() => s.stop()}>
        <Square />
        {ui('중지')}
      </button>
    </div>
  )
}
export function Quick({ s }: Props) {
  const c = s.coach
  const task = c.book.tasks.find((t) => t.id === c.taskId)
  return (
    <div
      className="coach-quick"
      onPointerEnter={prepareWorkspace}
      onFocus={prepareWorkspace}
      onClickCapture={prepareWorkspace}
    >
      <button onClick={() => c.show('훈련')}>{ui('음형·청음')}</button>
      <button onClick={() => c.show('곡 연습')}>{ui('구간·반복')}</button>
      <button onClick={() => c.show('복습')}>{ui('테이크 복습')}</button>
      <button onClick={() => c.show('레슨')}>{ui('과제·레슨')}</button>
      {task && (
        <>
          <button disabled={!!c.exhausted} onClick={() => void c.beginTask().catch(s.error)}>
            {c.exhausted ? ui('확인 완료') : ui('과제') + ' ' + task.repeats + ui('회 부르기')}
          </button>
          <button
            onClick={() => {
              c.taskId = undefined
              s.emit()
            }}
          >
            {ui('과제에서 나오기')}
          </button>
        </>
      )}
      {c.before && <button onClick={c.before}>{ui('곡으로 복귀')}</button>}
    </div>
  )
}
