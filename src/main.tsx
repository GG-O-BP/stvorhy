import { languageReady } from './i18n/startup.ts'
import { bindDocumentLanguage } from './i18n/browser.ts'
import { shiftText, songTitle } from './i18n/display.ts'
import { ui, term, noticeText, format, profileName, subscribe, snapshot, locale } from './i18n/index.ts'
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
  Ellipsis,
} from 'lucide-react'
import { Studio } from './studio'
import { syncAndroidLanguage } from './i18n/android.ts'
import { androidApp } from './audio/android.ts'
import { drillIndex } from './audio/exercises.ts'
import { SR, seconds, noteName } from './audio/core'
import { useCompactPitch } from './PitchTools.tsx'
import { ViewTabs, spectrum } from './views.tsx'
import { Analysis } from './signals.tsx'
import { PitchGraph, Zoom } from './graphs'
import { Dialog, prepareDialogs } from './DialogShell.tsx'
import '@fontsource-variable/pretendard/dynamic-subset.css'
import '@fontsource-variable/manrope/index.css'
import { prepareWorkspace, Quick, RunStatus } from './coach/Workspace.tsx'
import { Lens, Overview } from './coach/Lens.tsx'
import { corrected, comparison } from './coach/analysis.ts'
import '../styles.css'
import './coach/studio.css'
import './charts.css'
import './i18n/layout.css'
import './pitch-view.css'

const s = new Studio()
function Header() {
  const brand = ui('스토보리')
  return (
    <header onPointerEnter={prepareDialogs} onFocus={prepareDialogs}>
      <div className="wrap row">
        <div className="brand" title="Stvorhy">
          <img src="/mark.svg" alt="" />
          {brand}
        </div>
        <nav className="row" aria-label={ui('연습 메뉴')}>
          <button
            disabled={s.liveOn || s.waiting}
            onPointerEnter={prepareWorkspace}
            onFocus={prepareWorkspace}
            onClickCapture={prepareWorkspace}
            onClick={() => s.coach.show()}
          >
            <AudioLines />
            {s.coach.book.teacher ? ui('레슨') : ui('오늘')}
          </button>
          <button disabled={s.liveOn || s.waiting} onClick={() => s.open('training')}>
            <Dumbbell />
            {ui('트레이닝')}
          </button>
          <button
            disabled={s.liveOn || s.waiting}
            aria-label={ui('곡 보관함')}
            onClick={() => s.open('library')}
          >
            <FolderOpen />
            {locale === 'en' ? (
              <>
                <span className="nav-long">{ui('곡 보관함')}</span>
                <span className="nav-short">{ui('곡 목록')}</span>
              </>
            ) : (
              ui('곡 보관함')
            )}
          </button>
          <button
            disabled={s.liveOn || s.waiting}
            aria-label={ui('레슨 기록')}
            onClick={() => s.open('records')}
          >
            <Library />
            {locale === 'ko' ? (
              ui('레슨 기록')
            ) : (
              <>
                <span className="nav-long">{ui('레슨 기록')}</span>
                <span className="nav-short">{ui('기록')}</span>
              </>
            )}
          </button>
        </nav>
        <ViewTabs s={s} />
        <button className="settings" title={ui('환경 설정')} onClick={() => s.open('settings')}>
          <Settings />
        </button>
        <button
          className="profile"
          disabled={s.liveOn || s.waiting}
          title={ui('수강생 관리')}
          aria-label={ui('수강생 관리 ·') + ' ' + profileName(s.prefs.profile)}
          onClick={() => s.open('profiles')}
        >
          <b>{Array.from(profileName(s.prefs.profile))[0]}</b>
          <span>{profileName(s.prefs.profile)}</span>
          <ChevronDown />
        </button>
      </div>
    </header>
  )
}

