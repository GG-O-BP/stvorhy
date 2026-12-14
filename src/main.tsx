import { useSyncExternalStore, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  Dumbbell,
  Library,
  FolderOpen,
  Settings,
  ChevronDown,
  Upload,
  Mic,
  MicOff,
  Repeat2,
  Play,
  Pause,
  Square,
  SlidersVertical,
  Download,
  NotebookPen,
  ChartNoAxesCombined,
  CircleHelp,
  ChevronRight,
  RotateCcw,
  RotateCw,
  X,
  ScanLine,
} from 'lucide-react'
import { Studio } from './studio'
import { seconds, noteName } from './audio/core'
import { score } from './history'
import { PitchGraph, Monitor } from './graphs'
import { Expert } from './expert'
import { Dialog } from './dialogs'
import '@fontsource-variable/pretendard/dynamic-subset.css'
import '@fontsource-variable/manrope/index.css'
import '../styles.css'
const s = new Studio()
function Header() {
  return (
    <header>
      <div className="wrap row">
        <div className="brand">
          <img src="/mark.svg" alt="" />
          Stvorhy
        </div>
        <nav className="row">
          <button
            className="selected"
            onClick={() => {
              s.open(null)
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          >
            <AudioLines />
            연습실
          </button>
          <button disabled={s.liveOn} onClick={() => s.open('training')}>
            <Dumbbell />
            트레이닝
          </button>
          <button disabled={s.liveOn || s.waiting} onClick={() => s.open('library')}>
            <FolderOpen />곡 보관함
          </button>
          <button disabled={s.liveOn} onClick={() => s.open('records')}>
            <Library />
            레슨 기록
          </button>
        </nav>
        <div className="switch row" aria-label="모드">
          <button
            aria-pressed={!s.expert}
            onClick={() => {
              s.expert = false
              s.emit()
            }}
          >
            일반
          </button>
          <button
            aria-pressed={s.expert}
            onClick={() => {
              s.expert = true
              s.emit()
            }}
          >
            <ScanLine />
            전문가
          </button>
        </div>
        <button className="settings" title="환경 설정" onClick={() => s.open('settings')}>
          <Settings />
        </button>
        <button
          className="profile"
          disabled={s.liveOn}
          title="수강생 관리"
          onClick={() => s.open('profiles')}
        >
          <b>{s.prefs.profile[0]}</b>
          <span>{s.prefs.profile}</span>
          <ChevronDown />
        </button>
      </div>
    </header>
  )
}
function Cover() {
  return (
    <svg className="cover" viewBox="0 0 76 76" role="img" aria-label="멜로디">
      <defs>
        <linearGradient id="dawn" x2="0" y2="1">
          <stop stopColor="#7f9ffa" />
          <stop offset=".52" stopColor="#f4c0ce" />
          <stop offset=".79" stopColor="#ffdfa1" />
        </linearGradient>
        <linearGradient id="hills" x2="0.4" y2="1">
          <stop stopColor="#4e659e" />
          <stop offset="1" stopColor="#293165" />
        </linearGradient>
      </defs>
      <path fill="url(#dawn)" d="M0 0h76v76H0z" />
      <circle cx="51" cy="31" r="10" fill="#fff1d5" />
      <path d="M0 49L19 32 24 36 31 30 52 48 70 36 80 39V80H0" fill="#b194be" />
      <path d="M0 35L10 38 16 42 21 42 37 54 51 53 60 46 77 43V80H0" fill="#7b80bb" />
      <path d="M-3 51L8 49 27 55 34 61 55 51 69 40 76 38V80H0" fill="url(#hills)" />
      <path d="M-2 57L21 62 31 68 56 60 67 57 78 50V80H-2" fill="#303964" />
      <path d="M13 21l4 1.5 3-3M21 16l3 1.3 2-2" stroke="#585579" fill="none" strokeLinecap="round" />
    </svg>
  )
}
function Transport() {
  const song = s.song,
    has = !!(song.backing || song.guide || song.student)
  return (
    <section className="panel transport">
      <div className="now row">
        <Cover />
        <div>
          <strong>{song.name}</strong>
          <small>
            {s.library &&
              { saving: '저장 중', saved: '보관됨', failed: '저장 실패' }[s.library.state] + ' · '}
            {song.kind}
            {s.demo ? ' · 샘플 트랙' : song.bedName ? ' · 반주 포함' : ''}
            {s.key ? ' · ' + (s.key > 0 ? '+' : '') + s.key + '키' : ''}
          </small>
        </div>
      </div>
      <div className="playback row">
        <button title="5초 뒤로" disabled={s.liveOn} onClick={() => s.seek(s.time - 5)} className="skip">
          <RotateCcw />
          <small>5</small>
        </button>
        <button
          className="play"
          title={s.mode ? '일시 정지' : '재생'}
          disabled={s.waiting}
          onClick={() => s.play()}
        >
          {s.mode ? <Pause /> : <Play />}
        </button>
        <button title="5초 앞으로" disabled={s.liveOn} onClick={() => s.seek(s.time + 5)} className="skip">
          <RotateCw />
          <small>5</small>
        </button>
        <span className="vline" />
        <button
          className={'record-btn ' + (s.mode === 'record' ? 'recording' : '')}
          title={s.mode === 'record' ? '녹음 중지' : '녹음 시작'}
          disabled={s.waiting}
          onClick={() => s.play('record')}
        >
          {s.mode === 'record' ? (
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
      <div className="timeline row">
        <time>{seconds(s.time)}</time>
        <input
          type="range"
          aria-label="재생 위치"
          disabled={s.liveOn}
          step=".005"
          min="0"
          max={s.duration}
          value={s.time}
          style={{
            background:
              'linear-gradient(to right,' + '#0ba28b ' + (100 * s.time) / s.duration + '%,#e4e9f0 0)',
          }}
          onInput={(e) => s.seek(+e.currentTarget.value)}
        />
        <time>{seconds(s.duration)}</time>
      </div>
      <div className="mix-controls row">
        <button
          title="마이크 모니터링"
          className={s.liveOn ? 'lit' : ''}
          disabled={s.waiting || s.mode === 'record'}
          onClick={() => s.play('listen')}
        >
          {s.liveOn ? <Mic /> : <MicOff />}
        </button>
        <button
          title="구간 반복"
          className={s.activeLoop ? 'lit' : ''}
          disabled={!has || s.liveOn}
          onClick={() => s.open('loop')}
        >
          <Repeat2 />
        </button>
        <button
          className="speed"
          title="속도와 키"
          aria-label={`속도와 키 ${s.tempo}배 ${s.key ? s.key + '반음' : '원키'}`}
          disabled={(!song.guide && !song.backing) || s.liveOn}
          onClick={() => s.open('tempo')}
        >
          {s.tempo.toFixed(s.tempo % 1 === 0 ? 1 : 2)}×
          <small>{s.key ? (s.key > 0 ? '+' : '') + s.key + '키' : '원키'}</small>
        </button>
        <button title="트랙 믹서" onClick={() => s.open('mixer')}>
          <SlidersVertical />
        </button>
        <span className="vline" />
        <button title="내보내기" disabled={!has || s.liveOn} onClick={() => s.open('export')}>
          <Download />
        </button>
      </div>
    </section>
  )
}
function Footer() {
  const f = s.song.student?.frames
  const summary = useMemo(
    () => score(f ?? [], s.song.guide?.frames, s.prefs.a4),
    [f, s.song.guide, s.prefs.a4, s.liveOn ? Math.floor(s.time * 3) : 0],
  )
  return (
    <section className="summary row">
      <span className="summary-icon">
        <ChartNoAxesCombined />
      </span>
      <span>{s.demo ? '예시 분석' : '연습 요약'}</span>
      <div>
        <small>음정 일치율</small>
        <b>{summary.match == null ? '—' : summary.match + '%'}</b>
      </div>
      <div>
        <small>음역</small>
        <b>{summary.high > 0 ? noteName(summary.low) + ' – ' + noteName(summary.high) : '—'}</b>
      </div>
      <div>
        <small>평균 편차</small>
        <b>{summary.error == null ? '—' : summary.error + ' ct'}</b>
      </div>
      <button className="mini" onClick={() => s.open('notes')}>
        <NotebookPen />
        레슨 노트 {s.notes.length || ''}
        <ChevronRight />
      </button>
    </section>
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
    <div className="overlay">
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
          {progress > 0 && `분석 ${Math.floor(progress * 100)}% · `}
          {seconds(elapsed)} 경과
        </small>
        {s.library?.state !== 'saving' && (
          <button className="mini" onClick={() => s.abort?.abort()}>
            취소
          </button>
        )}
      </div>
    </div>
  )
}
function App() {
  useSyncExternalStore(s.subscribe, () => s.revision)
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement ||
        s.modal ||
        s.stage
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        s.play()
      }
      if (e.key === 'ArrowRight') s.seek(s.time + 2)
      if (e.key === 'ArrowLeft') s.seek(s.time - 2)
      if (e.key === 'Escape') {
        s.focus = false
        s.emit()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])
  return (
    <div className={s.focus ? 'focused' : ''}>
      <Header />
      <main className={'wrap ' + (s.expert ? 'expert' : '')}>
        <div className="page-heading row">
          <h1>{s.expert ? '음향 분석실' : '보컬 연습실'}</h1>
          <button title="사용 안내" className="help" onClick={() => s.open('help')}>
            <CircleHelp />
          </button>
          <div className="actions row">
            {s.liveOn ? (
              <button className="plain lit" onClick={() => s.stop()}>
                <Square />
                {s.mode === 'record' ? '녹음 중지' : '모니터 중지'}
              </button>
            ) : (
              <button
                className="plain"
                disabled={s.waiting}
                onClick={() => {
                  s.reset({ kind: '자유 연습', name: '자유 연습', duration: 0 })
                  s.play('listen')
                }}
              >
                <Mic />
                자유 연습
              </button>
            )}
            <button className="primary" disabled={s.liveOn || s.waiting} onClick={() => s.open('import')}>
              <Upload />곡 불러오기
            </button>
          </div>
        </div>
        {s.loop && !s.liveOn && (
          <div className="loopbar row">
            <Repeat2 />
            {seconds(s.loop[0], true)} – {seconds(s.loop[1], true)}
            <button onClick={() => s.setLoop(s.loop, true)}>구간 확대</button>
            <button title="반복 해제" onClick={() => s.setLoop()}>
              <X />
            </button>
          </div>
        )}
        {s.expert ? (
          <Expert s={s} />
        ) : (
          <div className="workspace">
            <PitchGraph s={s} />
            <Monitor s={s} />
          </div>
        )}
        <Transport />
        <Footer />
      </main>
      <Dialog s={s} />
      {s.stage && <Loading />}
      {s.countIn > 0 && <div className="count">{s.countIn}</div>}
      {!s.modal && (s.toast || s.waiting) && (
        <div role="status" className="toast">
          {s.waiting ? '오디오 준비 중…' : s.toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
