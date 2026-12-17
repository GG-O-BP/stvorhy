import { ui, term, format, locale } from './i18n/index.ts'
import { contour, inside } from './coach/acoustics.ts'
import { PulseBar } from './coach/Pulse.tsx'
import { Reading, KeyMonitor } from './coach/Sight.tsx'
import { keyLabel } from './coach/keys.ts'
import {
  useState,
  useRef,
  useMemo,
  useLayoutEffect,
  useImperativeHandle,
  type Ref,
  type DependencyList,
  type PointerEvent,
} from 'react'
import {
  LocateFixed,
  ZoomIn,
  ZoomOut,
  Maximize,
  Minimize,
  ArrowUp,
  ArrowDown,
  Volume2,
  Info,
  AudioLines,
  X,
} from 'lucide-react'
import { at, clamp, midi, describe, fullLabel, freq, seconds } from './audio/core.ts'
import type { Studio } from './studio'
import { LyricBar } from './lyrics'
import { drawPitch, showsDeviation, voiceColor, type PitchCache } from './charts/pitch.ts'
import { fixedRange, LivePitchRange, openRange, practiceRange } from './charts/pitchRange.ts'
import type { CueBox } from './charts/cues.ts'
import { pitchReading } from './phrase'
export function canvas2d(el: HTMLCanvasElement) {
  const w = el.clientWidth,
    h = el.clientHeight,
    dpr = Math.min(devicePixelRatio, 2)
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr)
    el.height = Math.round(h * dpr)
  }
  const ctx = el.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  return { ctx, w, h }
}
export function useCanvas(
  draw: (el: HTMLCanvasElement, refresh?: boolean) => void,
  changes?: DependencyList,
) {
  const ref = useRef<HTMLCanvasElement>(null),
    latest = useRef(draw)
  useLayoutEffect(
    () => {
      latest.current = draw
      if (ref.current) draw(ref.current)
    },
    changes && [...changes, locale],
  )
  useLayoutEffect(() => {
    const el = ref.current!
    const redraw = () => {
      if (el.isConnected) latest.current(el, true)
    }
    // ResizeObserver also delivers an initial notification and can fire
    // after React has already painted the new size in a layout effect.
    const observer = new ResizeObserver(() => {
      const dpr = Math.min(devicePixelRatio, 2)
      if (
        dpr < 1 ||
        el.width !== Math.round(el.clientWidth * dpr) ||
        el.height !== Math.round(el.clientHeight * dpr) ||
        el.getContext('2d')!.getTransform().a !== dpr
      )
        redraw()
    })
    observer.observe(el)
    // A pending font load also fires loadingdone. Avoid a second redraw
    // for the same fonts when the ready promise resolves.
    if (typeof document.fonts.onloadingdone === 'undefined') void document.fonts.ready.then(redraw)
    document.fonts.addEventListener('loadingdone', redraw)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', redraw)
    }
  }, [])
  return ref
}
export function pointer(s: Studio, left: number, right: number) {
  const start = useRef<{ x: number; t: number; loop: Studio['loop']; active: boolean } | null>(null)
  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(),
      [a, b] = s.bounds
    return a + (b - a) * clamp((e.clientX - box.left - left) / (box.width - left - right), 0, 1)
  }
  return {
    onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => {
      if (!e.isPrimary || !s.hasAudio || s.liveOn || s.waiting) return
      e.currentTarget.setPointerCapture(e.pointerId)
      if (s.mode) s.stop()
      start.current = { x: e.clientX, t: pos(e), loop: s.loop, active: s.activeLoop }
    },
    onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => {
      const p = start.current
      if (!e.isPrimary || s.liveOn || !p || Math.abs(e.clientX - p.x) < 6) return
      const t = pos(e)
      s.loop = [Math.min(p.t, t), Math.max(p.t, t)]
      s.activeLoop = false
      s.emit()
    },
    onPointerCancel: (e: PointerEvent<HTMLCanvasElement>) => {
      if (!e.isPrimary) return
      const p = start.current
      start.current = null
      if (p && !s.liveOn) {
        s.loop = p.loop
        s.activeLoop = p.active
        s.emit()
      }
    },
    onPointerUp: (e: PointerEvent<HTMLCanvasElement>) => {
      if (!e.isPrimary) return
      const p = start.current
      start.current = null
      if (!p || s.liveOn) return
      const t = pos(e)
      if (Math.abs(e.clientX - p.x) < 6 || Math.abs(p.t - t) < 0.06) {
        s.loop = p.loop
        s.activeLoop = p.active
        s.seek(t)
        return
      }
      s.setLoop([Math.min(t, p.t), Math.max(t, p.t)])
    },
  }
}
export function Zoom({ s }: { s: Studio }) {
  return (
    <div className="zoom row">
      <button
        title={ui('축소')}
        disabled={s.zoom >= Math.max(35, s.duration)}
        onClick={() => {
          s.zoom *= 1.55
          s.viewStart = undefined
          s.emit()
        }}
      >
        <ZoomOut />
      </button>
      <button
        title={ui('확대')}
        disabled={s.zoom <= 0.008}
        onClick={() => {
          s.zoom = Math.max(0.008, (s.bounds[1] - s.bounds[0]) / 1.55)
          s.viewStart = undefined
          s.emit()
        }}
      >
        <ZoomIn />
      </button>
      <span className="vline" />
      <button
        className="expand"
        title={s.focus ? ui('꽉 찬 화면 닫기') : ui('꽉 찬 화면')}
        aria-pressed={s.focus}
        onClick={() => {
          s.focus = !s.focus
          if (s.focus && document.fullscreenEnabled && !document.fullscreenElement)
            void document.documentElement.requestFullscreen().catch(() => {
              // The in-app view still fills a WebView that declines fullscreen.
            })
          s.emit()
        }}
      >
        {s.focus ? <Minimize /> : <Maximize />}
      </button>
    </div>
  )
}
async function playReference(s: Studio, n: number) {
  const ctx = (s.ctx ??= new AudioContext())
  await ctx.resume()
  const osc = ctx.createOscillator(),
    amp = ctx.createGain()
  osc.frequency.value = freq(n, s.prefs.a4)
  osc.connect(amp)
  amp.connect(ctx.destination)
  amp.gain.value = 0.18
  amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8)
  osc.start()
  osc.stop(ctx.currentTime + 0.8)
}

