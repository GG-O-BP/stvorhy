import { useGuideMemo } from './useGuideMemo.ts'
import type { PodMeter } from './audio/runpod.ts'
import { useIconHints } from './useIconHints.ts'
import berry from './berry.svg'
import { guideSearch } from './coach/next/guideLink.ts'
import { HumView } from './coach/next/HumView.tsx'
import { languageReady } from './i18n/startup.ts'
import { bindDocumentLanguage } from './i18n/browser.ts'
import { shiftText, songTitle } from './i18n/display.ts'
import { ui, term, noticeText, format, profileName, subscribe, snapshot, locale } from './i18n/index.ts'
import { useSyncExternalStore, useEffect, useMemo, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalendarDays,
  AudioLines,
  Dumbbell,
  History,
  FolderOpen,
  Settings,
  ChevronDown,
  FileMusic,
  MicOff,
  LockKeyhole,
  ScanEye,
  ZoomIn,
  Drum,
  Mic,
  AudioWaveform,
  Search,
  Repeat2,
  Play,
  Pause,
  Square,
  SlidersVertical,
  Download,
  NotebookPen,
  UserRound,
  CircleHelp,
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
import { drillIndex, exercise } from './audio/exercises.ts'
import { SR, seconds, noteName } from './audio/core'
import { useCompactPitch } from './PitchTools.tsx'
import { ViewTabs, spectrum, tract } from './views.tsx'
import { Analysis } from './signals.tsx'
import { PitchGraph, Zoom } from './graphs'
import { PitchVideo } from './PitchVideo.tsx'
import { Dialog, prepareDialogs } from './DialogShell.tsx'
import '@fontsource-variable/pretendard/dynamic-subset.css'
import '@fontsource-variable/manrope/index.css'
import { tr, title } from './coach/tools/catalog.ts'
import { Rewind } from './coach/tools/Rewind.tsx'
import { perform } from './coach/tools/pedal.ts'
import { Screen } from './coach/tools/Screen.tsx'
import { prepareWorkspace, Quick, RunStatus } from './coach/Workspace.tsx'
import { Lens, Overview } from './coach/Lens.tsx'
import { corrected, comparison } from './coach/analysis.ts'
import '../styles.css'
import './coach/studio.css'
import './charts.css'
import './i18n/layout.css'
import './pitch-view.css'
import { Moments, markMoment } from './PracticeField.tsx'
import './field.css'
import './live-backing.css'
import { PracticeIndex } from './PracticeIndex.tsx'
import './score.css'
import './instrument.css'
import './rehearsal.css'

const s = new Studio()
function findTools() {
  s.coach.category = -1
  s.coach.browse()
}
function Header() {
  const brand = ui('스토보리')
  const today = s.coach.book.teacher ? ui('레슨') : ui('오늘')
  return (
    <header onPointerEnter={prepareDialogs} onFocus={prepareDialogs}>
      <div className="wrap row">
        <div className="brand" title="Stvorhy">
          <img src={berry} className="berry" alt="" draggable={false} />
          {brand}
        </div>
        <nav className="row" aria-label={ui('연습 메뉴')}>
          <button
            disabled={s.liveOn || s.waiting}
            onPointerEnter={prepareWorkspace}
            onFocus={prepareWorkspace}
            onClickCapture={prepareWorkspace}
            aria-label={today}
            title={today}
            onClick={() => s.coach.show()}
          >
            <CalendarDays />
          </button>
          <button
            title={ui('트레이닝')}
            aria-label={ui('트레이닝')}
            aria-haspopup="dialog"
            disabled={s.liveOn || s.waiting}
            onClick={() => s.open('training')}
          >
            <Dumbbell aria-hidden="true" />
          </button>
          <button
            disabled={s.liveOn || s.waiting}
            title={ui('곡 보관함')}
            aria-label={ui('곡 보관함')}
            onClick={() => s.open('library')}
          >
            <FolderOpen />
          </button>
          <button
            disabled={s.liveOn || s.waiting}
            title={ui('레슨 기록')}
            aria-label={ui('레슨 기록')}
            onClick={() => s.open('records')}
          >
            <History />
          </button>
        </nav>
        <ViewTabs s={s} />
        <button
          className="quick-search"
          onFocus={prepareWorkspace}
          onPointerEnter={prepareWorkspace}
          disabled={s.liveOn || s.waiting || !!s.coach.run}
          onClick={findTools}
          aria-keyshortcuts="Control+k Meta+k"
          aria-label={tr('도구 찾기', 'Find tools', 'ツール検索')}
          title={tr('도구 찾기', 'Find tools', 'ツール検索') + ' (Ctrl + K)'}
        >
          <Search />
        </button>
        <button title={ui('사용 안내')} className="help" onClick={() => s.open('help')}>
          <CircleHelp />
        </button>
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
          <UserRound aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}

function Heading({ start }: { start: boolean }) {
  const [tools, setTools] = useState(false)
  const song = s.song
  return (
    <div className="heading row" data-tools={tools} data-take={!!s.song.student} inert={s.waiting}>
      <div className="now">
        <h1>
          <strong dir="auto" title={songTitle(song)}>
            {songTitle(song)}
          </strong>
        </h1>
        {!start && (
          <small>
            {s.library && (
              <b className={s.library.state}>
                {term({ saving: '저장 중', saved: '보관됨', failed: '저장 실패' }[s.library.state])}
              </b>
            )}
            {start ? null : s.demo ? (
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
        )}
      </div>
      {!start && !s.liveOn && s.layout !== 'tract' && (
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
      {s.mode === 'listen' && s.layout !== 'tract' && !s.modal && !s.coach.humming && !s.coach.holdMeter && (
        <Rewind s={s} />
      )}
      <div className="actions row">
        {s.liveOn ? (
          <span className={'live live-' + s.mode}>
            {s.mode === 'record' ? (
              <>
                <i />
                {ui('녹음 중')}
              </>
            ) : (
              <Mic aria-label={ui('모니터 중 · 저장 안 함')} />
            )}
          </span>
        ) : s.layout === 'tract' ? null : start ? (
          <>
            <button
              aria-label={tr('예시로 보기', 'Try a demo', 'デモを見る')}
              title={tr('예시로 보기', 'Try a demo', 'デモを見る')}
              className="example"
              onClick={() => s.reset(exercise(0, 60, 84, 1, true, s.prefs.a4))}
            >
              <ScanEye />
            </button>
          </>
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
          </button>
        )}
        <button
          className="primary"
          aria-label={ui('곡 불러오기')}
          title={ui('곡 불러오기')}
          disabled={s.liveOn || s.waiting}
          onClick={() => s.open('import')}
        >
          <FileMusic />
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
          <button
            title={ui('구간 확대')}
            aria-label={ui('구간 확대')}
            disabled={s.waiting}
            onClick={() => s.setLoop(s.loop, true)}
          >
            <ZoomIn />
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

function LessonNotes() {
  const count = s.notes.length ? ' ' + s.notes.length : ''
  return (
    <button aria-label={ui('레슨 노트') + count} title={ui('레슨 노트')} onClick={() => s.open('notes')}>
      <NotebookPen />
      {count}
    </button>
  )
}

function Transport({ start }: { start: boolean }) {
  const has = s.hasAudio
  const recording = s.mode === 'record',
    monitoring = s.mode === 'listen'
  const denied = s.layout === 'tract' && s.microphoneDenied && !s.liveOn
  const micLabel = denied
    ? tr('마이크 권한 다시 요청', 'Retry microphone permission', 'マイクの許可を再リクエスト')
    : monitoring
      ? ui('모니터 중지')
      : ui('마이크 모니터링')
  const recordLabel = recording ? '녹음 중지' : '녹음 시작'
  const playLabel = s.mode ? '일시 정지' : '재생'
  return (
    <footer className="transport" aria-label={ui('녹음과 재생')}>
      <div className="wrap">
        {!s.modal && !s.stage && (s.toast || s.waiting) && (
          <div role="status" className="toast" data-preparing={s.waiting}>
            {s.waiting ? ui('오디오 준비 중…') : noticeText(s.toast)}
          </div>
        )}
        <Moments s={s} />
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
          {(!s.focus || s.layout === 'tract') && (
            <div className="mix-controls row">
              <button
                className="monitor-key"
                title={micLabel}
                aria-label={start && !monitoring ? ui('자유 연습') : micLabel}
                data-blocked={denied}
                aria-description={tr(
                  '마이크 입력만 듣기 · 녹음 안 함',
                  'Monitor the microphone without recording',
                  '録音せずにマイクをモニター',
                )}
                aria-pressed={monitoring}
                disabled={s.waiting || recording}
                onClick={() => s.play('listen')}
              >
                {denied ? (
                  <LockKeyhole />
                ) : monitoring || recording || s.layout === 'tract' ? (
                  <Mic />
                ) : (
                  <MicOff />
                )}
                {monitoring && <AudioWaveform aria-hidden="true" />}
              </button>
              <button
                title={ui('구간 반복')}
                aria-label={ui('구간 반복')}
                aria-pressed={s.activeLoop}
                disabled={!has || s.liveOn || s.waiting}
                onClick={() => s.open('loop')}
              >
                <Repeat2 />
              </button>
              {s.canAccompany && !start ? (
                <button
                  className="band-control"
                  aria-label={ui('실시간 반주')}
                  aria-haspopup="dialog"
                  data-on={!!s.accompaniment}
                  title={ui('실시간 반주')}
                  disabled={s.waiting || s.mode === 'play'}
                  onClick={() => s.open('accompany')}
                >
                  <Drum />
                  {s.accompaniment
                    ? s.accompaniment.playing
                      ? { 'nano-light': 'Light', 'nano-pro': 'Pro', q4: 'Q4', q8: 'Q8' }[
                          s.accompaniment.band.model
                        ]
                      : tr('준비 중', 'Loading', '準備中')
                    : null}
                </button>
              ) : (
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
              )}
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
              {recording ? <Square /> : <i aria-hidden="true" />}
            </button>
          </div>
          {s.focus && s.layout !== 'tract' && <Zoom s={s} />}
          <div className="outputs row">
            <button aria-label={ui('트랙 믹서')} title={ui('트랙 믹서')} onClick={() => s.open('mixer')}>
              <SlidersVertical />
            </button>
            {start && (
              <div className="summary start-notes">
                <LessonNotes />
              </div>
            )}
            <button
              aria-label={ui('내보내기')}
              title={ui('내보내기')}
              disabled={(!has && !s.monitorReport?.length) || s.liveOn}
              onClick={() => s.open('export')}
            >
              <Download />
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}

function Summary() {
  const score = s.current?.observation?.assessment
  const rhythm = s.conditions?.criteria?.mode === 'rhythm' || s.conditions?.intent === '리듬만'
  const [expanded, setExpanded] = useState(false)
  const f = s.song.student?.frames
  const summary = useGuideMemo(s, () => {
    const e = s.current?.edits ?? [],
      a = s.current?.conditions?.a4 ?? s.prefs.a4
    if (s.conditions?.mixed || (s.liveOn && s.coach.book.mixed)) return comparison([])
    return comparison(
      corrected(f ?? [], e, false, a),
      s.pitchSolo === 'B' ? (s.pitchTarget?.frames ?? []) : corrected(s.song.guide?.frames ?? [], e, true, a),
      a,
      s.current?.conditions?.range ??
        (s.demo && s.song.student
          ? [s.song.student.start, s.song.student.start + s.song.student.samples.length / SR]
          : s.liveOn && s.song.student
            ? [s.song.student.start, s.time]
            : undefined),
    )
  }, [
    f,
    s.current,
    s.prefs.a4,
    s.conditions?.mixed,
    s.coach.book.mixed,
    s.liveOn ? Math.floor(s.time * 3) : null,
  ])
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
          aria-label={s.demo ? ui('예시 분석') : ui('연습 요약')}
          aria-expanded={expanded}
          aria-controls="pitch-summary"
          onClick={() => setExpanded(!expanded)}
        >
          <ListMusic />
          {s.demo ? ui('예시 분석') : tr('연습 요약', 'Summary', 'まとめ')}
          <ChevronDown />
        </button>
        <section className="summary row" id="pitch-summary" aria-label={ui('연습 요약')}>
          <span>
            <ListMusic />
            {s.demo ? ui('예시 분석') : ui('연습 요약')}
          </span>
          <div>
            <small>
              {rhythm
                ? tr('리듬', 'Rhythm', 'リズム')
                : drillIndex(s.song) === 5
                  ? ui('음정 중심 편차')
                  : ui('음정 일치')}
            </small>
            <b>
              {rhythm
                ? score?.pass == null
                  ? '—'
                  : score.pass + '%'
                : drillIndex(s.song) === 5
                  ? summary.reason || s.current?.observation?.centers == null
                    ? '—'
                    : s.current.observation.centers + ' ct'
                  : s.song.kind === '탄푸라' ||
                      s.song.kind === '낭독' ||
                      (s.conditions && s.conditions.intent !== '따라 부르기') ||
                      !f?.length ||
                      !summary.targets
                    ? '—'
                    : term(summary.reason) || summary.match + '%'}
            </b>
            {rhythm && score?.required && score.verified != null ? (
              <small className="amount">
                {tr('확인', 'Verified', '確認')} {score.verified}/{score.required}
              </small>
            ) : (
              !rhythm &&
              !!f?.length &&
              summary.coverage != null && (
                <small
                  className="amount"
                  title={tr(
                    '기준음이 있는 시간 중 내 음정도 확인된 비율',
                    'Share of guide time with detected vocal pitch',
                    'ガイドの有音時間のうち自分の音高を検出した割合',
                  )}
                >
                  {format('비교 {}%', summary.coverage)}
                </small>
              )
            )}
          </div>
          <div>
            <small>{ui('음역')}</small>
            <b>{summary.high > 0 ? noteName(summary.low) + ' – ' + noteName(summary.high) : '—'}</b>
          </div>
          <div>
            <small>{ui('평균 편차')}</small>
            <b>
              {rhythm ||
              drillIndex(s.song) === 5 ||
              s.song.kind === '탄푸라' ||
              s.song.kind === '낭독' ||
              (s.conditions && s.conditions.intent !== '따라 부르기') ||
              summary.error == null
                ? '—'
                : summary.error + ' ct'}
            </b>
          </div>
          <LessonNotes />
        </section>
      </div>
    </>
  )
}
function PodProgress({ model, meter, elapsed }: { model: string; meter: PodMeter; elapsed: number }) {
  const { label, step, done, total, unit, wait } = meter
  const stages = { prepare: ui('GPU 준비'), upload: ui('전송'), analyze: ui('분석'), download: ui('수신') }
  const measured = done !== undefined && total !== undefined && total > 0
  const amount = measured
    ? unit === 'steps'
      ? format('{} / {} 단계 완료', done, total)
      : unit === 'windows'
        ? format('{} / {} 구간', done, total)
        : (done / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MiB'
    : undefined
  return (
    <div className="pod-progress">
      <div className="pod-model">
        <AudioLines aria-hidden="true" />
        <b>{model}</b>
      </div>
      <ol className="pod-steps">
        {Object.entries(stages).map(([id, name]) => (
          <li key={id} aria-current={step === id ? 'step' : undefined}>
            {name}
          </li>
        ))}
      </ol>
      <div className="pod-reading">
        <h2 role="status">{term(label)}</h2>
        {measured && unit !== 'steps' && <b>{Math.floor((100 * done) / total)}%</b>}
      </div>
      <div
        className="pod-bar"
        data-unit={unit}
        role="progressbar"
        aria-label={term(label)}
        aria-valuenow={measured ? done : undefined}
        aria-valuemin={0}
        aria-valuemax={measured ? total : undefined}
        aria-valuetext={amount}
      >
        <i key={label} style={measured ? { transform: 'scaleX(' + done / total + ')' } : undefined} />
      </div>
      <div className="pod-timing">
        <span>
          {wait
            ? wait.gpu +
              ' · ' +
              format('{} 후 대기 종료', seconds(Math.ceil((wait.deadline - Date.now()) / 1000)))
            : amount}
        </span>
        <time>
          {seconds(elapsed)} {ui('경과')}
        </time>
      </div>
    </div>
  )
}

function Loading() {
  const [start] = useState(Date.now)
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((Date.now() - start) / 1000), 1000)
    return () => clearInterval(timer)
  }, [start])
  const { stage, progress, downloads, pod } = s.stage!
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={ui('처리 중')}>
      <div className="loading panel">
        {pod ? (
          <PodProgress model={stage} meter={pod} elapsed={elapsed} />
        ) : (
          <>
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
              {progress > 0 &&
                `${s.modal === 'export' ? '' : ui('분석') + ' '}${Math.floor(progress * 100)}% · `}
              {seconds(elapsed)} {ui('경과')}
            </small>
          </>
        )}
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
  useIconHints()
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
    let pressed: number | undefined
    function releasePedal(e: KeyboardEvent) {
      const pedal = s.coach.book.pedalGestures
      if (pedal?.code === e.code && pressed != null) {
        e.preventDefault()
        const ms = performance.now() - pressed
        pressed = undefined
        perform(s, ms >= 600 ? pedal.long : pedal.short)
      }
    }
    function keyboard(e: KeyboardEvent) {
      if (s.screenLocked || s.modal || s.stage || e.isComposing || e.defaultPrevented) return
      if (s.coach.humming || s.coach.holdMeter) {
        if (e.key === 'Escape' && !s.waiting) s.stop()
        return
      }
      if (s.coach.recital) {
        const show = s.coach.recital
        const gesture = s.coach.book.pedalGestures
        if (e.key === 'Escape') {
          e.preventDefault()
          pressed = undefined
          s.coach.leaveSet()
          return
        }
        if (e.altKey || e.metaKey || e.ctrlKey) return
        if (e.code === 'KeyS' || e.code === 'MediaStop' || e.code === 'Pause') {
          e.preventDefault()
          pressed = undefined
          s.coach.cancelTransition()
          s.stop()
          return
        }
        if (gesture && e.code === gesture.code) {
          e.preventDefault()
          if (!e.repeat) pressed = performance.now()
          return
        }
        if (
          e.code === 'Backspace' ||
          e.code === 'KeyC' ||
          e.code === 'KeyB' ||
          e.code === 'KeyN' ||
          e.code === s.coach.book.pedal
        ) {
          e.preventDefault()
          if (e.repeat) return
          if (e.code === 'Backspace' || (e.code === s.coach.book.pedal && show.pending)) s.queueStage()
          else if (e.code === 'KeyB') s.queueStage('bridge')
          else if (e.code === 'KeyN') {
            if (s.coach.book.sets[show.index + 1]) s.queueStage('wait')
          } else s.queueStage('chorus')
          return
        }
        if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          if (!e.repeat) {
            s.coach.cancelTransition()
            s.play()
          }
        }
        return
      }
      const follow = s.coach.run?.follow
      if (
        follow?.resumeCode &&
        e.code === follow.resumeCode &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target instanceof HTMLElement && e.target.closest('input,textarea,select'))
      ) {
        e.preventDefault()
        pressed = undefined
        if (follow.gate && !e.repeat && !s.countIn) follow.continue()
        return
      }
      if (
        s.coach.book.pedalGestures?.code === e.code &&
        !(e.target instanceof HTMLElement && e.target.closest('input,textarea,select'))
      ) {
        e.preventDefault()
        if (!e.repeat) pressed = performance.now()
        return
      }
      const prompt = s.coach.run,
        cues = s.song.lyrics?.cues
      if (prompt?.prompter != null && cues && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        const i = prompt.manualLine ?? cues.reduce((index, x, i) => (x.t <= s.time ? i : index), -1)
        prompt.manualLine = Math.max(0, Math.min(cues.length - 1, i + (e.key === 'ArrowLeft' ? -1 : 1)))
        s.emit()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK' && !s.liveOn && !s.waiting) {
        e.preventDefault()
        findTools()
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
        e.code === 'KeyM' &&
        s.coach.book.pedal !== e.code &&
        !(e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]')) &&
        s.mode === 'record' &&
        !s.coach.run &&
        !s.focus &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault()
        markMoment(s)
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
    window.addEventListener('keyup', releasePedal)
    window.addEventListener('keydown', keyboard)
    document.addEventListener('fullscreenchange', fullscreenChanged)
    return () => {
      window.removeEventListener('keyup', releasePedal)
      window.removeEventListener('keydown', keyboard)
      document.removeEventListener('fullscreenchange', fullscreenChanged)
    }
  }, [])
  // Keep clock-driven plots, timeline and live data updating without
  // rebuilding unchanged menus and desktop controls on every tick.
  const empty =
    s.free &&
    !s.hasAudio &&
    !s.mode &&
    !s.stage &&
    !s.coach.run &&
    !s.song.pulse &&
    !s.song.lyrics &&
    !s.song.sheet
  const start = empty && !s.focus && s.layout === 'pitch' && s.coach.book.liveView !== '건반' && !s.lensOpen
  const paper =
    s.layout === 'pitch' &&
    !s.focus &&
    !s.song.pulse &&
    !s.conditions?.speech &&
    s.coach.book.liveView !== '건반' &&
    (!s.song.sheet || s.coach.book.liveView === '그래프') &&
    !s.coach.run &&
    !s.coach.predict
  const header = useMemo(() => <Header />, [s.stateRevision, locale])
  const heading = useMemo(() => <Heading start={start} />, [s.stateRevision, locale, start])
  const summary = useMemo(
    () => <Summary />,
    [s.stateRevision, locale, s.liveOn ? Math.floor(s.time * 3) : 0, s.song.student?.frames],
  )
  const transport = useMemo(
    () => <Transport start={start} />,
    [s.stateRevision, locale, start, s.countIn, s.focus ? s.time : null],
  )
  // Coaching can display live charts. Other menus only need their clock
  // labels to subscribe during playback, even with a long lesson history.
  const dialog = useMemo(
    () => <Dialog s={s} />,
    [
      s.stateRevision,
      language,
      s.modal && s.modal !== 'accompany' ? s.duration : null,
      s.modal === 'coach' || s.modal === 'shape' || (s.modal && s.modal !== 'accompany' && s.liveOn)
        ? s.revision
        : null,
    ],
  )
  if (s.screenLocked) return <Screen s={s} />
  const picture = s.visibleBackground
  return (
    <>
      <div
        className={
          'studio' +
          (s.coach.predict && s.current?.id === s.coach.predict ? ' predicting' : '') +
          (s.focus ? ' focused' : '') +
          (s.coach.book.big ? ' large' : '')
        }
        data-view={s.layout}
        data-picture={picture ? true : undefined}
        data-paper={paper}
        data-live={s.liveOn}
        data-empty={empty}
        data-instrument={start}
        inert={!!s.stage || !!s.coach.run?.stage || !!s.coach.recital || !!s.coach.humming}
      >
        {header}
        {/* One player owns the decoder and Blob URL across both chart trees. */}
        {picture && (
          <PitchVideo s={s} source={picture} opacity={(s.backgroundOpacity / 100) * (s.liveOn ? 0.72 : 1)} />
        )}
        {!s.modal && !s.mode && !s.coach.run && !s.waiting && !s.focus && s.pendingRecovery && (
          <button className="recover-now" onClick={() => s.coach.browse('L03')}>
            ↩ {title('L03')}
          </button>
        )}
        {!s.modal && !s.mode && s.current && s.coach.predict === s.current.id && (
          <div className="pending-guess">
            <button onClick={() => s.coach.browse(s.coach.predictionTool)}>
              {title(s.coach.predictionTool)}
            </button>
            <button
              onClick={() => {
                s.coach.predict = undefined
                s.emit()
              }}
            >
              {tr('건너뛰고 결과 보기', 'Skip to results', '結果を表示')}
            </button>
          </div>
        )}
        <main
          ref={main}
          tabIndex={0}
          id="analysis"
          role="tabpanel"
          aria-labelledby={'view-' + s.layout}
          inert={start && s.waiting}
        >
          <div className="wrap">
            {!s.focus && (s.layout !== 'tract' || !s.free || s.mode === 'record' || !!s.current) && heading}
            {s.layout === 'tract' ? (
              <tract.Content>{({ Tract }) => <Tract key={s.prefs.profile} s={s} />}</tract.Content>
            ) : s.focus || s.layout === 'combined' ? (
              <Analysis s={s} />
            ) : s.layout === 'spectrum' ? (
              <spectrum.Content>{({ Expert }) => <Expert s={s} />}</spectrum.Content>
            ) : (
              <div className={s.lensOpen ? 'desk lens-on' : 'desk'}>
                <PitchGraph
                  s={s}
                  paper={paper}
                  start={start}
                  compactSummary={small && !start ? summary : null}
                />
                <Lens s={s} paper={false} />
              </div>
            )}
            {start && (
              <>
                <Quick s={s} featured />
                <PracticeIndex s={s} />
              </>
            )}
            {!s.focus && (s.layout === 'spectrum' || (s.layout === 'pitch' && !small && !start)) && summary}
          </div>
        </main>
        {transport}
      </div>
      {s.coach.humming ? (
        <HumView s={s} />
      ) : (
        s.mode === 'listen' &&
        !s.modal &&
        ((s.focus && s.layout !== 'tract') || s.coach.holdMeter) && <Rewind s={s} />
      )}
      <RunStatus s={s} />
      {dialog}
      {s.stage && <Loading />}
    </>
  )
}
function start(ready = true) {
  bindDocumentLanguage()
  if (!ready) s.notify('번역을 불러오지 못했습니다. 다시 시도하세요.')
  if (
    !androidApp &&
    location.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(location.hostname)
  ) {
    const query = guideSearch(location.hash)
    if (query && s.free && !s.modal && !s.screenLocked && !s.stage && !s.mode) {
      s.coach.search = query
      s.coach.browse()
      history.replaceState(history.state, '', location.href.split('#')[0])
    }
  }
  createRoot(document.getElementById('root')!).render(<App />)
}
if (languageReady) void languageReady.then(start)
else start()
