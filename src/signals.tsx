import { ui, term, locale } from './i18n/index.ts'
import { useMemo, useRef, useState, type DependencyList } from 'react'
import { PitchTools } from './PitchTools.tsx'
import { Captions, CaptionsOff, Repeat2, Square } from 'lucide-react'
import {
  at,
  clamp,
  db,
  keyLabel,
  midi,
  seconds,
  SR,
  type Frame,
  type Technique,
  type Track,
} from './audio/core.ts'
import { spectrum } from './audio/fft.ts'
import { guideColor, priorColor, voiceColor } from './charts/pitch.ts'
import { drawPlayhead } from './charts/cues.ts'
import { drawSpectro, frequency, spectralHeight, spectrumSettings, type Config } from './charts/spectral.ts'
import { drawWaveform, waveReader } from './charts/waveform.ts'
import { canvas2d, left, right, LeadToggles, PitchCanvas, pointer, useCanvas, Zoom } from './graphs.tsx'
import { pitchReading } from './phrase.ts'
import type { Studio } from './studio.ts'

export function WaveScale({ s }: { s: Studio }) {
  const title = s.waveDecibels ? '파형을 선형 진폭으로 보기' : '파형을 데시벨로 보기'
  return (
    <button
      className="wave-scale"
      title={term(title)}
      aria-label={term(title)}
      onClick={() => {
        s.waveDecibels = !s.waveDecibels
        s.emit()
      }}
    >
      <span>{ui('파형')}</span> {s.waveDecibels ? 'dB' : '±1'}
    </button>
  )
}

// Compare cycles at the cursor without losing the surrounding phrase. Both
// insets use the same linear gain, even when one track is much quieter.
const scopeSamples = Math.round(0.012 * SR)
type Scope = { end: number; gain: number }
function scopeAt(end: number, reference?: Track, voice?: Track) {
  let peak = 0.01
  for (const track of [reference, voice]) {
    if (!track) continue
    const last = Math.round((end - track.start) * SR)
    for (let i = Math.max(0, last - scopeSamples); i < Math.min(last, track.samples.length); i++)
      peak = Math.max(peak, Math.abs(track.samples[i]))
  }
  return { end, gain: 1 / peak }
}

function Cycles({ track, ink, scope }: { track?: Track; ink: string; scope: Scope }) {
  const ref = useCanvas((el) => {
    const { ctx, w, h } = canvas2d(el)
    if (!w || !h) return
    ctx.fillStyle = ink + '40'
    ctx.fillRect(0, Math.floor(h / 2), w, 1)
    if (!track) return
    const last = Math.round((scope.end - track.start) * SR)
    ctx.beginPath()
    for (let i = Math.max(0, last - scopeSamples); i < Math.min(last, track.samples.length); i++)
      ctx.lineTo(w * (1 + (i - last) / scopeSamples), h / 2 - track.samples[i] * scope.gain * (h / 2 - 2))
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.1
    ctx.stroke()
  })
  return (
    <div className="cycles" title={ui('표시 위치 직전 12 ms · 두 파형을 같은 배율로 확대')}>
      <canvas ref={ref} aria-hidden="true" />
      12 ms
    </div>
  )
}

type Probe = { x: number; t: number; hz?: number }
type Props = { s: Studio; cfg: Config; detailed?: boolean }

// When the viewport is pinned (a short take, loop or either end of a song)
// only the playhead moves. Snapshot on the second matching paint so scrolling
// and live capture don't pay for an extra canvas copy on every frame.
function useSignalCanvas(
  s: Studio,
  kind: 'spectrum' | 'wave' | 'ruledWave',
  changes: DependencyList,
  paint: (canvas: ReturnType<typeof canvas2d>) => void,
) {
  const previous = useRef<{ content?: object; saved?: boolean; bitmap?: HTMLCanvasElement }>({})
  const content = useMemo(() => ({}), [kind, locale, ...changes])
  return useCanvas(
    (el, refresh) => {
      const canvas = canvas2d(el)
      const { ctx, w, h } = canvas
      const cache = previous.current
      if (!w || !h) {
        cache.content = undefined
        return
      }
      const same = cache.content === content && !refresh
      const copy = cache.bitmap
      if (same && cache.saved && copy && copy.width === el.width && copy.height === el.height) {
        ctx.save()
        ctx.resetTransform()
        ctx.drawImage(copy, 0, 0)
        ctx.restore()
      } else {
        paint(canvas)
        cache.content = content
        cache.saved = same
        if (same) {
          const image = (cache.bitmap ??= document.createElement('canvas'))
          image.width = el.width
          image.height = el.height
          image.getContext('2d')!.drawImage(el, 0, 0)
        }
      }
      drawPlayhead(ctx, s, left, w - left - right, kind === 'ruledWave' ? h - 20 : h, kind !== 'spectrum')
    },
    [content, s.time],
  )
}