// Overlay accessible hit targets on the actual canvas labels. Layout, collision
// handling and hit testing all use the same CSS-pixel coordinates.
function CueTargets({ s, ref }: { s: Studio; ref: Ref<(boxes: CueBox[]) => void> }) {
  const [boxes, place] = useState<CueBox[]>([])
  useImperativeHandle(ref, () => place, [])
  return (
    <div className="phrase" role="group" aria-label={ui('가이드 발음')}>
      {boxes.map(({ x, y, half, cue, current }) => (
        <button
          key={cue.t}
          type="button"
          aria-current={current ? 'true' : undefined}
          disabled={s.waiting || s.liveOn}
          title={cue.text + ' · ' + seconds(cue.t, true) + ' ' + ui('이동')}
          style={{ left: x - half, top: y - 12, width: half * 2 }}
          onClick={() => s.seek(cue.t)}
        >
          {cue.text}
        </button>
      ))}
    </div>
  )
}

export const left = 48,
  right = 10
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
export function PitchCanvas({ s, ruler = true }: { s: Studio; ruler?: boolean }) {
  const showGuide = s.layout !== 'pitch' || s.pitchGuide
  const showVoice = s.layout !== 'pitch' || s.pitchVoice
  const labels = useRef<((boxes: CueBox[]) => void) | null>(null)
  const withWords = !!(showGuide && s.showLyrics && s.song.lyrics?.cues.length)
  // The layout effect supplies the new boxes. Do not render the old set
  // a second time just because the transport clock advanced.
  const targets = useMemo(
    () => withWords && <CueTargets ref={labels} s={s} />,
    [s, withWords, s.waiting, s.liveOn, locale],
  )
  const lastPlot = useRef<ReturnType<typeof drawPitch>>(undefined)
  // Keep the vertical scale independent of the moving horizontal viewport.
  // A live track survives loop restarts even when its frames array is reset.
  const scale = useMemo(() => {
    const tune = s.prefs.a4
    const fixed = fixedRange(s, tune)
    if (fixed) return fixed
    const initial = practiceRange(s, tune, showGuide, showVoice)
    return s.liveOn && showVoice ? new LivePitchRange(tune, initial) : (initial ?? openRange)
  }, [
    s.song,
    s.liveOn,
    s.song.guide?.frames,
    s.liveOn ? s.song.student : s.song.student?.frames,
    s.comparison?.frames,
    s.coach.run?.follow,
    s.prefs.a4,
    s.coach.book.pitchWindow,
    s.conditions?.speech,
    showGuide,
    showVoice,
  ])
  const events = pointer(s, left, right)
  // Cache only after a second paint with the same viewport. During capture
  // provisional points can be corrected in place, so always redraw them.
  const layer = useMemo<PitchCache>(
    () => ({}),
    [
      ...s.bounds,
      scale,
      showGuide,
      showVoice,
      ruler,
      locale,
      s.demo,
      s.mode,
      s.prefs.a4,
      s.song,
      s.song.guide?.frames,
      s.song.student?.frames,
      s.comparison?.frames,
      s.song.lyrics,
      withWords,
      s.notes,
      s.loop?.[0],
      s.loop?.[1],
      s.conditions?.speech,
      s.coach.book,
      s.coach.naming,
      s.coach.tempo,
    ],
  )
  const previous = useRef<PitchCache>(null)
  const ref = useCanvas(
    (el, refresh) => {
      const { ctx: c, w, h } = canvas2d(el)
      if (refresh) layer.saved = undefined
      const cache = !s.liveOn && !refresh && previous.current === layer ? layer : undefined
      previous.current = layer
      const range =
        scale instanceof LivePitchRange
          ? scale.read(s.song.student?.frames ?? [], s.time, reduceMotion.matches)
          : scale
      const plot = drawPitch(
        c,
        s,
        w,
        h,
        left,
        right,
        range,
        showGuide,
        showVoice,
        ruler,
        s.coach.planB,
        cache,
      )
      labels.current?.(plot?.boxes ?? [])
      lastPlot.current = plot
    },
    [layer, s.time, s.coach.planB, s.liveOn ? s.revision : null],
  )
  const tone = (e: PointerEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget,
      rect = el.getBoundingClientRect()
    if (e.clientX - rect.left > left) return events.onPointerDown(e)
    const plot = lastPlot.current
    if (!plot) return
    const {
      range: [lo, hi],
      pitchTop,
      cut,
    } = plot
    const y = ((e.clientY - rect.top) * el.clientHeight) / rect.height
    if (y < pitchTop || y >= cut) return
    const n = Math.ceil(hi - ((y - pitchTop) / (cut - pitchTop)) * (hi - lo + 1))
    if (n < lo || n > hi) return
    void playReference(s, n).catch(s.error)
  }
  return (
    <>
      <canvas
        aria-label={ui('음정과 볼륨 시간 그래프')}
        aria-description={
          showsDeviation(s, showGuide, showVoice)
            ? ui(
                '가운데 0 ct 선보다 위는 가이드보다 높고, 아래는 낮습니다. 화살표는 한 반음을 넘는 차이입니다.',
              )
            : undefined
        }
        ref={ref}
        {...events}
        onPointerDown={tone}
      />
      {targets}
    </>
  )
}

