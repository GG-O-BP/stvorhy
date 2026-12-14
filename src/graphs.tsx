import { useState, useRef, useLayoutEffect, type PointerEvent } from 'react'
import {
  ZoomIn,
  ZoomOut,
  Maximize,
  Minimize,
  AudioLines,
  Music2,
  Volume2,
  Info,
  Activity,
  X,
} from 'lucide-react'
import {
  clamp,
  midi,
  noteName,
  seconds,
  describe,
  fullLabel,
  type Frame,
  type Track,
  freq,
} from './audio/core.ts'
import type { Studio } from './studio'
import { drawLyrics, LyricBar } from './lyrics'
export const mint = '#099e88',
  purple = '#9081e9',
  orange = '#e59745'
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
  const start = useRef<{ x: number; t: number } | null>(null)
  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(),
      [a, b] = s.bounds
    return a + (b - a) * clamp((e.clientX - box.left - left) / (box.width - left - right), 0, 1)
  }
  return {
    onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => {
      if (s.liveOn) return
      e.currentTarget.setPointerCapture(e.pointerId)
      if (s.mode) s.stop()
      start.current = { x: e.clientX, t: pos(e) }
    },
    onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => {
      const p = start.current
      if (!p || Math.abs(e.clientX - p.x) < 6) return
      const t = pos(e)
      s.loop = [Math.min(p.t, t), Math.max(p.t, t)]
      s.activeLoop = false
      s.emit()
    },
    onPointerCancel: () => {
      start.current = null
    },
    onPointerUp: (e: PointerEvent<HTMLCanvasElement>) => {
      const p = start.current
      start.current = null
      if (!p) return
      const t = pos(e)
      if (Math.abs(e.clientX - p.x) < 6 || Math.abs(p.t - t) < 0.06) {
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
export function PitchGraph({ s }: { s: Studio }) {
  const [showGuide, g] = useState(true),
    [showVoice, v] = useState(true)
  const pitchRange = useRef<[number, number]>([57, 72])
  const left = 47,
    right = 18
  const events = pointer(s, left, right)
  const ref = useCanvas((el) => {
    const { ctx: c, w, h } = canvas2d(el)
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
    const min = pitches[Math.floor(0.02 * pitches.length)] ?? 59,
      max = pitches[Math.floor(0.98 * pitches.length)] ?? 70
    const middle = Math.round((min + max) / 2)
    const size = Math.max(14, Math.ceil(max - min) + 5)
    const low = Math.floor(middle - size / 2),
      high = low + size
    pitchRange.current = [low, high]
    const top = 9,
      bottom = h - 28,
      cut = h - Math.max(95, h * 0.265)
    const unit = (cut - top) / (high - low + 1)
    const y = (n: number) => cut - unit * (n - low + 0.5)
    const levelY = (n: number) => bottom - clamp((n + 60) / 60, 0, 1) * (bottom - cut - 10)
    c.font = '600 11px "Manrope Variable", sans-serif'
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    const focus = Math.round(midi(s.frame?.hz || 0, tune))
    for (let i = low; i <= high; i++) {
      const y0 = y(i),
        name = noteName(i)
      if (name.includes('♯')) {
        c.fillStyle = '#f7f8fb'
        c.fillRect(left, y0 - unit / 2, gw, unit)
      }
      if (i === focus) {
        c.fillStyle = '#e1f7f2'
        c.fillRect(left, y0 - unit / 2, gw, unit)
        c.fillStyle = mint
        c.beginPath()
        c.roundRect(4, y0 - Math.min(unit, 21) / 2, 35, Math.min(unit, 21), 5)
        c.fill()
      }
      if (
        i === focus ||
        unit > 13 ||
        (Math.abs(i - focus) * unit >= 11 &&
          (unit >= 10 ? !name.includes('♯') : i % Math.ceil(13 / unit) === 0))
      ) {
        c.fillStyle = i === focus ? 'white' : name.includes('♯') ? '#a1aab8' : '#627084'
        c.fillText(name, 21, y0)
      }
      line(c, left, y0 + unit / 2, w - right, y0 + unit / 2, '#e9edf2')
    }
    for (const level of [0, -20, -40, -60]) {
      const p = levelY(level)
      line(c, left, p, w - right, p, '#e9edf2')
      c.fillStyle = '#8390a1'
      c.fillText(String(level), 21, p)
    }
    const spacing =
      [0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300].find(
        (n) => (gw * n) / (end - start) > 48,
      ) ?? 600
    const tick = Math.ceil(start / spacing - 0.0001) * spacing
    for (let t = tick; t < end + 0.0001; t += spacing) {
      const xx = x(t)
      c.fillStyle = '#818da0'
      c.fillText(spacing < 1 ? seconds(t, true) : seconds(t), xx, bottom + 17)
      line(c, xx, top, xx, bottom, '#e8ebf1')
    }
    c.save()
    c.beginPath()
    c.rect(left, top, gw, bottom - top)
    c.clip()
    if (s.loop) {
      const a = x(s.loop[0]),
        b = x(s.loop[1])
      c.fillStyle = 'rgba(241,174,70,.11)'
      c.fillRect(a, top, b - a, bottom - top)
      for (const p of [a, b]) line(c, p, top, p, bottom, orange, 1.5)
    }
    for (const n of s.notes) {
      const p = x(n.t)
      line(c, p, top, p, bottom, '#edaa48')
      c.fillStyle = orange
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
        grad.addColorStop(0, color + '62')
        grad.addColorStop(1, color + '10')
        c.fillStyle = grad
        c.fill()
      } else {
        c.lineJoin = 'round'
        c.lineCap = 'round'
        c.strokeStyle = color
        c.lineWidth = width
        c.stroke()
      }
    }
    for (const [frames, color] of [
      [guide, purple],
      [past, orange],
      [voice, mint],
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
        if (j < guide.length && Math.round(midi(guide[j].hz, tune)) === Math.round(midi(f.hz, tune))) continue
        if (f.hz) {
          const xx = x(f.t),
            length = x(guide[j - 1].t) - xx
          if (length > 4) {
            const half = clamp(unit * 0.33, 2.5, 9)
            c.beginPath()
            c.roundRect(xx, y(Math.round(midi(f.hz, tune))) - half, length, 2 * half, 5)
            c.fillStyle = '#9182ed42'
            c.fill()
          }
        }
        first = j
      }
    }
    trace(guide, purple, 2.1)
    trace(past, orange, 2.3)
    // Join both ends of each provisional run to the neighboring confirmed points.
    // Corrections can arrive out of order while a slow model catches up.
    for (let first = 0; first < voice.length;) {
      const confirmed = s.demo || voice[first].confidence != null
      let next = first + 1
      while (next < voice.length && (s.demo || voice[next].confidence != null) === confirmed) next++
      if (confirmed) trace(voice.slice(first, next), mint, 3)
      else trace(voice.slice(Math.max(0, first - 1), next + 1), mint, 2)
      first = next
    }
    c.restore()
    if (px >= left && px <= w - right) {
      line(c, px, top, px, bottom, '#168c80', 1.5)
      c.fillStyle = '#168c80'
      c.beginPath()
      c.moveTo(px - 6, top)
      c.lineTo(px + 6, top)
      c.lineTo(px, top + 8)
      c.fill()
      const current = s.frame
      if (current?.hz) {
        c.fillStyle = mint
        c.strokeStyle = 'white'
        c.lineWidth = 2.5
        c.beginPath()
        c.arc(px, y(midi(current.hz, tune)), 6, 0, Math.PI * 2)
        c.fill()
        c.stroke()
      }
    }
    if (showGuide) drawLyrics(c, s, x, (hz) => y(midi(hz, tune)), top, cut)
    c.restore()
  })
  const tone = async (e: PointerEvent<HTMLCanvasElement>) => {
    const el = e.currentTarget,
      rect = el.getBoundingClientRect()
    if (e.clientX - rect.left > left) return events.onPointerDown(e)
    const [lo, hi] = pitchRange.current
    const h = rect.height,
      cut = h - Math.max(95, h * 0.265)
    const n = hi - Math.floor(((e.clientY - rect.top - 9) / (cut - 9)) * (hi - lo + 1))
    if (n < lo || n > hi) return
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
  return (
    <section className="panel pitch">
      <div className="chart-head row">
        <h2>
          <Activity />
          피치 &amp; 볼륨
        </h2>
        <div className="legend row">
          <button aria-pressed={showGuide} onClick={() => g(!showGuide)}>
            <i style={{ background: purple }} />
            가이드
          </button>
          <button
            aria-pressed={showVoice}
            onClick={() => v(!showVoice)}
            title={s.demo ? undefined : '가는 선은 실시간 추정값, 굵은 선은 보정된 음높이입니다.'}
          >
            <i style={{ background: mint }} />
            {s.demo ? '예시 보컬' : '내 보컬'}
          </button>
          {s.comparison && (
            <button
              onClick={() => {
                s.comparison = undefined
                s.emit()
              }}
            >
              <i style={{ background: orange }} />
              이전 녹음
              <X />
            </button>
          )}
        </div>
        <Zoom s={s} />
      </div>
      {showGuide && <LyricBar s={s} />}
      <div className="plot">
        <canvas aria-label="음정과 볼륨 시간 그래프" ref={ref} {...events} onPointerDown={tone} />
      </div>
    </section>
  )
}
function Tuner({ cents }: { cents: number }) {
  return (
    <svg className="dial" viewBox="0 0 258 82" aria-hidden="true">
      {Array.from({ length: 51 }, (_, i) => {
        const majors = i % 5 === 0
        return (
          <path
            key={i}
            d={'M129 8v' + (majors ? 13 : 7)}
            stroke={Math.abs(i - 25) < 7 ? mint : '#c9d0db'}
            strokeWidth={majors ? 2.6 : 1.65}
            strokeLinecap="round"
            transform={'rotate(' + (i - 25) * 2.24 + ' 129 137)'}
          />
        )
      })}
      {Number.isFinite(cents) && (
        <g transform={'rotate(' + clamp(cents * 1.12, -56, 56) + ' 129 137)'}>
          <path fill={mint} d="M124 3 Q129 -1 134 3L129 24Z" />
          <circle cx="129" cy="5" r="3" fill={mint} />
        </g>
      )}
      <g fill="#8994a5" fontSize="11" fontWeight="600">
        <text x="11" y="80">
          −50
        </text>
        <text x="224" y="80">
          +50
        </text>
      </g>
    </svg>
  )
}
export function Monitor({ s }: { s: Studio }) {
  const f = s.frame
  const n = midi(f?.hz ?? 0, s.prefs.a4)
  const cents = Math.round(100 * (n - Math.round(n)))
  const dB = f?.level ?? -120
  const alert = (f?.peak ?? -120) > -1
  return (
    <aside className="panel monitor">
      <div className="monitor-title row">
        <h2>
          <AudioLines />
          보컬 모니터
        </h2>
        <span className={'status ' + (s.liveOn ? 'on' : '')}>
          {s.liveOn ? '실시간' : s.current ? '녹음' : s.demo ? '예시' : s.student ? '내 보컬' : '가이드'}
        </span>
      </div>
      <div className="gauge">
        <Tuner cents={cents} />
        <div className="note">{noteName(n)}</div>
        <div className="hz">
          {f?.hz
            ? (f.harmonic ? '≈' : '') + f.hz.toFixed(1) + ' Hz'
            : dB >= s.prefs.gate
              ? '피치 불명확'
              : '입력 대기'}
          <span className="cent">
            {Number.isFinite(cents) ? (cents > 0 ? '+' : '') + cents + ' ct' : '— ct'}
          </span>
        </div>
      </div>
      <div className="meter">
        <div className="row spread">
          <h3>
            <Volume2 />
            볼륨
          </h3>
          <strong className={alert ? 'red' : ''}>
            {dB <= -100 ? '−∞' : dB.toFixed(1)} <small>dBFS</small>
          </strong>
        </div>
        <div className="segments">
          {Array.from({ length: 38 }, (_, i) => (
            <i
              key={i}
              style={{
                background:
                  i / 38 < (dB + 60) / 60 ? (i < 30 ? mint : i < 35 ? '#f4b047' : '#f2636b') : '#e7ebf0',
              }}
            />
          ))}
        </div>
        <div className="scale row spread">
          <span>−60</span>
          <span>−40</span>
          <span>−20</span>
          <span>0</span>
        </div>
      </div>
      <div className="tech">
        <div className="row spread">
          <h3>
            <Music2 />
            발성 테크닉
          </h3>
          <button title="음색 분석 도움말" onClick={() => s.open('help')}>
            <Info />
          </button>
        </div>
        <div className="row tech-line">
          <span>{fullLabel(f, s.shown)}</span>
          {f?.vibrato && <small>{f.vibrato.toFixed(1)} Hz</small>}
          {alert && <b className="red">입력 과다</b>}
        </div>
        <p>{describe(f, s.shown)}</p>
      </div>
    </aside>
  )
}