function Heading() {
  const [tools, setTools] = useState(false)
  const song = s.song
  return (
    <div className="heading row" data-tools={tools}>
      <div className="now">
        <h1>
          <strong dir="auto" title={songTitle(song)}>
            {songTitle(song)}
          </strong>
        </h1>
        <small>
          {s.library && (
            <b className={s.library.state}>
              {term({ saving: '저장 중', saved: '보관됨', failed: '저장 실패' }[s.library.state])}
            </b>
          )}
          {s.demo ? (
            <>
              <b>{ui('예시')}</b> {ui('합성 가이드와 보컬')}
            </>
          ) : (
            <>
              {s.free ? ui('마이크 연습') : term(song.kind)}
              {s.current ? ' ' + ui('· 레슨 녹음') : song.bedName ? ' ' + ui('· 반주 포함') : ''}
            </>
          )}
          {s.key || s.backingKey ? ' · ' + shiftText(s.key, s.backingKey) : ''}
        </small>
      </div>
      <button title={ui('사용 안내')} className="help" onClick={() => s.open('help')}>
        <CircleHelp />
      </button>
      {!s.liveOn && !s.waiting && (
        <>
          <button
            className="tools-toggle"
            title={ui('연습 도구')}
            aria-expanded={tools}
            onClick={() => setTools(!tools)}
          >
            <Ellipsis />
          </button>
          <Quick s={s} />
        </>
      )}
      <div className="actions row">
        {s.liveOn ? (
          <span className={'live live-' + s.mode}>
            <i />
            {s.mode === 'record' ? ui('녹음 중') : ui('모니터 중 · 저장 안 함')}
          </span>
        ) : (
          <button
            className="plain"
            aria-label={ui('자유 연습')}
            title={ui('자유 연습')}
            disabled={s.waiting}
            onClick={() => {
              s.reset()
              s.play('listen')
            }}
          >
            <Mic />
            {ui('자유 연습')}
          </button>
        )}
        <button className="primary" disabled={s.liveOn || s.waiting} onClick={() => s.open('import')}>
          <Plus />
          {ui('곡 불러오기')}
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
      <small>{s.activeLoop ? (s.mode === 'record' ? ui('한 번 녹음') : ui('반복')) : ui('선택')}</small>
      {!s.liveOn && (
        <>
          <button disabled={s.waiting} onClick={() => s.setLoop(s.loop, true)}>
            {ui('구간 확대')}
          </button>
          <button disabled={s.waiting} title={ui('반복 해제')} onClick={() => s.setLoop()}>
            <X />
          </button>
        </>
      )}
    </div>
  )
}

function Timeline() {
  useSyncExternalStore(s.subscribe, () => s.revision)
  const has = s.hasAudio
  return (
    <div className="timeline row">
      <time>{seconds(s.time, true)}</time>
      <div className="track-overview">
        <Overview s={s} />
        <input
          type="range"
          aria-label={ui('재생 위치')}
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
  )
}

