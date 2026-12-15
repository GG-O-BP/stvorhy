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
import { at, clamp, midi, seconds, describe, fullLabel, type Frame, type Track, freq } from './audio/core.ts'
import type { Studio } from './studio'
import { drawLyrics, LyricBar } from './lyrics'
import { pitchReading } from './phrase'
export const voiceColor = '#c3ff72',
  guideColor = '#b1bfff',
  priorColor = '#ffad78'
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
function line(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  x2: number,
  y2: number,
  color: string,
  width = 1,
) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.stroke()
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
function dataIn(track: Track | undefined, start: number, end: number) {
  if (!track) return []
  const data = track.frames
  let lo = 0,
    hi = data.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (data[mid].t < start) lo = mid + 1
    else hi = mid
  }
  const begin = Math.max(0, lo - 1)
  while (lo < data.length && data[lo].t <= end) lo++
  return data.slice(begin, lo + 1)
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
// Pointer hit testing and the chart share exactly the same vertical scale.
function plotSize(h: number) {
  const bottom = h - 24
  return { top: 11, bottom, cut: bottom - clamp(0.18 * h, 34, 96) }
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
    if (w <= left + right || h < 100) return
    const [start, end] = s.bounds
    const gw = w - left - right
    const x = (t: number) => left + ((t - start) * gw) / (end - start)
    const px = x(s.time)
    const guide = showGuide ? dataIn(s.song.guide, start, end) : [],
      voice = showVoice ? dataIn(s.song.student, start, end) : [],
      past = dataIn(s.comparison, start, end)
    const tune = s.prefs.a4
    const pitches = [...guide, ...voice, ...past]
      .filter((f) => f.hz > 0)
      .map((f) => midi(f.hz, tune))
      .sort((a, b) => a - b)
    const focus = Math.round(midi(s.frame?.hz || 0, tune))
    const min = Math.min(
        pitches[Math.floor(0.02 * pitches.length)] ?? 59,
        Number.isFinite(focus) ? focus : Infinity,
      ),
      max = Math.max(pitches[Math.floor(0.98 * pitches.length)] ?? 70, focus)
    const middle = Math.round((min + max) / 2)
    const size = Math.max(9, Math.ceil(max - min) + 3)
    const speech = s.conditions?.speech
    const fixed = speech
      ? [Math.floor(midi(speech.hz[0], tune)) - 4, Math.ceil(midi(speech.hz[1], tune)) + 4]
      : s.coach.book.pitchWindow
    const low = fixed?.[0] ?? Math.floor(middle - size / 2),
      high = fixed?.[1] ?? low + size
    pitchRange.current = [low, high]
    const { top, bottom, cut } = plotSize(h)
    const unit = (cut - top) / (high - low + 1)
    const y = (n: number) => cut - unit * (n - low + 0.5)
    const levelY = (n: number) => bottom - clamp((n + 60) / 60, 0, 1) * (bottom - cut - 10)
    c.font = '600 11px "Manrope Variable", sans-serif'
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    const ink = s.student ? voiceColor : guideColor
    const labelStep = Math.max(1, Math.ceil(15 / unit))
    for (let i = low; i <= high; i++) {
      const y0 = y(i),
        name = keyLabel(i, s.coach.naming)
      if (i === focus) {
        c.fillStyle = ink + '09'
        c.fillRect(left, y0 - unit / 2, gw, unit)
        c.fillStyle = ink
        c.beginPath()
        c.rect(1, y0 - 9, 35, 18)
        c.fill()
      }
      if (i === focus || (Math.abs(i - focus) * unit >= 15 && i % labelStep === 0)) {
        c.fillStyle = i === focus ? '#111925' : name.includes('♯') ? '#9eabbd' : '#d5ddea'
        c.fillText(name, 18, y0)
      }
      if (name.startsWith('C') && !name.includes('♯')) line(c, left, y0, w - right, y0, '#c5dae43a')
      else line(c, left, y0, w - right, y0, i === focus ? ink + '40' : '#ffffff11')
      c.fillStyle = name.includes('♯') ? '#637279' : '#a8b1b3'
      c.fillRect(left - (name.includes('♯') ? 5 : 9), y0 - 0.5, name.includes('♯') ? 5 : 9, 1)
    }
    for (const level of bottom - cut >= 60 ? [0, -20, -40, -60] : [0, -60]) {
      const p = levelY(level)
      line(c, left, p, w - right, p, '#ffffff1a')
      c.fillStyle = '#b6c1d3'
      c.fillText(String(level), 18, p)
    }
    c.fillText('dB', 12, bottom + 15)
    const timeWidth = (precise: boolean) =>
      c.measureText(seconds(Math.max(0, end), precise).replace(/[0-9]/g, '8')).width
    const preciseWidth = timeWidth(true),
      secondWidth = timeWidth(false)
    const spacing =
      [0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300].find(
        (n) => (gw * n) / (end - start) >= 13 + (n < 1 ? preciseWidth : secondWidth),
      ) ?? 600
    const tick = Math.ceil(start / spacing - 0.0001) * spacing
    let textEnd = 23
    for (let t = tick; t < end + 0.0001; t += spacing) {
      const xx = x(t)
      c.fillStyle = '#bbc6d5'
      const text = seconds(t, spacing < 1),
        half = c.measureText(text).width / 2
      const center = clamp(xx, 32 + half, w - half - 3)
      if (center - half >= textEnd + 8) {
        c.fillText(text, center, bottom + 15)
        textEnd = center + half
      }
      c.setLineDash([2, 4])
      line(c, xx, top, xx, bottom, '#ffffff29')
      c.setLineDash([])
    }
    c.save()
    c.beginPath()
    c.rect(left, top, gw, bottom - top)
    c.clip()
    if (speech) {
      c.fillStyle = '#81e5ce24'
      for (const [y1, y2] of [
        [y(midi(speech.hz[1], tune)), y(midi(speech.hz[0], tune))],
        [levelY(speech.level[1]), levelY(speech.level[0])],
      ]) {
        c.fillRect(left, y1, gw, y2 - y1)
        for (const h of [y1, y2]) line(c, left, h, left + gw, h, '#81e5ce8f')
      }
    }
    // Saved boundaries are in source time, so they follow the guide through tempo changes.
    for (const mark of s.coach.book.holds)
      if (mark.source === s.song.uid) {
        const xx = x(mark.t / s.coach.tempo)
        line(c, xx, top, xx, bottom, '#ffd48790')
        c.fillStyle = '#ffd487'
        c.fillRect(xx - 4, top, 3, 10)
        c.fillRect(xx + 1, top, 3, 10)
      }
    let occupied = left
    for (const section of s.coach.book.sections
      .filter((u) => u.source === s.song.uid)
      .sort((a, b) => a.range[0] * a.tempo - b.range[0] * b.tempo)) {
      const xx = x((section.range[0] * section.tempo) / s.coach.tempo)
      if (xx < left || xx > w - right) continue
      line(c, xx, top, xx, bottom, '#edb27777')
      if (xx >= occupied) {
        c.fillStyle = '#f7c18c'
        c.textAlign = 'left'
        c.fillText(section.label, xx + 5, top + 9, 110)
        c.textAlign = 'center'
        occupied = xx + Math.min(c.measureText(section.label).width, 110) + 14
      }
    }
    if (s.loop) {
      const a = x(s.loop[0]),
        b = x(s.loop[1])
      c.fillStyle = '#b2bdff1a'
      c.fillRect(a, top, b - a, bottom - top)
      for (const p of [a, b]) line(c, p, top, p, bottom, priorColor, 1.5)
    }
    for (const n of s.notes) {
      const p = x(n.t)
      line(c, p, top, p, bottom, '#edaa48')
      c.fillStyle = priorColor
      c.fillRect(p, top, 8, 7)
    }
    function trace(frames: Frame[], color: string, width: number, level = false, fill = false) {
      if (frames.length === 0) return
      c.beginPath()
      let last: Frame | undefined
      if (fill) c.moveTo(x(frames[0].t), bottom)
      for (const f of frames) {
        if (!level && !f.hz) {
          last = undefined
          continue
        }
        const xx = x(f.t),
          yy = level ? levelY(f.level) : y(midi(f.hz, tune))
        if (!fill && (!last || f.t - last.t > 0.09 || (!level && Math.abs(midi(last.hz) - midi(f.hz)) > 5)))
          c.moveTo(xx, yy)
        // A single voiced frame between gaps still needs a round dot.
        c.lineTo(xx, yy)
        last = f
      }
      if (fill) {
        c.lineTo(x(frames.at(-1)!.t), bottom)
        c.closePath()
        const grad = c.createLinearGradient(0, cut, 0, bottom)
        grad.addColorStop(0, color + '75')
        grad.addColorStop(1, color + '10')
        c.fillStyle = grad
        c.fill()
      } else {
        c.lineJoin = 'round'
        c.lineCap = 'round'
        c.strokeStyle = color
        c.lineWidth = width
        if (color === priorColor) c.setLineDash([3, 5])
        c.stroke()
        c.setLineDash([])
      }
    }
    for (const [frames, color] of [
      [guide, guideColor],
      [past, priorColor],
      [voice, voiceColor],
    ] as const) {
      trace(frames, color, 1, true, true)
      trace(frames, color, 1.55, true)
    }
    c.save()
    c.beginPath()
    c.rect(left, top, gw, cut - top)
    c.clip()
    if (guide.length) {
      let first = 0
      for (let j = 1; j <= guide.length; j++) {
        const f = guide[first]
        if (
          j < guide.length &&
          guide[j].t - guide[j - 1].t <= 0.09 &&
          Math.round(midi(guide[j].hz, tune)) === Math.round(midi(f.hz, tune))
        )
          continue
        if (f.hz) {
          const xx = x(f.t),
            length = x(guide[j - 1].t) - xx
          if (length > 4) {
            const mid = y(Math.round(midi(f.hz, tune)))
            const half = clamp(unit * 0.35, 2, 12)
            c.fillStyle = px >= xx && px <= xx + length ? '#aebdff55' : '#aebdff25'
            c.fillRect(xx, mid - half, length, 2 * half)
            c.fillStyle = guideColor
            c.fillRect(xx, mid - half, 1.3, half * 2)
            const placed = xx + length * 0.5
            const actual = at(voice, f.t + (guide[j - 1].t - f.t) * 0.5)
            if (
              !s.song.lyrics &&
              length >= 34 &&
              unit >= 18 &&
              mid > top + 25 &&
              (!actual?.hz || Math.abs(y(midi(actual.hz, tune)) - (mid - half - 9)) > 10)
            ) {
              c.font = '600 11px "Manrope Variable", sans-serif'
              c.textAlign = 'center'
              c.fillStyle = '#bac9e3'
              c.fillText(keyLabel(midi(f.hz, tune), s.coach.naming), placed, mid - half - 8)
              c.textAlign = 'center'
            }
          }
        }
        first = j
      }
    }
    // A fine comb joins synchronized measurements to their reference. Its length is pitch error.
    let lastX = -Infinity
    if (showGuide)
      for (const f of voice) {
        const xx = x(f.t)
        if (xx - lastX < 3.6 || !f.hz || f.harmonic || (f.confidence ?? 1) < 0.5) continue
        const g = at(guide, f.t)
        if (!g?.hz || g.harmonic || (g.confidence ?? 1) < 0.5 || Math.abs(g.t - f.t) > 0.011) continue
        const from = y(midi(g.hz, tune)),
          to = y(midi(f.hz, tune))
        if (Math.abs(to - from) > 2 && Math.abs(to - from) < unit * 5)
          line(c, xx, from, xx, to, '#d5fca865', 1)
        lastX = xx
      }
    trace(guide, guideColor, 1.55)
    trace(past, priorColor, 2.3)
    // Join both ends of each provisional run to the neighboring confirmed points.
    // Corrections can arrive out of order while a slow model catches up.
    for (let first = 0; first < voice.length;) {
      const confirmed = s.demo || voice[first].confidence != null
      let next = first + 1
      while (next < voice.length && (s.demo || voice[next].confidence != null) === confirmed) next++
      if (confirmed) trace(voice.slice(first, next), voiceColor, 3)
      else trace(voice.slice(Math.max(0, first - 1), next + 1), voiceColor, 2)
      first = next
    }
    c.restore()
    if (px >= left && px <= w - right) {
      line(c, px, top, px, bottom, '#f6fcffce', 1.4)
      c.fillStyle = '#f6fcff'
      c.beginPath()
      c.moveTo(px - 6, top)
      c.lineTo(px + 6, top)
      c.lineTo(px, top + 8)
      c.fill()
      const current = s.student ? (showVoice ? s.student : undefined) : showGuide ? s.frame : undefined
      if (current?.hz) {
        c.fillStyle = ink
        c.strokeStyle = '#121c2d'
        c.lineWidth = 2.5
        c.beginPath()
        c.arc(s.liveOn ? x(current.t) : px, y(midi(current.hz, tune)), 6, 0, Math.PI * 2)
        c.fill()
        c.stroke()
      }
    }
    if (showGuide) drawLyrics(c, s, x, (hz) => y(midi(hz, tune)), top, cut, true)
    c.restore()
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