export function PitchGraph({ s }: { s: Studio }) {
  const showGuide = s.pitchGuide
  const controls = useMemo(() => <PitchControls s={s} />, [s, s.stateRevision, s.duration, locale])
  const view =
    s.coach.book.liveView === '건반'
      ? '건반'
      : s.song.sheet && s.coach.book.liveView !== '그래프'
        ? '악보'
        : '그래프'
  return (
    <section className="pitch" aria-label={ui('피치와 볼륨')}>
      {s.song.pulse ? <PulseBar s={s} /> : <Monitor s={s} showGuide={showGuide} />}
      {s.song.sheet && s.coach.book.liveView !== '그래프' && s.coach.book.liveView !== '건반' && (
        <Reading s={s} />
      )}
      {!s.song.pulse && s.coach.book.liveView === '건반' && <KeyMonitor s={s} />}
      {!s.song.pulse && (
        <div className="read-modes">
          {(['그래프', '건반', '악보'] as const).map((v) =>
            v === '악보' && !s.song.sheet ? null : (
              <button key={v} aria-pressed={v === view} onClick={() => s.coach.update({ liveView: v })}>
                {term(v)}
              </button>
            ),
          )}
        </div>
      )}
      {s.conditions?.speech && (
        <div className="speech-level">
          {(
            [
              ['Hz', s.student?.hz, s.conditions.speech.hz],
              ['dBFS', s.student?.level, s.conditions.speech.level],
            ] as const
          ).map(([label, v, range]) => (
            <span key={label} data-matched={v != null && inside(v, range)}>
              {range.join('~')} {label} ·{' '}
              {!s.student?.hz || v == null
                ? ui('대기')
                : inside(v, range)
                  ? ui('범위 안')
                  : v > range[1]
                    ? ui('위')
                    : ui('아래')}
            </span>
          ))}
        </div>
      )}
      <div className="plot" hidden={!!s.song.pulse && !s.liveOn && !s.current}>
        <PitchCanvas s={s} />
      </div>
      {(!s.song.pulse || s.liveOn || s.current) && controls}
    </section>
  )
}