function SignalPair({
  s,
  cfg,
  track,
  vocal,
  ruler,
  detailed,
  scope,
  probe,
}: Props & {
  probe?: Probe
  scope?: Scope
  track?: Track
  vocal: boolean
  ruler: boolean
}) {
  const live = vocal && s.liveOn
  const name = vocal ? (s.demo ? '예시 보컬' : '내 보컬') : s.comparison ? '이전 녹음' : '가이드'
  const ink = vocal ? voiceColor : s.comparison ? priorColor : guideColor
  const events = pointer(s, left, right)
  const buffer = useMemo(() => document.createElement('canvas'), [])
  // Harmonic overlays and manual F0 do not change the underlying FFT image.
  const layer = useMemo(
    () => ({ cache: new Map<number, Uint32Array>(), buffer }),
    [
      buffer,
      track,
      track?.frames,
      track?.start,
      live ? null : track?.samples,
      s.zoom,
      cfg.n,
      cfg.min,
      cfg.max,
      cfg.log,
      cfg.palette,
      cfg.range,
      cfg.boost,
    ],
  )
  const read = useMemo(
    () => track && waveReader(track.samples),
    [track?.samples, track?.frames, track?.start],
  )
  const available = live ? s.bufferedHead : (track?.samples.length ?? 0)
  // Live pitch corrections can modify earlier frames in place. Keep those
  // refreshes, but don't repaint a paused chart for unrelated studio updates.
  const labels = useMemo(
    () => (live ? undefined : new Map<Frame, Technique[]>()),
    [live, track?.frames, s.examples, s.prefs.profile],
  )
  const view = { bounds: s.bounds, loop: s.loop, shown: s.shown, labels }
  const changes = [...view.bounds, s.loop?.[0], s.loop?.[1], available, track?.start, ink]
  const spectro = useSignalCanvas(
    s,
    'spectrum',
    [...changes, layer, cfg, s.examples, s.prefs.profile, live ? s.revision : null],
    ({ ctx, w, h }) =>
      drawSpectro(
        ctx,
        view,
        track,
        cfg,
        w,
        h,
        left,
        right,
        available,
        layer,
        ink,
        ui('녹음하거나 비교 파일을 불러오세요.'),
      ),
  )
  const wave = useSignalCanvas(
    s,
    ruler ? 'ruledWave' : 'wave',
    [...changes, read, name, s.waveDecibels],
    ({ ctx, w, h }) => {
      drawWaveform(ctx, view, track, read, w, h, left, right, available, {
        ink,
        name: term(vocal ? (s.demo ? '예시' : '보컬') : s.comparison ? '이전' : name),
        ruler,
        decibels: s.waveDecibels,
      })
    },
  )
  function reading({ t, hz }: Probe) {
    const time = seconds(t, true)
    if (!track || !read) return '—'
    const center = Math.round((t - track.start) * SR)
    if (center < 0 || center >= available) return time + ' · —'
    if (hz != null) {
      const bins = spectrum(track.samples, center, cfg.n)
      const value = bins[Math.min(bins.length - 1, Math.round((hz * cfg.n) / SR))]
      return `${time} · ${Math.round(hz)} Hz · ${value.toFixed(1)} dB`
    }
    const half = Math.round(0.01 * SR)
    const start = Math.max(0, center - half),
      stop = Math.min(available, center + half)
    const m = read(start, stop, available)!
    const peak = db(Math.max(-m.low, m.high))
    const rms = db(Math.sqrt(m.power / (stop - start)))
    return `${time} · ${ui('피크')} ${peak.toFixed(1)} · RMS ${rms.toFixed(1)} dBFS`
  }
  const f = live ? s.student : at(track?.frames, s.time)
  const data = f ? `${f.hz ? f.hz.toFixed(1) + ' Hz' : '—'}　${f.level.toFixed(1)} dBFS` : '—'
  return (
    <div className="sonogram" data-live={live} data-ruler={ruler}>
      {detailed && (
        <div className="row spread">
          <strong style={{ color: ink }}>{term(name)}</strong>
          {scope && <Cycles scope={scope} ink={ink} track={track} />}
          <span>{probe ? reading(probe) : data}</span>
        </div>
      )}
      <canvas
        ref={spectro}
        className="spectrogram"
        aria-label={term(name) + ' ' + ui('스펙트로그램')}
        {...events}
      />
      <canvas ref={wave} className="waveform" aria-label={term(name) + ' ' + ui('파형')} {...events} />
    </div>
  )
}

