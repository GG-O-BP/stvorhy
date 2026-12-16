import { useSyncExternalStore, useEffect, useMemo, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  Dumbbell,
  Library,
  FolderOpen,
  Settings,
  ChevronDown,
  Plus,
  Mic,
  MicOff,
  Repeat2,
  Play,
  Pause,
  Square,
  SlidersVertical,
  Download,
  NotebookPen,
  CircleHelp,
  ChevronRight,
  RotateCcw,
  RotateCw,
  X,
  ListMusic,
  Headphones,
} from 'lucide-react'
import { Studio } from './studio'
import { SR, seconds, noteName, keyShift } from './audio/core'
import { ViewTabs } from './views.tsx'
import { Analysis } from './signals.tsx'
import { PitchGraph, Zoom } from './graphs'
import { Expert } from './expert'
import { Dialog } from './dialogs'
import '@fontsource-variable/pretendard/dynamic-subset.css'
import '@fontsource-variable/manrope/index.css'
import { Quick, RunStatus } from './coach/Workspace.tsx'
import { Lens, Overview } from './coach/Lens.tsx'
import { corrected, comparison } from './coach/analysis.ts'
import '../styles.css'
import './coach/studio.css'
import './charts.css'

const s = new Studio()
const brand = navigator.language.startsWith('ja') ? 'すとぼり' : '스토보리'
document.title = brand + ' · Stvorhy'
function Header() {
  return (
    <header>
      <div className="wrap row">
        <div className="brand" title="Stvorhy">
          <img src="/mark.svg" alt="" />
          {brand}
        </div>
        <nav className="row" aria-label="연습 메뉴">
          <button disabled={s.liveOn || s.waiting} onClick={() => s.coach.show()}>
            <AudioLines />
            {s.coach.book.teacher ? '레슨' : '오늘'}
          </button>
          <button disabled={s.liveOn || s.waiting} onClick={() => s.open('training')}>
            <Dumbbell />
            트레이닝
          </button>
          <button disabled={s.liveOn || s.waiting} onClick={() => s.open('library')}>
            <FolderOpen />곡 보관함
          </button>
          <button disabled={s.liveOn || s.waiting} onClick={() => s.open('records')}>
            <Library />
            레슨 기록
          </button>
        </nav>
        <ViewTabs s={s} />
        <button className="settings" title="환경 설정" onClick={() => s.open('settings')}>
          <Settings />
        </button>
        <button
          className="profile"
          disabled={s.liveOn || s.waiting}
          title="수강생 관리"
          aria-label={'수강생 관리 · ' + s.prefs.profile}
          onClick={() => s.open('profiles')}
        >
          <b>{Array.from(s.prefs.profile)[0]}</b>
          <span>{s.prefs.profile}</span>
          <ChevronDown />
        </button>
      </div>
    </header>
  )
}

function Heading() {
  const song = s.song
  return (
    <div className="heading row">
      <div className="now">
        <h1>
          <strong title={song.name}>{song.name}</strong>
        </h1>
        <small>
          {s.library && (
            <b className={s.library.state}>
              {{ saving: '저장 중', saved: '보관됨', failed: '저장 실패' }[s.library.state]}
            </b>
          )}
          {s.demo ? (
            <>
              <b>예시</b>합성 가이드와 보컬
            </>
          ) : (
            <>
              {s.free ? '마이크 연습' : song.kind}
              {s.current ? ' · 레슨 녹음' : song.bedName ? ' · 반주 포함' : ''}
            </>
          )}
          {s.key || s.backingKey ? ' · ' + keyShift(s.key, s.backingKey) : ''}
        </small>
      </div>
      <button title="사용 안내" className="help" onClick={() => s.open('help')}>
        <CircleHelp />
      </button>
      {!s.liveOn && !s.waiting && <Quick s={s} />}
      <div className="actions row">
        {s.liveOn ? (
          <span className={'live live-' + s.mode}>
            <i />
            {s.mode === 'record' ? '녹음 중' : '모니터 중 · 저장 안 함'}
          </span>
        ) : (
          <button
            className="plain"
            aria-label="자유 연습"
            title="자유 연습"
            disabled={s.waiting}
            onClick={() => {
              s.reset()
              s.play('listen')
            }}
          >
            <Mic />
            자유 연습
          </button>
        )}
        <button className="primary" disabled={s.liveOn || s.waiting} onClick={() => s.open('import')}>
          <Plus />곡 불러오기
        </button>
      </div>
    </div>
  )
}