function PitchControls({ s }: { s: Studio }) {
  const { pitchGuide: showGuide, pitchVoice: showVoice } = s
  return (
    <div className="chart-head row">
      <div className="legend row">
        <button
          aria-pressed={showGuide}
          disabled={!s.song.guide}
          onClick={() => {
            s.pitchGuide = !showGuide
            s.emit()
          }}
        >
          <i className="guide-key" />
          {ui('가이드')}
        </button>
        <button
          aria-pressed={showVoice}
          onClick={() => {
            s.pitchVoice = !showVoice
            s.emit()
          }}
          title={s.demo ? undefined : ui('가는 선은 실시간 추정값, 굵은 선은 보정된 음높이입니다.')}
        >
          <i className="voice-key" />
          {s.demo ? ui('예시 보컬') : ui('내 보컬')}
        </button>
        {s.comparison && (
          <button
            title={ui('이전 녹음 비교 해제')}
            onClick={() => {
              if (s.audition === 'reference') s.stop()
              s.comparison = undefined
              s.emit()
            }}
          >
            <i className="past-key" />
            {term(s.coach.comparisonName) || ui('이전 녹음')}
            <X />
          </button>
        )}
      </div>
      <button
        className="lens-toggle"
        aria-pressed={s.lensOpen}
        title={ui('한 음 확대경')}
        onClick={() => {
          s.lensOpen = !s.lensOpen
          s.emit()
        }}
      >
        <LocateFixed />
      </button>
      <Zoom s={s} />
    </div>
  )
}

function signed(n: number) {
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n) + ' ct'
}