export function SignalTracks({ s, cfg, detailed = false }: Props) {
  const reference = s.comparison ?? s.pitchTarget
  const voice = detailed || !reference || !!s.song.student
  const [probe, setProbe] = useState<Probe>()
  const head = s.liveOn && s.song.student ? s.song.student.start + s.bufferedHead / SR : s.time
  const inspect = detailed && !s.mode ? probe : undefined
  const scope = detailed ? scopeAt(inspect?.t ?? head, reference, s.song.student) : undefined
  return (
    <div
      className="signals"
      onPointerDown={() => setProbe(undefined)}
      onPointerLeave={() => setProbe(undefined)}
      onPointerMove={(e) => {
        if (!detailed || s.mode || e.pointerType === 'touch' || e.buttons) return setProbe(undefined)
        const el = e.target
        if (!(el instanceof HTMLCanvasElement)) return setProbe(undefined)
        const rect = el.getBoundingClientRect(),
          x = e.clientX - rect.left
        if (x < left || x > rect.width - right) return setProbe(undefined)
        const [a, b] = s.bounds
        const h = rect.height
        const hz =
          el.classList.contains('spectrogram') && e.clientY - rect.top < spectralHeight(h)
            ? frequency(clamp(1 - (e.clientY - rect.top) / spectralHeight(h), 0, 1), cfg)
            : undefined
        setProbe({ x, hz, t: a + ((x - left) / (rect.width - left - right)) * (b - a) })
      }}
    >
      {inspect && <i className="signal-probe" style={{ left: inspect.x }} />}
      {reference && (
        <SignalPair
          s={s}
          cfg={cfg}
          track={reference}
          vocal={false}
          detailed={detailed}
          scope={scope}
          probe={inspect}
          ruler={!voice}
        />
      )}
      {voice && (
        <SignalPair
          s={s}
          cfg={cfg}
          track={s.song.student}
          vocal
          detailed={detailed}
          scope={scope}
          probe={inspect}
          ruler
        />
      )}
    </div>
  )
}

function Readings({ s }: { s: Studio }) {
  const { target, delta, nearest } = pitchReading(s.student, s.pitchTarget?.frames, s.time, s.prefs.a4)
  const note = (hz?: number) => keyLabel(midi(hz ?? 0, s.prefs.a4), s.coach.naming)
  const f = s.frame
  const diff = s.song.guide ? delta : nearest
  const status =
    !s.student && !s.liveOn && s.song.guide
      ? '가이드'
      : s.demo
        ? '예시'
        : !f?.hz
          ? f && f.level >= s.prefs.gate
            ? '불명확'
            : '대기'
          : s.student?.confidence == null
            ? '추정'
            : '보정'
  return (
    <div className="readings">
      <span>{term(status)}</span>
      <strong>
        {f?.harmonic ? '≈' : ''}
        {note(f?.hz)}
      </strong>
      {s.song.guide && (
        <b>
          {ui('목표')} {note(target?.hz)}
        </b>
      )}
      <em>{diff == null ? '—' : (diff > 0 ? '↑ ' : diff < 0 ? '↓ ' : '') + Math.abs(diff) + ' ct'}</em>
      <span className="level" data-hot={(f?.peak ?? -120) > -1}>
        {f && f.level > -100 ? f.level.toFixed(1) : '−∞'} dBFS
      </span>
    </div>
  )
}

// In the combined and edge-to-edge views the bottom waveform owns the only
// time ruler. Everything else uses exactly the same horizontal margins.
export function Analysis({ s }: { s: Studio }) {
  const cfg = useMemo(spectrumSettings, [])
  const pitch = s.layout !== 'spectrum'
  const spectrum = s.layout !== 'pitch'
  return (
    <section className="analysis-stack" aria-label={ui('시간축을 공유하는 그래프')}>
      {(!s.focus || pitch) && (
        <div className="analysis-tools">
          {pitch && !s.conditions?.speech && <PitchTools s={s} />}
          {pitch && s.song.duet && <LeadToggles s={s} />}
          <Readings s={s} />
          {s.focus &&
            (s.mode === 'listen' ? (
              <button className="focus-stop" aria-label={ui('모니터 중지')} onClick={() => s.stop()}>
                <Square />
                {ui('중지')}
              </button>
            ) : (
              <button
                title={ui('구간 반복')}
                aria-pressed={s.activeLoop}
                disabled={!s.hasAudio || s.liveOn || s.waiting}
                onClick={() => s.open('loop')}
              >
                <Repeat2 />
              </button>
            ))}
          {s.song.lyrics && (
            <button
              className="captions"
              title={ui('발음')}
              aria-pressed={s.showLyrics}
              onClick={() => {
                s.showLyrics = !s.showLyrics
                s.emit()
              }}
            >
              {s.showLyrics ? <Captions /> : <CaptionsOff />}
            </button>
          )}
          {!s.focus && (
            <>
              <WaveScale s={s} />
              <Zoom s={s} />
            </>
          )}
        </div>
      )}
      <div className="synchronized">
        {pitch && (
          <div className="plot">
            <PitchCanvas s={s} ruler={!spectrum} />
          </div>
        )}
        {spectrum && <SignalTracks s={s} cfg={cfg} />}
      </div>
    </section>
  )
}