function LoopBar() {
  if (!s.loop) return null
  return (
    <div className="loopbar row">
      <Repeat2 />
      <span>
        {seconds(s.loop[0], true)} – {seconds(s.loop[1], true)}
      </span>
      <small>{s.activeLoop ? (s.mode === 'record' ? '한 번 녹음' : '반복') : '선택'}</small>
      {!s.liveOn && (
        <>
          <button disabled={s.waiting} onClick={() => s.setLoop(s.loop, true)}>
            구간 확대
          </button>
          <button disabled={s.waiting} title="반복 해제" onClick={() => s.setLoop()}>
            <X />
          </button>
        </>
      )}
    </div>
  )
}

function Transport() {
  const has = s.hasAudio
  const recording = s.mode === 'record',
    monitoring = s.mode === 'listen'
  const recordLabel = recording ? '녹음 중지' : '녹음 시작'
  const playLabel = s.mode ? '일시 정지' : '재생'
  return (
    <footer className="transport" aria-label="녹음과 재생">
      <div className="wrap">
        {!s.modal && !s.stage && (s.toast || s.waiting) && (
          <div role="status" className="toast">
            {s.waiting ? '오디오 준비 중…' : s.toast}
          </div>
        )}
        {!s.focus && <LoopBar />}
        <div className="timeline row">
          <time>{seconds(s.time, true)}</time>
          <div className="track-overview">
            <Overview s={s} />
            <input
              type="range"
              aria-label="재생 위치"
              aria-valuetext={seconds(s.time, true)}
              disabled={!has || s.liveOn || s.waiting}
              step=".005"
              min="0"
              max={s.duration}
              value={s.time}
              style={{
                backgroundImage:
                  'linear-gradient(to right, var(--ink) ' + (100 * s.time) / s.duration + '%,#858f9c 0)',
              }}
              onInput={(e) => s.seek(+e.currentTarget.value)}
            />
          </div>
          <time>{seconds(s.duration)}</time>
        </div>
        <div className="dock">
          {s.focus &&
            (s.loop && !s.liveOn ? (
              <button
                className="release-loop"
                disabled={s.waiting}
                title="반복 해제"
                aria-label="반복 해제"
                onClick={() => s.setLoop()}
              >
                <time className="focus-time">{seconds(s.time, true)}</time>
                <X />
              </button>
            ) : (
              <time className="focus-time">{seconds(s.time, true)}</time>
            ))}
          <div className="mix-controls row">
            <button
              title="마이크 모니터링"
              aria-label={monitoring ? '모니터 중지' : '마이크 모니터링'}
              aria-pressed={monitoring}
              disabled={s.waiting || recording}
              onClick={() => s.play('listen')}
            >
              {monitoring ? (
                <>
                  <Square />
                  중지
                </>
              ) : (
                <>
                  <MicOff />
                  <span>모니터</span>
                </>
              )}
            </button>
            <button
              title="구간 반복"
              aria-pressed={s.activeLoop}
              disabled={!has || s.liveOn || s.waiting}
              onClick={() => s.open('loop')}
            >
              <Repeat2 />
              <span>구간 반복</span>
            </button>
            <button
              className="speed"
              title="속도와 키"
              aria-label={`속도와 키 ${s.tempo}배 ${keyShift(s.key, s.backingKey)}`}
              disabled={(!s.song.guide && !s.song.backing) || s.liveOn || s.waiting}
              onClick={() => s.open('tempo')}
            >
              {s.tempo.toFixed(s.tempo % 1 === 0 ? 1 : 2)}×
              <small>{keyShift(s.key, s.backingKey, true)}</small>
            </button>
          </div>
          <div className="playback row">
            {s.countIn > 0 ? (
              <div className="count" key={s.countIn} role="timer" aria-label="준비 박자">
                {s.countIn}
              </div>
            ) : (
              <button
                title="5초 뒤로"
                aria-label="5초 뒤로"
                disabled={!has || s.liveOn || s.waiting}
                onClick={() => s.seek(s.time - 5)}
                className="skip"
              >
                <RotateCcw />
                <small>5</small>
              </button>
            )}
            <button
              className="play"
              title={playLabel}
              aria-label={playLabel}
              disabled={!has || s.waiting}
              onClick={() => s.play()}
            >
              {s.mode ? <Pause /> : <Play />}
            </button>
            <button
              title="5초 앞으로"
              aria-label="5초 앞으로"
              disabled={!has || s.liveOn || s.waiting}
              onClick={() => s.seek(s.time + 5)}
              className="skip"
            >
              <RotateCw />
              <small>5</small>
            </button>
            <span className="vline" />
            <button
              className={'record-btn ' + (recording ? 'recording' : '')}
              title={recordLabel}
              aria-label={recordLabel}
              disabled={s.waiting}
              onClick={() => s.play('record')}
            >
              {recording ? (
                <>
                  <Square />
                  중지
                </>
              ) : (
                <>
                  <i />
                  녹음
                </>
              )}
            </button>
          </div>
          {s.focus && <Zoom s={s} />}
          <div className="outputs row">
            <button title="트랙 믹서" onClick={() => s.open('mixer')}>
              <SlidersVertical />
              <span>트랙 믹서</span>
            </button>
            <button title="내보내기" disabled={!has || s.liveOn} onClick={() => s.open('export')}>
              <Download />
              <span>내보내기</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}

function Summary() {
  const f = s.song.student?.frames
  const summary = useMemo(() => {
    const e = s.current?.edits ?? [],
      a = s.current?.conditions?.a4 ?? s.prefs.a4
    if (s.conditions?.mixed || (s.liveOn && s.coach.book.mixed)) return comparison([])
    return comparison(
      corrected(f ?? [], e, false, a),
      corrected(s.song.guide?.frames ?? [], e, true, a),
      a,
      s.current?.conditions?.range ??
        (s.demo && s.song.student
          ? [s.song.student.start, s.song.student.start + s.song.student.samples.length / SR]
          : s.liveOn && s.song.student
            ? [s.song.student.start, s.time]
            : undefined),
    )
  }, [f, s.current, s.song.guide, s.prefs.a4, s.liveOn ? Math.floor(s.time * 3) : 0])
  return (
    <>
      {s.comparison && s.layout === 'pitch' && (
        <div className="compare row">
          <Headphones />
          같은 구간 비교
          <button
            className="mini"
            aria-pressed={s.audition === 'reference'}
            disabled={s.waiting}
            onClick={() => s.auditionTrack('reference')}
          >
            {s.coach.comparisonName || '이전 녹음'} {s.audition === 'reference' ? '정지' : '듣기'}
          </button>
          {s.song.student && (
            <button
              className="mini"
              aria-pressed={s.audition === 'student'}
              disabled={s.waiting}
              onClick={() => s.auditionTrack('student')}
            >
              {s.demo ? '예시' : '내'} 보컬 {s.audition === 'student' ? '정지' : '듣기'}
            </button>
          )}
        </div>
      )}
      <section className="summary row" aria-label="연습 요약">
        <span>
          <ListMusic />
          {s.demo ? '예시 분석' : '연습 요약'}
        </span>
        <div>
          <small>{s.song.name === '비브라토' ? '음정 중심 편차' : '음정 일치'}</small>
          <b>
            {s.song.name === '비브라토'
              ? summary.reason || s.current?.observation?.centers == null
                ? '—'
                : s.current.observation.centers + ' ct'
              : s.song.kind === '탄푸라' ||
                  s.song.kind === '낭독' ||
                  (s.conditions && s.conditions.intent !== '따라 부르기') ||
                  !summary.targets
                ? '—'
                : (summary.reason ?? summary.match + '%')}
          </b>
          {summary.coverage != null && <small className="amount">비교 {summary.coverage}%</small>}
        </div>
        <div>
          <small>음역</small>
          <b>{summary.high > 0 ? noteName(summary.low) + ' – ' + noteName(summary.high) : '—'}</b>
        </div>
        <div>
          <small>평균 편차</small>
          <b>
            {s.song.name === '비브라토' ||
            s.song.kind === '탄푸라' ||
            s.song.kind === '낭독' ||
            (s.conditions && s.conditions.intent !== '따라 부르기') ||
            summary.error == null
              ? '—'
              : summary.error + ' ct'}
          </b>
        </div>
        <button
          aria-label={'레슨 노트' + (s.notes.length ? ' ' + s.notes.length : '')}
          title="레슨 노트"
          onClick={() => s.open('notes')}
        >
          <NotebookPen />
          레슨 노트 {s.notes.length || ''}
          <ChevronRight />
        </button>
      </section>
    </>
  )
}
function Loading() {
  const [start] = useState(Date.now)
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((Date.now() - start) / 1000), 1000)
    return () => clearInterval(timer)
  }, [start])
  const { stage, progress, downloads } = s.stage!
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="처리 중">
      <div className="loading panel">
        <AudioLines />
        <h2 role="status">{stage}</h2>
        {downloads ? (
          downloads.map(({ name, stage, percent }) => (
            <div className="transfer" key={name}>
              <div className="row spread">
                <b>{name}</b>
                <span>
                  {stage}
                  {percent > 0 && percent < 100 ? ' ' + percent + '%' : ''}
                </span>
              </div>
              <progress aria-label={name} max={100} value={percent || undefined} />
            </div>
          ))
        ) : (
          <progress aria-label={stage} max={1} value={progress || undefined} />
        )}
        <small>
          {progress > 0 && `${s.modal === 'export' ? '' : '분석 '}${Math.floor(progress * 100)}% · `}
          {seconds(elapsed)} 경과
        </small>
        {s.processing && s.processing.state !== 'finished' && (
          <small className="background-status" role="status">
            {s.processing.state === 'active'
              ? '홈으로 나가거나 화면을 꺼도 계속됩니다.'
              : s.processing.state === 'restricted'
                ? '작업이 끝날 때까지 앱을 열어 두세요.'
                : '백그라운드 실행 준비 중'}
          </small>
        )}
        {s.library?.state !== 'saving' && (
          <div className="row">
            {s.processing?.offerNotifications && s.processing.state === 'active' && (
              <button className="primary" onClick={() => void s.processing?.notifications()}>
                진행 알림 켜기
              </button>
            )}
            <button autoFocus className="mini" onClick={() => s.abort?.abort()}>
              취소
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
function App() {
  useSyncExternalStore(s.subscribe, () => s.revision)
  const main = useRef<HTMLElement>(null)
  const previousFocus = useRef(false)
  useEffect(() => {
    if (previousFocus.current === s.focus) return
    previousFocus.current = s.focus
    if (!s.focus && document.fullscreenElement === document.documentElement)
      void document.exitFullscreen().catch(() => {})
    document.querySelector<HTMLButtonElement>('.expand')?.focus({ preventScroll: true })
  }, [s.focus])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
  }, [s.song, s.focus, s.layout])
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (s.modal || s.stage || e.isComposing || e.defaultPrevented) return
      if (s.coach.recital) {
        if (e.key === 'Escape') s.coach.leaveSet()
        else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          s.play()
        }
        return
      }
      if (e.key === 'Escape') {
        if (!s.focus && (s.coach.run || s.mode)) s.stop()
        s.lensOpen = false
        s.focus = false
        s.emit()
        return
      }
      if (
        s.waiting ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement ||
        (e.target instanceof HTMLElement && e.target.closest('summary'))
      )
        return
      if (
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.code === 'KeyR' || (s.coach.book.pedal && e.code === s.coach.book.pedal))
      ) {
        e.preventDefault()
        s.play('record')
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) s.play()
      }
      if (e.key === 'ArrowRight') s.seek(s.time + 2)
      if (e.key === 'ArrowLeft') s.seek(s.time - 2)
    }
    function fullscreenChanged() {
      if (!document.fullscreenElement && s.focus) {
        s.focus = false
        s.emit()
      }
    }
    window.addEventListener('keydown', keyboard)
    document.addEventListener('fullscreenchange', fullscreenChanged)
    return () => {
      window.removeEventListener('keydown', keyboard)
      document.removeEventListener('fullscreenchange', fullscreenChanged)
    }
  }, [])
  return (
    <>
      <div
        className={'studio' + (s.focus ? ' focused' : '') + (s.coach.book.big ? ' large' : '')}
        data-view={s.layout}
        inert={!!s.stage || !!s.coach.run?.stage || !!s.coach.recital}
      >
        <Header />
        <main ref={main} tabIndex={0} id="analysis" role="tabpanel" aria-labelledby={'view-' + s.layout}>
          <div className="wrap">
            {!s.focus && <Heading />}
            {s.focus || s.layout === 'combined' ? (
              <Analysis s={s} />
            ) : s.layout === 'spectrum' ? (
              <Expert s={s} />
            ) : (
              <div className={s.lensOpen ? 'desk lens-on' : 'desk'}>
                <PitchGraph s={s} />
                <Lens s={s} />
              </div>
            )}
            {!s.focus && s.layout !== 'combined' && <Summary />}
          </div>
        </main>
        <Transport />
      </div>
      <RunStatus s={s} />
      <Dialog s={s} />
      {s.stage && <Loading />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
