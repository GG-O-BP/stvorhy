import { Contents, sectionTargets, jumpToSection } from './Contents.tsx'
import { Command } from '../Command.tsx'
import { ClassroomJoin } from './next/Poll.tsx'
import { StageReadout, StageQueue } from './next/OnStage.tsx'
import { tr } from './tools/catalog.ts'
import { deferred } from '../deferred.tsx'
import { songTitle, takeTitle } from '../i18n/display.ts'
import { ui, term, locale } from '../i18n/index.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keyLabel } from './keys.ts'
import { midi, SR } from '../audio/core.ts'
import {
  Undo2,
  RotateCw,
  GraduationCap,
  Search,
  List,
  CalendarDays,
  Music2,
  Headphones,
  Speech,
  Square,
} from 'lucide-react'
import { Reading } from './Sight.tsx'
import { pages } from './session.ts'
import { currentCue } from '../phrase.ts'
import { SectionList, type Props } from './fields.tsx'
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
  const [index, list] = useState<HTMLElement[]>()
  const contents = useRef<HTMLButtonElement>(null)
  const find = () => {
    list(undefined)
    coach.category = -1
    coach.search = ''
    coach.browse()
    ref.current?.querySelector<HTMLInputElement>('.tool-search input')?.focus()
  }
  const icons = [CalendarDays, Music2, RotateCw, Headphones, GraduationCap]
  const { Classroom, ClassEntry } = tools
  const Content = tools.panels[coach.page]
  // The tabs change height with the locale, text size and orientation.
  // Keep playback and search actions below them, including keyboard focus.
  useLayoutEffect(() => {
    const tabs = ref.current?.querySelector<HTMLElement>('.coach-tabs')
    const body = tabs?.closest<HTMLElement>('.dialog-body')
    if (!tabs || !body) return
    const update = () => {
      // A nested layout effect can run before Dialog.showModal(). Leave the
      // sticky offset at its CSS fallback until the tabs have a real height.
      if (tabs.offsetHeight) body.style.setProperty('--coach-tabs-height', tabs.offsetHeight + 'px')
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(tabs)
    return () => {
      observer.disconnect()
      body.style.removeProperty('--coach-tabs-height')
    }
  }, [host])
  useLayoutEffect(() => {
    list(undefined)
    if (ref.current?.parentElement) ref.current.parentElement.scrollTop = 0
  }, [coach.page, coach.tool])
  useLayoutEffect(() => {
    if (host == null && previous.current) {
      const target = ref.current?.querySelector<HTMLButtonElement>('[data-join="' + previous.current + '"]')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'center' })
      previous.current = null
    }
  }, [host])
  const enter = (v: boolean) => {
    if (s.liveOn || s.stage) return s.notify('먼저 현재 연습을 마치세요.')
    s.stop()
    list(undefined)
    previous.current = v ? 'teacher' : 'student'
    join(v)
  }
  if (host != null) return <Classroom host={host} s={s} exit={() => join(undefined)} />
  return (
    <div
      ref={ref}
      className="coach"
      data-page={coach.page}
      data-contents={!coach.tool && !coach.run}
      onPointerDownCapture={(e) => {
        if (index && e.target instanceof Element && !e.target.closest('.coach-tabs')) list(undefined)
      }}
      onKeyDown={(e) => {
        if (index && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          list(undefined)
          contents.current?.focus()
          return
        }
        if (
          !e.nativeEvent.isComposing &&
          !e.defaultPrevented &&
          (e.ctrlKey || e.metaKey) &&
          e.code === 'KeyK' &&
          !coach.run
        ) {
          e.preventDefault()
          find()
        }
      }}
    >
      <div
        className="coach-tabs"
        role="group"
        aria-label={ui('수업 메뉴')}
        onBlur={(e) => {
          if (index && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget))
            list(undefined)
        }}
      >
        {pages.map((p, i) => {
          const Icon = icons[i]
          return (
            <button
              key={p}
              title={term(p)}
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
          ref={contents}
          className="coach-list"
          disabled={!!coach.run}
          title={ui('이 화면의 도구 찾기')}
          aria-label={ui('이 화면의 도구 찾기')}
          aria-expanded={!!index}
          onClick={() => {
            if (index || !ref.current) return list(undefined)
            list(sectionTargets(ref.current))
          }}
        >
          <List />
        </button>
        {!coach.tool && !coach.run && <Contents key={coach.page + locale} />}
        {index && !coach.run && (
          <nav className="coach-index" aria-label={ui('현재 화면의 도구')}>
            <button onClick={find}>
              <Search aria-hidden />
              {tr('도구 찾기', 'Find tools', 'ツール検索')}
            </button>
            {index.map((h, i) => (
              <button
                key={i}
                onClick={() => {
                  list(undefined)
                  jumpToSection(h)
                }}
              >
                <small aria-hidden>{String(i + 1).padStart(2, '0')}</small>
                <span>{h.dataset.jumpLabel ?? h.textContent}</span>
              </button>
            ))}
          </nav>
        )}
      </div>
      {!coach.run && (
        <ClassroomJoin.Provider value={enter}>
          <tools.Toolbox s={s} />
        </ClassroomJoin.Provider>
      )}
      {!coach.run && !coach.tool && coach.page === '레슨' && <ClassEntry join={enter} />}
      {coach.before && !['JP', 'N144'].includes(coach.tool ?? '') && (
        <button className="return-song" onClick={coach.before}>
          {ui('↩ 연습하던 곡에 적용하기')}
        </button>
      )}
      {coach.run ? (
        <button onClick={() => s.stop()}>{ui('진행 중인 연습 중지')}</button>
      ) : (
        !coach.tool && (
          <SectionList.Provider value={coach}>
            <Content s={s} />
          </SectionList.Provider>
        )
      )}
    </div>
  )
}
function Concert({ s }: Props) {
  const c = s.coach,
    { index } = c.recital!,
    list = c.book.sets
  const next = list[index + 1],
    song = next && c.records.find((r) => r.id === next.take)
  const range = s.loop!
  const start = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => start.current?.focus(), [index])
  return (
    <div className="stage-mode in-set" role="region" aria-label={ui('공연 세트')}>
      <span>
        {index + 1} / {list.length}　{list[index].name}
        {list[index].name !== songTitle(s.song) ? '　·　' + songTitle(s.song) : ''}　·　
        {c.recital!.plan.bpm} BPM
      </span>
      <StageReadout s={s} />
      <progress
        max={range[1] - range[0]}
        value={Math.max(0, s.time - range[0])}
        aria-label={ui('세트 진행')}
      />
      <StageQueue s={s} />
      <div className="tools stage-main">
        {c.recital?.transition != null && (
          <button
            onClick={() => {
              c.cancelTransition()
              s.emit()
            }}
          >
            <RestTime until={c.recital.transition} /> · {tr('직접 넘기기', 'Manual cue', '手動へ')}
          </button>
        )}
        <button
          ref={start}
          onClick={() => {
            c.cancelTransition()
            s.play()
          }}
        >
          {s.mode ? ui('무대 일시 정지') : ui('무대 재생')}
        </button>
        {!c.recital!.safe && s.song.guide && !!s.song.backing && (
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
function CharacterTurn({ s }: Props) {
  const r = s.coach.run!
  const [from, to] = s.coach.range
  const cue = r.wordCue
  const at = cue && s.ctx ? s.ctx.currentTime - (s.anchor - cue.before) : -1
  const hearing = cue && !!s.countIn && at >= 0 && at < cue.samples.length / SR
  const Icon = hearing ? Headphones : r.role === '낭독' ? Speech : Music2
  return (
    <span className="cv-live">
      <Icon size={18} aria-hidden />
      {hearing
        ? tr('목표 듣기', 'Hear target', 'お手本')
        : s.countIn
          ? ui('준비') + ' ' + s.countIn
          : r.instruction}
      <progress
        aria-hidden
        max={1}
        value={
          hearing
            ? (at * SR) / cue.samples.length
            : s.countIn || to <= from
              ? 0
              : (s.time - from) / (to - from)
        }
      />
    </span>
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
        <Command symbol="stop" label={ui('중지')} onClick={() => s.stop()} />
      </div>
    )
  if (c.recital) return <Concert s={s} />
  if (!r) return null
  const cues = s.song.lyrics?.cues ?? [],
    index = r.manualLine ?? currentCue(cues, s.time)
  return (
    <div className={r.stage ? 'stage-mode' : 'run-status'} role="region" aria-label={ui('진행 중인 연습')}>
      {r.stage === '시창' && <Reading s={s} blind />}
      {r.stage === '가사' && (
        <div>
          {r.prompter != null && (
            <small>
              {r.prompter} · ♩{' '}
              {Math.max(0, Math.ceil((((cues[index + 1]?.t ?? s.time) - s.time) * s.prefs.bpm) / 60))}
            </small>
          )}
          <strong>{cues[index]?.original || cues[index]?.text}</strong>
          <p>{cues[index + 1]?.original || cues[index + 1]?.text}</p>
          {r.prompter != null && (
            <div className="tools">
              {[-1, 1].map((d) => (
                <button
                  key={d}
                  onClick={() => {
                    r.manualLine = Math.max(0, Math.min(cues.length - 1, index + d))
                    s.emit()
                  }}
                >
                  {d < 0 ? '←' : '→'}
                </button>
              ))}
              <button
                onClick={() => {
                  r.manualLine = undefined
                  s.emit()
                }}
              >
                {tr('자동', 'Auto', '自動')}
              </button>
              <button
                onClick={() => {
                  r.stage = undefined
                  s.emit()
                }}
              >
                {tr('그래프', 'Graph', 'グラフ')}
              </button>
            </div>
          )}
        </div>
      )}
      <span role="status">
        {r.log?.tool === 'CV' && r.phase === '내 차례' ? (
          <CharacterTurn s={s} />
        ) : s.countIn ? (
          ui('준비') + ' ' + s.countIn
        ) : r.follow ? (
          r.follow.gate ? (
            (r.follow.gate.point.label ? r.follow.gate.point.label + ' · ' : '') +
            keyLabel(midi(r.follow.gate.point.hz, s.prefs.a4), c.naming) +
            ' ' +
            ui('진입 대기')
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
      {r.follow?.resumeCode && !s.countIn && !r.follow.gate && (
        <button
          aria-pressed={r.follow.fixed}
          onClick={() => {
            r.follow?.toggleTracking()
            s.emit()
          }}
        >
          {r.follow.fixed
            ? tr('추종 켜기', 'Follow', '追従を再開')
            : tr('추종 끄기', 'Hold tempo', '追従を停止')}
        </button>
      )}
      {r.follow?.gate && !s.countIn && <button onClick={() => r.follow?.continue()}>{ui('이어가기')}</button>}
      {!r.stage && r.prompter != null && (
        <button
          onClick={() => {
            r.stage = '가사'
            s.emit()
          }}
        >
          {tr('가사', 'Lyrics', '歌詞')}
        </button>
      )}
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
export function Quick({ s, featured = false }: Props & { featured?: boolean }) {
  const c = s.coach
  const task = c.book.tasks.find((t) => t.id === c.taskId)
  const actions = [
    {
      icon: Music2,
      label: ui('음형·청음'),
      hint: tr('멜로디와 리듬', 'Melody & rhythm', 'メロディーとリズム'),
      run: () => c.show('훈련'),
    },
    {
      icon: RotateCw,
      label: ui('구간·반복'),
      hint: tr('한 구절씩 연습', 'Phrase by phrase', 'フレーズごとに'),
      run: () => c.show('곡 연습'),
    },
    {
      icon: Headphones,
      label: ui('테이크 복습'),
      hint: tr('녹음 비교와 분석', 'Compare takes', '録音を比較'),
      run: () => c.show('복습'),
    },
    {
      icon: GraduationCap,
      label: ui('과제·레슨'),
      hint: tr('수업과 피드백', 'Lessons & feedback', '授業とフィードバック'),
      run: () => c.show('레슨'),
    },
  ]
  return (
    <div
      className={featured ? 'start-links' : 'coach-quick'}
      onPointerEnter={prepareWorkspace}
      onFocus={prepareWorkspace}
      onClickCapture={prepareWorkspace}
    >
      {actions.map(({ icon: Icon, label, hint, run }, i) => (
        <button
          key={i}
          className={i === 2 ? 'quick-review' : undefined}
          aria-label={label}
          title={label + ' · ' + hint}
          onClick={run}
        >
          <i aria-hidden="true">
            <Icon />
          </i>
          {featured && <span>{label}</span>}
        </button>
      ))}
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
      {c.before && (s.layout !== 'pitch' || s.song.pulse) && (
        <button onClick={c.before} title={ui('곡으로 복귀')} aria-label={ui('곡으로 복귀')}>
          <Undo2 />
        </button>
      )}
    </div>
  )
}
