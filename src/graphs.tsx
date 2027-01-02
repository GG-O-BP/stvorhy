import { listenHere, signal } from './lessonAudio.ts'
import { Instrument } from './PracticeField.tsx'
import { tr as trainerText } from './coach/tools/catalog.ts'
import { PitchTools, BandHandle, visibleBands, useCompactPitch } from './PitchTools.tsx'
import { PitchVideo } from './PitchVideo.tsx'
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
  type ReactNode,
  type DependencyList,
  type PointerEvent,
} from 'react'
import {
  Ear,
  Undo2,
  Piano,
  ChartSpline,
  Music4,
  LocateFixed,
  ZoomIn,
  ZoomOut,
  Maximize,
  Minimize,
  ArrowUp,
  ArrowDown,
  Volume2,
  TriangleAlert,
  Info,
  AudioLines,
  Drum,
  X,
} from 'lucide-react'
import { at, clamp, midi, describe, fullLabel, freq, seconds } from './audio/core.ts'
import type { Studio } from './studio'
import { LyricBar } from './lyrics'
import { drawPitch, pairedLevels, showsDeviation, voiceColor, type PitchCache } from './charts/pitch.ts'
import { adjustRange, fixedRange, LivePitchRange, openRange, practiceRange } from './charts/pitchRange.ts'
import type { CueBox, CueCache } from './charts/cues.ts'
import { currentCue, firstGuideNote, pitchReading } from './phrase'
// The observer measures after layout. Avoid forcing a layout for each chart
// on every transport tick, while still sizing the initial paint synchronously.
const sizes = new WeakMap<HTMLCanvasElement, { w: number; h: number }>()
function measureCanvas(el: HTMLCanvasElement) {
  const size = { w: el.clientWidth, h: el.clientHeight }
  sizes.set(el, size)
  return size
}
export function canvas2d(el: HTMLCanvasElement) {
  const { w, h } = sizes.get(el) ?? measureCanvas(el)
  const dpr = Math.min(devicePixelRatio, 2)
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
      const { w, h } = measureCanvas(el)
      const dpr = Math.min(devicePixelRatio, 2)
      if (
        dpr < 1 ||
        el.width !== Math.round(w * dpr) ||
        el.height !== Math.round(h * dpr) ||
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
      sizes.delete(el)
      document.fonts.removeEventListener('loadingdone', redraw)
    }
  }, [])
  return ref
}
type Plot = ReturnType<typeof drawPitch>
type ChartEvent = PointerEvent<HTMLCanvasElement>

