import { useGuideMemo } from '../useGuideMemo.ts'
import { ui, term } from '../i18n/index.ts'
import { useMemo } from 'react'
import { ChevronLeft, ChevronRight, LocateFixed, Mic, Repeat2, Undo2 } from 'lucide-react'
import {
  at,
  clamp,
  frameIndex,
  frameReader,
  keyLabel,
  midi,
  seconds,
  SR,
  step,
  type Segment,
  type Frame,
} from '../audio/core.ts'
import { scoreInk } from '../charts/pitch.ts'
import { currentCue, guideNotes } from '../phrase.ts'
import { voiced, percentile } from './analysis.ts'
import { canvas2d, useCanvas } from '../graphs.tsx'
import { type Props } from './fields.tsx'
import { single } from './session.ts'

type LensProps = Props & { paper: boolean }
export function Lens({ s, paper }: LensProps) {
  return s.lensOpen ? <VisibleLens s={s} paper={paper} /> : null
}

function VisibleLens({ s, paper }: LensProps) {
  const g = s.pitchTarget?.frames,
    v = s.conditions?.mixed ? undefined : s.song.student?.frames,
    prev = s.comparison?.frames
  const cues = s.showLyrics ? s.song.lyrics?.cues : undefined
  const hasBreath = useMemo(() => cues?.some((cue) => cue.breath || cue.alternate), [cues])
  const noteFrames = cues?.length ? undefined : g
  const notes = useGuideMemo(s, () => (noteFrames ? guideNotes(noteFrames, s.prefs.a4) : []), [
    !!cues?.length,
    s.prefs.a4,
  ])
  const items = cues?.length ? cues : notes
  const idx = Math.max(0, currentCue(items, s.time))
  const cue = items[idx]
  const noteAt = (pos: number) => {
    if (!cues?.length) return items[pos]?.text ?? '—'
    const cue = cues[pos]
    const t = cue.t + Math.min(0.08, ((cues[pos + 1]?.t ?? s.duration) - cue.t) / 2)
    return keyLabel(midi(at(g, t)?.hz ?? 0, s.prefs.a4), s.coach.naming)
  }
  const a = cue?.t ?? Math.max(0, s.time - 1.5),
    b = cue
      ? cues?.length
        ? (cues[idx + 1]?.t ?? s.duration)
        : notes[idx].end + step
      : Math.min(s.duration, s.time + 1.5)
  const range: Segment = s.loop && s.activeLoop ? s.loop : [a, Math.min(b, s.duration)]
  const span = Math.max(0.05, b - a)
  // Live inference can revise earlier points without changing the array.
  const { now, past, center, extent } = useMemo(() => {
    const signal = (data?: Frame[]) => {
      const points: { t: number; d: number }[] = []
      if (!data || !g) return points
      const read = frameReader(g)
      for (let i = frameIndex(data, a); i < data.length && data[i].t <= b; i++) {
        const f = data[i]
        if (!voiced(f)) continue
        const target = read(f.t)
        if (!voiced(target) || Math.abs(f.t - target.t) > 0.011) continue
        points.push({ t: (f.t - a) / span, d: 1200 * Math.log2(f.hz / target.hz) })
      }
      return points
    }
    const now = signal(v),
      past = signal(prev)
    const center = percentile(now.map((p) => p.d))
    const extent = Math.max(
      50,
      Math.ceil(
        (percentile(
          [...now, ...past].map((p) => Math.abs(p.d)),
          0.98,
        ) || 0) / 50,
      ) * 50,
    )
    return { now, past, center, extent }
  }, [g, v, prev, a, b, s.liveOn ? s.revision : null])
  const ref = useCanvas((el) => {
    const { ctx, w, h } = canvas2d(el)
    const x = (v: number) => w * v,
      y = (d: number) => h * 0.5 - clamp(d / extent, -1, 1) * h * 0.43
    ctx.fillStyle = paper ? '#263fea0c' : '#ffffff06'
    ctx.fillRect(0, y(15), w, y(-15) - y(15))
    ctx.fillStyle = paper ? '#9095a6' : '#53615d'
    for (let i = 0; i <= 20; i++) {
      const l = i % 5 === 0 ? 7 : 3
      ctx.fillRect(Math.floor((i * w) / 20), 0, 1, l)
      ctx.fillRect(Math.floor((i * w) / 20), h - l, 1, l)
    }
    ctx.fillStyle = paper ? scoreInk.guide : '#ecefea'
    ctx.fillRect(0, h * 0.5, w, 1)
    for (const [frames, color] of [
      [past, paper ? scoreInk.prior : '#cbb0ff'],
      [now, paper ? scoreInk.voice : '#c3ff72'],
    ] as const) {
      ctx.setLineDash(frames === past ? [4, 3] : [])
      ctx.beginPath()
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      frames.forEach((p, i) => {
        if (!i || (p.t - frames[i - 1].t) * span > 0.03) ctx.moveTo(x(p.t), y(p.d))
        ctx.lineTo(x(p.t), y(p.d))
      })
      ctx.stroke()
    }
    if (s.time >= a && s.time <= b) {
      ctx.fillStyle = paper ? '#151a32' : '#f8faf4'
      ctx.fillRect(x((s.time - a) / span), 0, 1, h)
    }
  })
  const busy = s.liveOn || s.waiting || !!s.coach.run
  const retry = () => {
    s.stop()
    s.setLoop(range)
    s.coach.start(single)
  }
  const jump = (i: number) => {
    s.stop()
    s.activeLoop = false
    s.viewStart = undefined
    s.seek(items[i].t)
  }
  const breath = s.coach.planB
    ? cue && 'alternate' in cue && cue.alternate
    : cue && 'breath' in cue && cue.breath
  return (
    <aside className="lens" aria-label={ui('한 음 확대경')}>
      <div className="lens-head">
        <LocateFixed /> {ui(cues?.length ? '음절 확대경' : '한 음 확대경')}{' '}
        <span>{items.length ? String(idx + 1).padStart(2, '0') + ' / ' + items.length : '—'}</span>
      </div>
      <div className="lens-nav">
        <button disabled={busy || !idx} title={ui('앞 음으로')} onClick={() => jump(idx - 1)}>
          <ChevronLeft />
        </button>
        <strong>{noteAt(idx)}</strong>
        <button
          disabled={busy || idx >= items.length - 1}
          title={ui('뒤 음으로')}
          onClick={() => jump(idx + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="lens-axis">
        <span>{seconds(a, true)}</span>
        <span>±{extent} ct</span>
        <span>{seconds(s.hasAudio ? b : 0, true)}</span>
      </div>
      <canvas
        ref={ref}
        aria-label={ui('목표음 기준 센트 변화')}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          if (!busy) s.seek(a + (span * (e.clientX - rect.left)) / rect.width)
        }}
      />
      <div className="lens-delta">
        {Number.isFinite(center) ? (
          <>
            {ui('중심 편차')}{' '}
            <b>
              {center > 0 ? '+' : ''}
              {Math.round(center)} ct
            </b>
          </>
        ) : (
          ui('비교할 소리 대기')
        )}
      </div>
      {hasBreath && <small>{breath && term(breath)}</small>}
      <div className="lens-list">
        {items.slice(Math.max(0, idx - 1), idx + 4).map((item, j) => {
          const pos = Math.max(0, idx - 1) + j
          return (
            <button
              key={pos}
              aria-label={item.text + ' ' + seconds(item.t, true) + ' ' + ui('이동')}
              aria-current={pos === idx}
              disabled={busy}
              onClick={() => jump(pos)}
            >
              <span>{seconds(item.t, true)}</span>
              <b>
                {cues?.length ? item.text + ' · ' : ''}
                {noteAt(pos)}
              </b>
              <i style={{ width: clamp(((items[pos + 1]?.t ?? s.duration) - item.t) * 48, 4, 70) + 'px' }} />
            </button>
          )
        })}
      </div>
      <div className="lens-tools">
        <button
          title={ui('구간 듣기')}
          aria-label={ui('구간 듣기')}
          disabled={busy || !s.song.guide}
          onClick={() => {
            s.stop()
            s.setLoop(range)
            s.play()
          }}
        >
          <Repeat2 />
        </button>
        <button
          title={ui('다시 부르기')}
          aria-label={ui('다시 부르기')}
          disabled={busy || s.free || range[1] - range[0] < 0.21}
          onClick={retry}
        >
          <Mic />
        </button>
      </div>
      <button className="review-link" disabled={busy} onClick={() => s.coach.show('복습')}>
        <Undo2 />
        {ui('테이크 비교 · 수정')}
      </button>
    </aside>
  )
}

