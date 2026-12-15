import { contour, inside } from './coach/acoustics.ts'
import { PulseBar } from './coach/Pulse.tsx'
import { Reading, KeyMonitor } from './coach/Sight.tsx'
import { keyLabel } from './coach/keys.ts'
import { useState, useRef, useLayoutEffect, type PointerEvent } from 'react'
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
import { at, clamp, midi, describe, fullLabel, freq } from './audio/core.ts'
import type { Studio } from './studio'
import { LyricBar } from './lyrics'
import { drawPitch, plotSize, voiceColor } from './charts/pitch.ts'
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
export function useCanvas(draw: (el: HTMLCanvasElement) => void) {
  const ref = useRef<HTMLCanvasElement>(null),
    latest = useRef(draw)
  useLayoutEffect(() => {
    latest.current = draw
    if (ref.current) draw(ref.current)
  })
  useLayoutEffect(() => {
    const el = ref.current!,
      observer = new ResizeObserver(() => latest.current(el))
    observer.observe(el)
    return () => observer.disconnect()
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
      if (!e.isPrimary || s.liveOn || s.waiting) return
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
        title="축소"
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
        title="확대"
        disabled={s.zoom < 0.2}
        onClick={() => {
          s.zoom /= 1.55
          s.viewStart = undefined
          s.emit()
        }}
      >
        <ZoomIn />
      </button>
      <span className="vline" />
      <button
        title="집중 화면"
        aria-pressed={s.focus}
        onClick={() => {
          s.focus = !s.focus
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

export function PitchGraph({ s }: { s: Studio }) {
  const [showGuide, g] = useState(true),
    [showVoice, v] = useState(true)
  const view =
    s.coach.book.liveView === '건반'
      ? '건반'
      : s.song.sheet && s.coach.book.liveView !== '그래프'
        ? '악보'
        : '그래프'
  const pitchRange = useRef<[number, number]>([57, 72])
  const left = 43,
    right = 20
  const events = pointer(s, left, right)
  const ref = useCanvas((el) => {
    const { ctx: c, w, h } = canvas2d(el)
    const range = drawPitch(c, s, w, h, left, right, showGuide, showVoice)
    if (range) pitchRange.current = range
  })
  const tone = (e: PointerEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget,
      rect = el.getBoundingClientRect()
    if (e.clientX - rect.left > left) return events.onPointerDown(e)
    const [lo, hi] = pitchRange.current
    const { top, cut } = plotSize(rect.height)
    const n = hi - Math.floor(((e.clientY - rect.top - top) / (cut - top)) * (hi - lo + 1))
    if (n < lo || n > hi) return
    void playReference(s, n).catch(s.error)
  }
  return (
    <section className="pitch" aria-label="피치와 볼륨">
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
                {v}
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
                ? '대기'
                : inside(v, range)
                  ? '범위 안'
                  : v > range[1]
                    ? '위'
                    : '아래'}
            </span>
          ))}
        </div>
      )}
      <div className="plot" hidden={!!s.song.pulse && !s.liveOn && !s.current}>
        <canvas aria-label="음정과 볼륨 시간 그래프" ref={ref} {...events} onPointerDown={tone} />
      </div>
      {(!s.song.pulse || s.liveOn || s.current) && (
        <div className="chart-head row">
          <div className="legend row">
            <button aria-pressed={showGuide} disabled={!s.song.guide} onClick={() => g(!showGuide)}>
              <i className="guide-key" />
              가이드
            </button>
            <button
              aria-pressed={showVoice}
              onClick={() => v(!showVoice)}
              title={s.demo ? undefined : '가는 선은 실시간 추정값, 굵은 선은 보정된 음높이입니다.'}
            >
              <i className="voice-key" />
              {s.demo ? '예시 보컬' : '내 보컬'}
            </button>
            {s.comparison && (
              <button
                title="이전 녹음 비교 해제"
                onClick={() => {
                  if (s.audition === 'reference') s.stop()
                  s.comparison = undefined
                  s.emit()
                }}
              >
                <i className="past-key" />
                {s.coach.comparisonName || '이전 녹음'}
                <X />
              </button>
            )}
          </div>
          <button
            className="lens-toggle"
            aria-pressed={s.lensOpen}
            title="한 음 확대경"
            onClick={() => {
              s.lensOpen = !s.lensOpen
              s.emit()
            }}
          >
            <LocateFixed />
          </button>
          <Zoom s={s} />
        </div>
      )}
    </section>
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
            ? '녹음'
            : '내 보컬'
  const pending = !s.demo && vocal?.hz && vocal.confidence == null
  const waiting =
    s.countIn > 0
      ? '준비 박자'
      : dB >= s.prefs.gate
        ? '피치 불명확'
        : hearingGuide
          ? '가이드 쉼'
          : s.liveOn
            ? '입력 대기'
            : '음성 없음'
  return (
    <div className="monitor">
      <div className={'reading row' + (hearingGuide ? ' reference' : '')}>
        <div className="current-pitch">
          <small>
            {status}
            {vocal?.hz && !s.demo ? (pending ? ' · 추정' : ' · 보정') : ''}
          </small>
          <div className="note">{n}</div>
        </div>
        <div className="pitch-info">
          <button
            className="reference-tone"
            title="기준음 듣기"
            disabled={!Number.isFinite(referenceNote)}
            onClick={() => void playReference(s, referenceNote).catch(s.error)}
          >
            {entry ? '진입음 ' : reference ? '목표 ' : '가까운 음 '}
            {keyLabel(referenceNote, s.coach.naming)} <Volume2 />
          </button>
          <strong className="cent">
            {entry ? (
              entry.ready ? (
                '음 기다림'
              ) : (
                '다시 시작'
              )
            ) : !f?.hz ? (
              waiting
            ) : hearingGuide ? (
              '보컬 대기'
            ) : difference == null ? (
              reference && !target?.hz ? (
                '목표 없음'
              ) : (
                '판단 보류'
              )
            ) : (
              <>
                {difference !== 0 && (difference > 0 ? <ArrowUp /> : <ArrowDown />)}
                {Math.abs(difference)} ct {difference === 0 ? '일치' : difference > 0 ? '높음' : '낮음'}
              </>
            )}
          </strong>
          <span className="hz">
            {f?.hz ? (f.harmonic ? '≈' : '') + f.hz.toFixed(1) + ' Hz' : '— Hz'}
            {s.comparison && (
              <span className="past-delta">이전 {past.delta == null ? '—' : signed(past.delta)}</span>
            )}
          </span>
        </div>
      </div>
      {reference ? (
        showGuide ? (
          <LyricBar s={s} />
        ) : (
          <span className="muted-guide">가이드 숨김</span>
        )
      ) : (
        <div className="tuning" aria-label="가까운 음과의 차이">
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
              볼륨
            </span>
            <strong className={alert ? 'red' : ''}>
              {alert ? '입력 과다　' : ''}
              {dB <= -100 ? '−∞' : dB.toFixed(1)} <small>dBFS</small>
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
          <button title="음색 분석 도움말" onClick={() => s.open('help')}>
            <AudioLines />
            발성 테크닉
            <Info />
          </button>
          <b>
            {event || fullLabel(f, s.shown)} {f?.vibrato && <small>{f.vibrato.toFixed(1)} Hz</small>}
          </b>
          <p>{describe(f, s.shown)}</p>
        </div>
      </div>
    </div>
  )
}