// Delay horizontal actions until the gesture is unambiguous. In particular a
// second finger must never seek, audition a key or commit a loop.
export function pointer(s: Studio, left: number, right: number, pitch?: { current: Plot }) {
  const fingers = useRef(new Map<number, number>()).current
  const start = useRef<{
    x: number
    y: number
    t: number
    loop: Studio['loop']
    active: boolean
    axis: 'pending' | 'time' | 'pan' | 'pinch'
    plot: Plot
    distance: number
  } | null>(null)
  const pos = (e: ChartEvent) => {
    const box = e.currentTarget.getBoundingClientRect(),
      [a, b] = s.bounds
    return a + (b - a) * clamp((e.clientX - box.left - left) / (box.width - left - right), 0, 1)
  }
  const cancel = (p = start.current) => {
    if (p?.axis === 'time' && !s.liveOn) {
      s.loop = p.loop
      s.activeLoop = p.active
      s.emit()
    }
  }
  const canScale = pitch && !s.conditions?.speech
  function down(e: ChartEvent) {
    if (!e.isPrimary && (!canScale || !start.current || fingers.size !== 1)) return
    const plot = pitch?.current
    if (!plot && (!s.hasAudio || s.liveOn || s.waiting)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.isPrimary) fingers.clear()
    fingers.set(e.pointerId, e.clientY)
    if (fingers.size === 2) {
      cancel()
      const p = start.current!
      const [a, b] = fingers.values()
      p.axis = 'pinch'
      p.plot = plot
      p.distance = Math.max(24, Math.abs(a - b))
      p.y = (a + b) / 2
      return
    }
    start.current = {
      x: e.clientX,
      y: e.clientY,
      t: pos(e),
      axis: 'pending',
      plot,
      distance: 0,
      loop: s.loop,
      active: s.activeLoop,
    }
  }
  function move(e: ChartEvent) {
    const p = start.current
    if (!p || !fingers.has(e.pointerId)) return
    fingers.set(e.pointerId, e.clientY)
    const box = e.currentTarget.getBoundingClientRect()
    const dx = Math.abs(e.clientX - p.x),
      dy = Math.abs(e.clientY - p.y)
    if (p.axis === 'pending') {
      if (canScale && dy > dx && dy >= 7) p.axis = 'pan'
      else if (dx >= 6 && (!pitch || p.x > box.left + left) && s.hasAudio && !s.liveOn && !s.waiting) {
        p.axis = 'time'
        if (s.mode) s.stop()
      } else return
    }
    if (p.axis === 'time') {
      if (s.liveOn || s.waiting) return
      const t = pos(e)
      s.loop = [Math.min(p.t, t), Math.max(p.t, t)]
      s.activeLoop = false
      s.emit()
      return
    }
    if (!p.plot) return
    const { pitchTop, cut, range } = p.plot
    const [a, b] = fingers.values()
    const y = p.axis === 'pinch' ? (a + b) / 2 : a
    const factor = p.axis === 'pinch' ? p.distance / Math.max(24, Math.abs(a - b)) : 1
    const fraction = (v: number) => (v - box.top - pitchTop) / (cut - pitchTop)
    const next = adjustRange(range, (range[1] - range[0] + 1) * factor - 1, fraction(p.y), fraction(y))
    if (next[0] !== s.displayedRange[0] || next[1] !== s.displayedRange[1]) {
      s.pitchViewport = next
      s.emit()
    }
  }
  function finish(e: ChartEvent, aborted = false) {
    if (!fingers.delete(e.pointerId)) return
    const p = start.current
    start.current = null
    if (!p || p.axis === 'pinch' || p.axis === 'pan') return
    if (aborted) {
      cancel(p)
      return
    }
    const box = e.currentTarget.getBoundingClientRect()
    if (p.plot && p.x <= box.left + left) {
      const {
        range: [lo, hi],
        pitchTop,
        cut,
      } = p.plot
      const y = e.clientY - box.top
      if (y < pitchTop || y >= cut) return
      const n = Math.ceil(hi - ((y - pitchTop) / (cut - pitchTop)) * (hi - lo + 1))
      if (n >= lo && n <= hi) void playReference(s, n).catch(s.error)
      return
    }
    if (s.liveOn || s.waiting || !s.hasAudio) return
    const t = pos(e)
    if (p.axis === 'pending' || Math.abs(e.clientX - p.x) < 6 || Math.abs(p.t - t) < 0.06) {
      s.loop = p.loop
      s.activeLoop = p.active
      if (s.mode) s.stop()
      else if (
        p.axis === 'pending' &&
        p.plot &&
        s.layout === 'pitch' &&
        s.pitchVoice &&
        !s.conditions?.mixed
      ) {
        const frame = at(s.song.student?.frames, t)
        const {
          cut,
          pitchTop,
          range: [lo, hi],
        } = p.plot
        const yy = e.clientY - box.top
        if (frame && signal(frame) && Math.abs(frame.t - t) <= 0.025 && yy >= pitchTop && yy <= cut) {
          const unit = (cut - pitchTop) / (hi - lo + 1)
          const centre = cut - unit * (midi(frame.hz, s.prefs.a4) - lo + 0.5)
          if (
            Math.abs(centre - yy) <= Math.min(12, Math.max(5, unit * 0.52)) &&
            listenHere(s, t, s.song.student)
          )
            return
        }
      }
      s.seek(t)
    } else s.setLoop([Math.min(t, p.t), Math.max(t, p.t)])
  }
  return {
    onPointerDown: down,
    onPointerMove: move,
    onPointerUp: (e: ChartEvent) => finish(e),
    onPointerCancel: (e: ChartEvent) => finish(e, true),
    onLostPointerCapture: (e: ChartEvent) => finish(e, true),
  }
}
export function Expand({ s }: { s: Studio }) {
  return (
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
  )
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
      <Expand s={s} />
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
          title={
            cue.text +
            ' · ' +
            seconds(cue.t, true) +
            ' ' +
            (!s.mode && !s.coach.run && s.song.guide
              ? trainerText('가이드 듣기', 'Hear guide', 'ガイドを聴く')
              : ui('이동'))
          }
          style={{ left: x - half, top: y - 12, width: half * 2 }}
          onClick={() => {
            if (!listenHere(s, cue.t, s.pitchTarget)) s.seek(cue.t)
          }}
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
function levelHint() {
  return trainerText(
    '피치선에서 가이드와 내 보컬의 음정과 상대적인 강약 차이를 비교합니다.',
    'The pitch lines compare your pitch and relative dynamics with the guide.',
    'ピッチ曲線上でガイドと自分の歌声の音程や相対的な強弱の差を比べられます。',
  )
}

export function PitchCanvas({
  s,
  ruler = true,
  paper = false,
}: {
  s: Studio
  ruler?: boolean
  paper?: boolean
}) {
  const showGuide = (s.layout !== 'pitch' && !s.song.duet) || s.pitchGuide
  const showVoice = s.layout !== 'pitch' || s.pitchVoice
  const video = s.showVideo && s.song.guide && !s.conditions?.speech && s.sourceVideo
  const labels = useRef<((boxes: CueBox[]) => void) | null>(null)
  const withWords = !!(showGuide && s.showLyrics && s.song.lyrics?.cues.length)
  // The layout effect supplies the new boxes. Do not render the old set
  // a second time just because the transport clock advanced.
  const targets = useMemo(
    () => withWords && <CueTargets ref={labels} s={s} />,
    [s, withWords, s.waiting, s.liveOn, locale],
  )
  const lastPlot = useRef<Plot>(undefined)
  const [metrics, setMetrics] = useState<{
    cut: number
    levelTop: number
    bottom: number
    maxLevel: number
    maxDeviation: number
    h: number
  }>()
  const small = useCompactPitch()
  const full = s.pitchViewport === 'full' && !s.conditions?.speech
  // Keep the vertical scale independent of the moving horizontal viewport.
  // A live track survives loop restarts even when its frames array is reset.
  const scale = useMemo(() => {
    const tune = s.prefs.a4
    const fixed = fixedRange(s, tune)
    if (fixed && !full) return fixed
    const initial = practiceRange(s, tune, showGuide, showVoice)
    return s.liveOn && showVoice ? new LivePitchRange(tune, initial) : (initial ?? openRange)
  }, [
    full,
    s.song,
    s.liveOn,
    s.pitchTarget?.frames,
    s.song.duet?.frames,
    s.pitchSolo,
    s.liveOn ? s.song.student : s.song.student?.frames,
    s.comparison?.frames,
    s.coach.run?.follow,
    s.prefs.a4,
    s.coach.book.pitchWindow,
    s.conditions?.speech,
    showGuide,
    showVoice,
  ])
  const events = pointer(s, left, right, lastPlot)
  // Cache only after a second paint with the same viewport. During capture
  // provisional points can be corrected in place, so always redraw them.
  const layer = useMemo<PitchCache>(
    () => ({}),
    [
      ...s.bounds,
      scale,
      small,
      s.pitchViewport,
      s.pitchVolume,
      s.pitchInk,
      s.pitchDeviation,
      s.bandFractions,
      showGuide,
      showVoice,
      ruler,
      paper,
      !!video,
      locale,
      s.demo,
      s.mode,
      s.prefs.a4,
      s.song,
      s.pitchTarget?.frames,
      s.song.duet?.frames,
      s.pitchSolo,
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
  // Lyric rows stay fixed as the time window scrolls past them.
  const cueCache = useMemo<CueCache>(
    () => ({}),
    [s.song.lyrics?.cues, s.pitchTarget?.frames, s.prefs.a4, locale],
  )
  const ref = useCanvas(
    (el, refresh) => {
      const { ctx: c, w, h } = canvas2d(el)
      if (refresh) layer.saved = undefined
      const cache = !s.liveOn && !refresh && previous.current === layer ? layer : undefined
      previous.current = layer
      const auto =
        scale instanceof LivePitchRange
          ? scale.read(s.song.student?.frames ?? [], s.time, reduceMotion.matches)
          : scale
      const range = Array.isArray(s.pitchViewport) && !s.conditions?.speech ? s.pitchViewport : auto
      if (refresh || lastPlot.current?.range !== range) cueCache.lyrics = undefined
      s.displayedRange = range
      const plot = drawPitch(c, s, w, h, left, right, range, showGuide, showVoice, ruler, {
        alternate: s.coach.planB,
        paper,
        video: !!video,
        texture: s.pitchInk,
        motion: !!s.mode && !reduceMotion.matches,
        cueCache,
        cache,
        bands: visibleBands(s, h, small),
      })
      labels.current?.(plot?.boxes ?? [])
      const old = lastPlot.current
      if (
        plot &&
        (old?.cut !== plot.cut ||
          old?.levelTop !== plot.levelTop ||
          old?.bottom !== plot.bottom ||
          old?.top !== plot.top)
      ) {
        const { cut, levelTop, bottom, maxLevel, maxDeviation } = plot
        setMetrics({ cut, levelTop, bottom, maxLevel, maxDeviation, h })
      } else if (old && !plot) {
        setMetrics(undefined)
      }
      lastPlot.current = plot
    },
    [layer, s.time, s.coach.planB, s.liveOn ? s.revision : null],
  )
  return (
    <>
      {video && metrics && (
        <PitchVideo
          s={s}
          source={video}
          left={left}
          right={right}
          height={metrics.cut}
          opacity={(s.videoOpacity / 100) * (s.liveOn ? 0.72 : 1)}
        />
      )}
      <canvas
        aria-label={
          ui('음정과 볼륨 시간 그래프') +
          (s.song.duet && showGuide
            ? ' · ' +
              (s.pitchSolo === 'A'
                ? ui('보컬 A')
                : s.pitchSolo === 'B'
                  ? ui('보컬 B')
                  : ui('보컬 A') + ' + ' + ui('보컬 B'))
            : '')
        }
        aria-description={
          [
            pairedLevels(s, showGuide, showVoice, s.pitchInk) && levelHint(),
            s.pitchDeviation &&
              showsDeviation(s, showGuide, showVoice) &&
              ui(
                '가운데 0 ct 선보다 위는 가이드보다 높고, 아래는 낮습니다. 화살표는 한 반음을 넘는 차이입니다.',
              ),
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
        ref={ref}
        {...events}
      />
      {metrics && (
        <>
          <BandHandle
            s={s}
            band="deviation"
            top={metrics.cut}
            size={metrics.levelTop - metrics.cut}
            height={metrics.h}
            limit={metrics.maxDeviation}
          />
          <BandHandle
            s={s}
            band="level"
            top={metrics.levelTop}
            size={metrics.bottom - metrics.levelTop}
            height={metrics.h}
            limit={metrics.maxLevel}
          />
        </>
      )}
      {targets}
    </>
  )
}

export function PitchGraph({
  s,
  compactSummary,
  start,
}: {
  s: Studio
  paper: boolean
  compactSummary: ReactNode
  start: boolean
}) {
  const small = useCompactPitch()
  const showGuide = s.pitchGuide
  const controls = useMemo(
    () => <PitchControls s={s} zoom={!small || !!s.song.pulse} />,
    [s, small, s.stateRevision, s.duration, locale],
  )
  const view =
    s.coach.book.liveView === '건반'
      ? '건반'
      : s.song.sheet && s.coach.book.liveView !== '그래프'
        ? '악보'
        : '그래프'
  return (
    <section
      className="pitch"
      aria-label={ui('피치와 볼륨')}
      data-side={view === '그래프' && !s.song.pulse && !s.conditions?.speech && !s.lensOpen}
    >
      {s.song.pulse ? <PulseBar s={s} /> : <Monitor s={s} showGuide={showGuide} />}
      {s.song.sheet && s.coach.book.liveView !== '그래프' && s.coach.book.liveView !== '건반' && (
        <Reading s={s} />
      )}
      {!s.song.pulse && s.coach.book.liveView === '건반' && <KeyMonitor s={s} />}
      {!s.song.pulse && (
        <div className="read-modes">
          {s.coach.before && !s.liveOn && !s.coach.run && (
            <button
              className="return-song"
              disabled={s.waiting}
              aria-label={ui('곡으로 복귀')}
              title={ui('곡으로 복귀')}
              onClick={() => s.coach.before?.()}
            >
              <Undo2 />
            </button>
          )}
          {s.song.student && !s.liveOn && !s.coach.run && !s.coach.predict && (
            <button
              className="sound-lesson"
              title={trainerText('강약 바꾸고 가려 듣기', 'Shape and compare', '強弱を変えて聴き比べる')}
              aria-haspopup="dialog"
              disabled={s.waiting}
              onClick={() => s.open('shape')}
            >
              <Ear />
            </button>
          )}
          {!s.conditions?.speech && !start && <PitchTools s={s} />}
          {(['그래프', '건반', '악보'] as const).map((v) => {
            if (v === '악보' && !s.song.sheet) return null
            const label = start && v === '그래프' ? trainerText('멜로디', 'Melody', 'メロディー') : term(v)
            const Icon = v === '건반' ? Piano : v === '악보' || start ? Music4 : ChartSpline
            return (
              <button
                key={v}
                className="mode-key"
                aria-pressed={v === view}
                title={label}
                aria-label={label}
                onClick={() => s.coach.update({ liveView: v })}
              >
                <Icon aria-hidden="true" />
              </button>
            )
          })}
          {start && s.canAccompany && (
            <button
              className="band-start"
              title={ui('실시간 반주')}
              aria-label={ui('실시간 반주')}
              aria-haspopup="dialog"
              onClick={() => s.open('accompany')}
            >
              <Drum />
            </button>
          )}
          {small && <Zoom s={s} />}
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
      {start && (
        <Instrument key={s.prefs.profile} s={s} sound={(n) => void playReference(s, n).catch(s.error)} />
      )}
      <div className="plot" hidden={start || (!!s.song.pulse && !s.liveOn && !s.current)}>
        <PitchCanvas s={s} />
      </div>
      <div className="pitch-bottom">
        {(!s.song.pulse || s.liveOn || s.current) && controls}
        {compactSummary}
      </div>
    </section>
  )
}

export function LeadToggles({ s }: { s: Studio }) {
  return (['A', 'B'] as const).map((id) => {
    const key = id === 'A' ? 'pitchA' : 'pitchB'
    const label = ui(id === 'A' ? '보컬 A 피치' : '보컬 B 피치')
    return (
      <button
        key={id}
        className={'lead-key ' + (id === 'A' ? 'lead-a' : 'lead-b')}
        title={label}
        aria-label={label}
        aria-pressed={s[key]}
        onClick={() => {
          s[key] = !s[key]
          s.emit()
        }}
      >
        {id}
      </button>
    )
  })
}

function PitchControls({ s, zoom }: { s: Studio; zoom: boolean }) {
  const { pitchGuide: showGuide, pitchVoice: showVoice } = s
  return (
    <div className="chart-head row">
      <div className="legend row">
        {s.song.duet ? (
          <LeadToggles s={s} />
        ) : (
          <button
            aria-pressed={showGuide}
            disabled={!s.song.guide}
            onClick={() => {
              s.pitchA = !showGuide
              s.emit()
            }}
          >
            <i className="guide-key" />
            {ui('가이드')}
          </button>
        )}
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
      {zoom && <Zoom s={s} />}
    </div>
  )
}

function signed(n: number) {
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n) + ' ct'
}

function InkKey({ s }: { s: Studio }) {
  const styles = ['breath', 'ribbon', 'grain', 'line'] as const
  const i = styles.indexOf(s.pitchInk)
  const label =
    trainerText('강약 표시 바꾸기', 'Change level display', '強弱表示を変更') +
    ' · ' +
    [
      trainerText('번짐', 'Glow', '光'),
      trainerText('폭', 'Width', '幅'),
      trainerText('입자', 'Dots', '粒'),
      trainerText('선', 'Line', '線'),
    ][i]
  return (
    <button
      className="ink-key"
      title={label}
      aria-label={label}
      onClick={() => {
        s.pitchInk = styles[(i + 1) % styles.length]
        s.emit()
      }}
    >
      <svg key={i} viewBox="0 0 32 24" aria-hidden="true">
        {Array.from({ length: 11 }, (_, j) => {
          const r = [1, 3, 5, 4, 8, 11, 7, 6, 2, 4, 1][j]
          return (
            <path
              key={j}
              d={'M' + (1 + j * 3) + ' ' + (12 - r) + 'v' + 2 * r}
              stroke="currentColor"
              strokeWidth={i === 1 ? 3 : 1.5}
              strokeDasharray={i === 2 ? '1.5 2' : undefined}
              opacity={i === 3 ? 0 : 1}
            />
          )
        })}
        <path d="M0 12H32" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  )
}

function DuetNotes({ s }: { s: Studio }) {
  return (
    <div className="duet-notes">
      {(
        [
          ['A', s.song.guide!],
          ['B', s.song.duet!],
        ] as const
      ).map(([id, track]) => {
        if (s.pitchSolo && s.pitchSolo !== id) return null
        const hz = at(track.frames, s.time)?.hz
        const note = keyLabel(midi(hz ?? 0, s.prefs.a4), s.coach.naming)
        const label = ui(id === 'A' ? '보컬 A' : '보컬 B')
        return (
          <button
            key={id}
            className={id === 'A' ? 'lead-a' : 'lead-b'}
            title={label + ' · ' + ui('기준음 듣기')}
            aria-label={label + ' ' + note + ' · ' + ui('기준음 듣기')}
            disabled={!hz}
            onClick={() => hz && void playReference(s, Math.round(midi(hz, s.prefs.a4))).catch(s.error)}
          >
            <span className="lead-key">
              {id} <Volume2 />
            </span>
            <b>{note}</b>
            <small>{hz ? hz.toFixed(1) + ' Hz' : '— Hz'}</small>
          </button>
        )
      })}
    </div>
  )
}

export function Monitor({ s, showGuide = true }: { s: Studio; showGuide?: boolean }) {
  const f = s.frame,
    vocal = s.student
  const { target, nearest, delta } = pitchReading(vocal, s.pitchTarget?.frames, s.time, s.prefs.a4)
  const reference = !!s.song.guide
  const difference = reference ? delta : nearest
  const entry = s.coach.run?.follow?.gate
  const swara = s.song.kind === '탄푸라'
  const degrees = swara && s.song.lyrics?.cues
  const syllable = degrees && degrees[currentCue(degrees, s.time)]
  const current = syllable && showGuide ? syllable : undefined
  // At the start of a score the playhead can be in the lead-in. Keep
  // the live readout empty, but make the first guide note audible.
  const upcoming = useMemo(() => {
    if (s.time !== 0 || !showGuide || entry || swara || target?.hz) return
    return firstGuideNote(s.pitchTarget?.frames, s.prefs.a4)
  }, [s.pitchTarget?.frames, s.prefs.a4, s.time === 0, showGuide, !!entry, swara, !!target?.hz])
  const pitch = upcoming ?? midi(entry?.point.hz ?? (reference ? target : f)?.hz ?? 0, s.prefs.a4)
  const referenceNote = swara ? pitch : Math.round(pitch)
  const n = keyLabel(midi(f?.hz ?? 0, s.prefs.a4), s.coach.naming)
  const dB = f?.level ?? -120,
    alert = (f?.peak ?? -120) > -1
  const lit = clamp(Math.ceil(((dB + 60) / 60) * 38), 0, 38)
  const meter = useMemo(
    () => (
      <div className="segments" aria-hidden="true">
        {Array.from({ length: 38 }, (_, i) => (
          <i
            key={i}
            style={{
              background:
                i < lit
                  ? i < 30
                    ? 'var(--voice,' + voiceColor + ')'
                    : i < 35
                      ? '#f4b047'
                      : '#ff6b77'
                  : undefined,
            }}
          />
        ))}
      </div>
    ),
    [lit],
  )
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
  const past = pitchReading(previous, s.pitchTarget?.frames, s.time, s.prefs.a4)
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
  const stage =
    s.layout === 'pitch' && !s.conditions?.speech && !swara && !entry && s.coach.book.liveView !== '건반'
  return (
    <div className="monitor" data-stage={stage}>
      {s.song.duet && hearingGuide && showGuide && stage ? (
        <div className="reading reference">
          <DuetNotes s={s} />
        </div>
      ) : (
        <div className={'reading row' + (hearingGuide ? ' reference' : '')}>
          <div className="current-pitch">
            <small>
              {term(status)}
              {vocal?.hz && !s.demo ? (pending ? ' ' + ui('· 추정') : ' ' + ui('· 보정')) : ''}
            </small>
            <div className="pitch-core">
              <div className="note">{n}</div>
            </div>
          </div>
          <div className="pitch-info">
            <button
              className="reference-tone"
              title={ui('기준음 듣기')}
              disabled={!Number.isFinite(referenceNote)}
              onClick={() => void playReference(s, referenceNote).catch(s.error)}
            >
              {s.song.duet && (
                <span className={'lead-key ' + (s.pitchSolo === 'B' ? 'lead-b' : 'lead-a')}>
                  {s.pitchSolo ?? 'A'}
                </span>
              )}
              {current
                ? current.text
                : upcoming != null
                  ? trainerText('첫 음', 'First', '最初') + ' ' + keyLabel(referenceNote, s.coach.naming)
                  : format(
                      entry ? '진입음 {}' : reference ? '목표 {}' : '가까운 음 {}',
                      keyLabel(referenceNote, s.coach.naming),
                    )}{' '}
              <Volume2 />
            </button>
            <strong className="cent">
              {swara ? (
                current?.allowed === 'slide' ? (
                  trainerText('미끄러지기', 'Glide', '滑らせる')
                ) : current?.allowed === 'oscillate' ? (
                  trainerText('흔들기', 'Oscillate', '揺らす')
                ) : current?.allowed === 'steady' ? (
                  trainerText('유지', 'Hold', '伸ばす')
                ) : (
                  trainerText('자유롭게', 'Free', '自由')
                )
              ) : entry ? (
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
                  <span className="cent-direction" data-signed={difference !== 0}>
                    {difference === 0 ? ui('일치') : difference > 0 ? ui('높음') : ui('낮음')}
                  </span>
                </>
              )}
            </strong>
            <span className="hz">
              {f?.hz ? (f.harmonic ? '≈' : '') + f.hz.toFixed(1) + ' Hz' : '— Hz'}
              {s.comparison && !swara && (
                <span className="past-delta">
                  {ui('이전')} {past.delta == null ? '—' : signed(past.delta)}
                </span>
              )}
            </span>
          </div>
        </div>
      )}
      {swara && !reference ? null : reference && s.layout === 'spectrum' ? null : reference ? (
        showGuide ? (
          <LyricBar s={s} reading={n} />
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
            {stage && !alert ? (
              <InkKey s={s} />
            ) : (
              <span
                className={alert ? 'red' : ''}
                role="img"
                aria-label={alert ? ui('입력 과다') : ui('볼륨')}
                title={alert ? ui('입력 과다') : ui('볼륨')}
              >
                {alert ? <TriangleAlert /> : <Volume2 />}
                {alert && ui('입력 과다')}
              </span>
            )}
            <strong className={alert ? 'red' : ''}>
              {!f ? '—' : dB <= -100 ? '−∞' : dB.toFixed(1)} <small>dBFS</small>
            </strong>
          </div>
          {meter}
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