// The range control remains the keyboard and touch target. Only rebuild the envelope when PCM changes.
export function Overview({ s }: Props) {
  const src = s.pitchTarget ?? s.song.student,
    pcm = src?.samples ?? s.song.backing
  const liveWave = s.liveOn && !!src && src === s.song.student
  const envelope = useGuideMemo(s, () => {
    if (!pcm) return []
    const last = liveWave ? s.bufferedHead : pcm.length
    const stride = Math.max(1, Math.ceil(last / 1050))
    const peaks = []
    for (let j = 0; j < last; j += stride) {
      let p = 0
      for (let k = j; k < j + stride && k < last; k += Math.max(1, Math.floor(stride / 80)))
        p = Math.max(p, Math.abs(pcm[k]))
      peaks.push(Math.sqrt(p))
    }
    return peaks
  }, [
    s.song.guide?.samples,
    s.song.duet?.samples,
    s.song.guide ? null : pcm,
    src?.start,
    liveWave ? Math.floor(s.time) : null,
  ])
  const ref = useCanvas((el) => {
    const { ctx, w, h } = canvas2d(el),
      head = (w * s.time) / s.duration
    const [lo, hi] = s.bounds
    ctx.fillStyle = '#ffffff07'
    ctx.fillRect((lo * w) / s.duration, 0, ((hi - lo) * w) / s.duration, h)
    if (s.activeLoop && s.loop) {
      ctx.fillStyle = '#d1ff7128'
      ctx.fillRect((s.loop[0] * w) / s.duration, 0, ((s.loop[1] - s.loop[0]) * w) / s.duration, h)
    }
    const offset = ((src?.start ?? 0) * w) / s.duration
    const width = (w * ((liveWave ? s.bufferedHead : (pcm?.length ?? 0)) / SR)) / s.duration
    const count = Math.min(envelope.length, Math.floor(width / 2))
    let played: boolean | undefined
    for (let i = 0; i < count; i++) {
      const x = offset + (i * width) / count,
        y = envelope[Math.floor((i * envelope.length) / count)] * h * 0.46
      const beforeHead = x < head
      if (played !== beforeHead) {
        played = beforeHead
        ctx.fillStyle = played ? '#dbff78' : '#717b79'
      }
      ctx.fillRect(x, h * 0.5 - y, Math.max(1, width / count - 1), Math.max(1, 2 * y))
    }
    for (const sec of s.coach.book.sections.filter((x) => x.source === s.song.uid)) {
      ctx.fillStyle = '#ffae7a'
      ctx.fillRect((((sec.range[0] * sec.tempo) / s.coach.tempo) * w) / s.duration, 0, 2, h)
    }
    ctx.fillStyle = '#f4f6f3'
    ctx.fillRect(head - 1, 0, 2, h)
  })
  return <canvas ref={ref} className="overview" aria-hidden="true" />
}