function Transport() {
  const has = s.hasAudio
  const recording = s.mode === 'record',
    monitoring = s.mode === 'listen'
  const recordLabel = recording ? '녹음 중지' : '녹음 시작'
  const playLabel = s.mode ? '일시 정지' : '재생'
  return (
    <footer className="transport" aria-label={ui('녹음과 재생')}>
      <div className="wrap">
        {!s.modal && !s.stage && (s.toast || s.waiting) && (
          <div role="status" className="toast">
            {s.waiting ? ui('오디오 준비 중…') : noticeText(s.toast)}
          </div>
        )}
        {!s.focus && <LoopBar />}
        <Timeline />
        <div className="dock">
          {s.focus &&
            (s.loop && !s.liveOn ? (
              <button
                className="release-loop"
                disabled={s.waiting}
                title={ui('반복 해제')}
                aria-label={ui('반복 해제')}
                onClick={() => s.setLoop()}
              >
                <time className="focus-time">{seconds(s.time, true)}</time>
                <X />
              </button>
            ) : (
              <time className="focus-time">{seconds(s.time, true)}</time>
            ))}
          {!s.focus && (
            <div className="mix-controls row">
              <button
                title={ui('마이크 모니터링')}
                aria-label={monitoring ? ui('모니터 중지') : ui('마이크 모니터링')}
                aria-pressed={monitoring}
                disabled={s.waiting || recording}
                onClick={() => s.play('listen')}
              >
                {monitoring ? (
                  <>
                    <Square />
                    {ui('중지')}
                  </>
                ) : (
                  <>
                    <MicOff />
                    <span>{ui('모니터')}</span>
                  </>
                )}
              </button>
              <button
                title={ui('구간 반복')}
                aria-pressed={s.activeLoop}
                disabled={!has || s.liveOn || s.waiting}
                onClick={() => s.open('loop')}
              >
                <Repeat2 />
                <span>{ui('구간 반복')}</span>
              </button>
              <button
                className="speed"
                title={ui('속도와 키')}
                aria-label={format('속도와 키 {}배 {}', s.tempo, shiftText(s.key, s.backingKey))}
                disabled={(!s.song.guide && !s.song.backing) || s.liveOn || s.waiting}
                onClick={() => s.open('tempo')}
              >
                {s.tempo.toFixed(s.tempo % 1 === 0 ? 1 : 2)}×
                <small>{shiftText(s.key, s.backingKey, true)}</small>
              </button>
            </div>
          )}
          <div className="playback row">
            {s.countIn > 0 ? (
              <div className="count" key={s.countIn} role="timer" aria-label={ui('준비 박자')}>
                {s.countIn}
              </div>
            ) : (
              <button
                title={ui('5초 뒤로')}
                aria-label={ui('5초 뒤로')}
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
              title={term(playLabel)}
              aria-label={term(playLabel)}
              disabled={!has || s.waiting}
              onClick={() => s.play()}
            >
              {s.mode ? <Pause /> : <Play />}
            </button>
            <button
              title={ui('5초 앞으로')}
              aria-label={ui('5초 앞으로')}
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
              title={term(recordLabel)}
              aria-label={term(recordLabel)}
              disabled={s.waiting}
              onClick={() => s.play('record')}
            >
              {recording ? (
                <>
                  <Square />
                  {ui('중지')}
                </>
              ) : (
                <>
                  <i />
                  {ui('녹음')}
                </>
              )}
            </button>
          </div>
          {s.focus && <Zoom s={s} />}
          <div className="outputs row">
            <button title={ui('트랙 믹서')} onClick={() => s.open('mixer')}>
              <SlidersVertical />
              <span>{ui('트랙 믹서')}</span>
            </button>
            <button title={ui('내보내기')} disabled={!has || s.liveOn} onClick={() => s.open('export')}>
              <Download />
              <span>{ui('내보내기')}</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}

function Summary() {
  const [expanded, setExpanded] = useState(false)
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
          {ui('같은 구간 비교')}
          <button
            className="mini"
            aria-pressed={s.audition === 'reference'}
            disabled={s.waiting}
            onClick={() => s.auditionTrack('reference')}
          >
            {format(
              s.audition === 'reference' ? '{} 정지' : '{} 듣기',
              term(s.coach.comparisonName) || ui('이전 녹음'),
            )}
          </button>
          {s.song.student && (
            <button
              className="mini"
              aria-pressed={s.audition === 'student'}
              disabled={s.waiting}
              onClick={() => s.auditionTrack('student')}
            >
              {format(
                s.audition === 'student' ? '{} 정지' : '{} 듣기',
                s.demo ? ui('예시 보컬') : ui('내 보컬'),
              )}
            </button>
          )}
        </div>
      )}
      <div className="summary-wrap" data-expanded={expanded}>
        <button
          className="summary-toggle"
          aria-expanded={expanded}
          aria-controls="pitch-summary"
          onClick={() => setExpanded(!expanded)}
        >
          <ListMusic />
          {s.demo ? ui('예시 분석') : ui('연습 요약')}
          <ChevronDown />
        </button>
        <section className="summary row" id="pitch-summary" aria-label={ui('연습 요약')}>
          <span>
            <ListMusic />
            {s.demo ? ui('예시 분석') : ui('연습 요약')}
          </span>
          <div>
            <small>{drillIndex(s.song) === 5 ? ui('음정 중심 편차') : ui('음정 일치')}</small>
            <b>
              {drillIndex(s.song) === 5
                ? summary.reason || s.current?.observation?.centers == null
                  ? '—'
                  : s.current.observation.centers + ' ct'
                : s.song.kind === '탄푸라' ||
                    s.song.kind === '낭독' ||
                    (s.conditions && s.conditions.intent !== '따라 부르기') ||
                    !summary.targets
                  ? '—'
                  : term(summary.reason) || summary.match + '%'}
            </b>
            {summary.coverage != null && (
              <small className="amount">{format('비교 {}%', summary.coverage)}</small>
            )}
          </div>
          <div>
            <small>{ui('음역')}</small>
            <b>{summary.high > 0 ? noteName(summary.low) + ' – ' + noteName(summary.high) : '—'}</b>
          </div>
          <div>
            <small>{ui('평균 편차')}</small>
            <b>
              {drillIndex(s.song) === 5 ||
              s.song.kind === '탄푸라' ||
              s.song.kind === '낭독' ||
              (s.conditions && s.conditions.intent !== '따라 부르기') ||
              summary.error == null
                ? '—'
                : summary.error + ' ct'}
            </b>
          </div>
          <button
            aria-label={ui('레슨 노트') + (s.notes.length ? ' ' + s.notes.length : '')}
            title={ui('레슨 노트')}
            onClick={() => s.open('notes')}
          >
            <NotebookPen />
            {ui('레슨 노트')} {s.notes.length || ''}
            <ChevronRight />
          </button>
        </section>
      </div>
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
    <div className="overlay" role="dialog" aria-modal="true" aria-label={ui('처리 중')}>
      <div className="loading panel">
        <AudioLines />
        <h2 role="status">{term(stage)}</h2>
        {downloads ? (
          downloads.map(({ name, stage, percent }) => (
            <div className="transfer" key={name}>
              <div className="row spread">
                <b>{term(name)}</b>
                <span>
                  {term(stage)}
                  {percent > 0 && percent < 100 ? ' ' + percent + '%' : ''}
                </span>
              </div>
              <progress aria-label={term(name)} max={100} value={percent || undefined} />
            </div>
          ))
        ) : (
          <progress aria-label={term(stage)} max={1} value={progress || undefined} />
        )}
        <small>
          {progress > 0 && `${s.modal === 'export' ? '' : ui('분석') + ' '}${Math.floor(progress * 100)}% · `}
          {seconds(elapsed)} {ui('경과')}
        </small>
        {s.processing && s.processing.state !== 'finished' && (
          <small className="background-status" role="status">
            {s.processing.state === 'active'
              ? ui('홈으로 나가거나 화면을 꺼도 계속됩니다.')
              : s.processing.state === 'restricted'
                ? ui('작업이 끝날 때까지 앱을 열어 두세요.')
                : ui('백그라운드 실행 준비 중')}
          </small>
        )}
        {s.library?.state !== 'saving' && stage !== '곡 보관함에 저장 중' && (
          <div className="row">
            {s.processing?.offerNotifications && s.processing.state === 'active' && (
              <button className="primary" onClick={() => void s.processing?.notifications()}>
                {ui('진행 알림 켜기')}
              </button>
            )}
            <button autoFocus className="mini" onClick={() => s.abort?.abort()}>
              {ui('취소')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
function App() {
  const small = useCompactPitch()
  const language = useSyncExternalStore(subscribe, snapshot)
  useSyncExternalStore(s.subscribe, () => s.revision)
  const main = useRef<HTMLElement>(null)
  const recording = s.liveOn || s.waiting
  useEffect(() => {
    // Give the first frame and its fonts priority. A menu gesture can
    // start the same import earlier, including on WebViews without idle callbacks.
    if (!window.requestIdleCallback) return
    let idle: number | undefined
    let disposed = false
    void document.fonts.ready.then(() => {
      if (disposed) return
      idle = window.requestIdleCallback(() => {
        if (!document.hidden && !s.mode && !s.waiting && !s.stage) {
          prepareDialogs()
          prepareWorkspace()
        }
      })
    })
    return () => {
      disposed = true
      if (idle != null) window.cancelIdleCallback(idle)
    }
  }, [])
  useEffect(() => {
    if (androidApp && !recording) return syncAndroidLanguage()
  }, [recording])
  const previousFocus = useRef(false)
  useEffect(() => {
    if (previousFocus.current === s.focus) return
    previousFocus.current = s.focus
    if (s.layout === 'pitch' && (small || !s.focus) && s.prefs.pitchFocus !== s.focus)
      s.set({ pitchFocus: s.focus })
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
        (e.target instanceof HTMLElement && e.target.closest('[role=slider]')) ||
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
  // Keep clock-driven plots, timeline and live data updating without
  // rebuilding unchanged menus and desktop controls on every tick.
  const header = useMemo(() => <Header />, [s.stateRevision, locale])
  const heading = useMemo(() => <Heading />, [s.stateRevision, locale])
  const summary = useMemo(
    () => <Summary />,
    [s.stateRevision, locale, s.liveOn ? Math.floor(s.time * 3) : 0, s.song.student?.frames],
  )
  const transport = useMemo(
    () => <Transport />,
    [s.stateRevision, locale, s.countIn, s.focus ? s.time : null],
  )
  // Coaching can display live charts. Other menus only need their clock
  // labels to subscribe during playback, even with a long lesson history.
  const dialog = useMemo(
    () => <Dialog s={s} />,
    [
      s.stateRevision,
      language,
      s.modal ? s.duration : null,
      s.modal === 'coach' || (s.modal && s.liveOn) ? s.revision : null,
    ],
  )
  return (
    <>
      <div
        className={'studio' + (s.focus ? ' focused' : '') + (s.coach.book.big ? ' large' : '')}
        data-view={s.layout}
        data-live={s.liveOn}
        inert={!!s.stage || !!s.coach.run?.stage || !!s.coach.recital}
      >
        {header}
        <main ref={main} tabIndex={0} id="analysis" role="tabpanel" aria-labelledby={'view-' + s.layout}>
          <div className="wrap">
            {!s.focus && heading}
            {s.focus || s.layout === 'combined' ? (
              <Analysis s={s} />
            ) : s.layout === 'spectrum' ? (
              <spectrum.Content>{({ Expert }) => <Expert s={s} />}</spectrum.Content>
            ) : (
              <div className={s.lensOpen ? 'desk lens-on' : 'desk'}>
                <PitchGraph s={s} compactSummary={small ? summary : null} />
                <Lens s={s} />
              </div>
            )}
            {!s.focus && (s.layout === 'spectrum' || (s.layout === 'pitch' && !small)) && summary}
          </div>
        </main>
        {transport}
      </div>
      <RunStatus s={s} />
      {dialog}
      {s.stage && <Loading />}
    </>
  )
}
function start(ready = true) {
  bindDocumentLanguage()
  if (!ready) s.notify('번역을 불러오지 못했습니다. 다시 시도하세요.')
  createRoot(document.getElementById('root')!).render(<App />)
}
if (languageReady) void languageReady.then(start)
else start()