export function Monitor({ s, showGuide = true }: { s: Studio; showGuide?: boolean }) {
  const f = s.frame,
    vocal = s.student
  const { target, nearest, delta } = pitchReading(vocal, s.song.guide?.frames, s.time, s.prefs.a4)
  const reference = !!s.song.guide
  const difference = reference ? delta : nearest
  const entry = s.coach.run?.follow?.gate
  const referenceNote = Math.round(midi(entry?.point.hz ?? (reference ? target : f)?.hz ?? 0, s.prefs.a4))
  const n = keyLabel(midi(f?.hz ?? 0, s.prefs.a4), s.coach.naming)
  const dB = f?.level ?? -120,
    alert = (f?.peak ?? -120) > -1
  const gesture = s.liveOn && s.song.student ? contour(s.song.student.frames.slice(-13)) : undefined
  const recent = useRef<{ at: number; name: string } | undefined>(undefined)
  useLayoutEffect(() => {
    if (gesture) recent.current = { at: s.time, name: gesture.name }
    else if (!s.liveOn) recent.current = undefined
  })
  const event = s.liveOn && recent.current && s.time - recent.current.at < 0.7 ? recent.current.name : ''
  const tone = fullLabel(f, s.shown, term)
  const hearingGuide = !vocal && !s.liveOn && reference
  const previous = at(s.comparison?.frames, s.time)
  const past = pitchReading(previous, s.song.guide?.frames, s.time, s.prefs.a4)
  const status = hearingGuide
    ? '가이드'
    : s.demo
      ? '예시 보컬'
      : s.mode === 'record'
        ? '녹음 중'
        : s.mode === 'listen'
          ? '모니터'
          : s.current
            ? '내 녹음'
            : '내 보컬'
  const pending = !s.demo && vocal?.hz && vocal.confidence == null
  const waiting =
    s.countIn > 0
      ? '준비 박자'
      : dB >= s.prefs.gate
        ? '피치 불명확'
        : hearingGuide
          ? '가이드 쉼'
          : s.liveOn || !s.hasAudio
            ? '입력 대기'
            : '음성 없음'
  return (
    <div className="monitor">
      <div className={'reading row' + (hearingGuide ? ' reference' : '')}>
        <div className="current-pitch">
          <small>
            {term(status)}
            {vocal?.hz && !s.demo ? (pending ? ' ' + ui('· 추정') : ' ' + ui('· 보정')) : ''}
          </small>
          <div className="note">{n}</div>
        </div>
        <div className="pitch-info">
          <button
            className="reference-tone"
            title={ui('기준음 듣기')}
            disabled={!Number.isFinite(referenceNote)}
            onClick={() => void playReference(s, referenceNote).catch(s.error)}
          >
            {format(
              entry ? '진입음 {}' : reference ? '목표 {}' : '가까운 음 {}',
              keyLabel(referenceNote, s.coach.naming),
            )}{' '}
            <Volume2 />
          </button>
          <strong className="cent">
            {entry ? (
              entry.ready ? (
                ui('음 기다림')
              ) : (
                ui('다시 시작')
              )
            ) : !f?.hz ? (
              term(waiting)
            ) : hearingGuide ? (
              ui('보컬 대기')
            ) : difference == null ? (
              reference && !target?.hz ? (
                ui('목표 없음')
              ) : (
                ui('판단 보류')
              )
            ) : (
              <>
                {difference !== 0 && (difference > 0 ? <ArrowUp /> : <ArrowDown />)}
                {Math.abs(difference)} ct{' '}
                {difference === 0 ? ui('일치') : difference > 0 ? ui('높음') : ui('낮음')}
              </>
            )}
          </strong>
          <span className="hz">
            {f?.hz ? (f.harmonic ? '≈' : '') + f.hz.toFixed(1) + ' Hz' : '— Hz'}
            {s.comparison && (
              <span className="past-delta">
                {ui('이전')} {past.delta == null ? '—' : signed(past.delta)}
              </span>
            )}
          </span>
        </div>
      </div>
      {reference && s.layout === 'spectrum' ? null : reference ? (
        showGuide ? (
          <LyricBar s={s} />
        ) : (
          <span className="muted-guide">{ui('가이드 숨김')}</span>
        )
      ) : (
        <div className="tuning" aria-label={ui('가까운 음과의 차이')}>
          <div className="row">
            <span>−50</span>
            <b>{nearest == null ? '— ct' : signed(nearest)}</b>
            <span>+50</span>
          </div>
          <div>{nearest != null && <i style={{ left: clamp(50 + nearest, 0, 100) + '%' }} />}</div>
        </div>
      )}
      <div className="voice-meta">
        <div className="meter">
          <div className="row spread">
            <span>
              <Volume2 />
              {ui('볼륨')}
            </span>
            <strong className={alert ? 'red' : ''}>
              {alert ? ui('입력 과다') + '　' : ''}
              {!f ? '—' : dB <= -100 ? '−∞' : dB.toFixed(1)} <small>dBFS</small>
            </strong>
          </div>
          <div className="segments" aria-hidden="true">
            {Array.from({ length: 38 }, (_, i) => (
              <i
                key={i}
                style={{
                  background:
                    i / 38 < (dB + 60) / 60
                      ? i < 30
                        ? voiceColor
                        : i < 35
                          ? '#f4b047'
                          : '#ff6b77'
                      : undefined,
                }}
              />
            ))}
          </div>
        </div>
        <div className="tech">
          <button title={ui('음색 분석 도움말')} onClick={() => s.open('help')}>
            <AudioLines />
            {ui('발성 테크닉')}
            <Info />
          </button>
          <b>
            {tone}
            {f?.hz && f.vibrato ? <small> {f.vibrato.toFixed(1)} Hz</small> : null}
            {event && <small> · {term(event)}</small>}
          </b>
          <p>{s.hasAudio ? describe(f, s.shown, term) : ui('모니터 또는 녹음으로 시작하세요.')}</p>
        </div>
      </div>
    </div>
  )
}
