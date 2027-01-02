import { Command } from './Command.tsx'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowLeftRight, Minus, Pin as PinIcon, Play, Plus, Square, WandSparkles } from 'lucide-react'
import { clamp, leadSamples, seconds, SR } from './audio/core.ts'
import { matchBacking, adjustBacking } from './audio/io.ts'
import {
  dragBacking,
  pivot,
  previewMix,
  proposal,
  sameRender,
  sourceAt,
  type BackingSettings,
  type Pin,
} from './audio/backing.ts'
import { format, ui } from './i18n/index.ts'
import type { Studio } from './studio.ts'
import './backing-mixer.css'

const round = (x: number, places = 3) => Number(x.toFixed(places))
const signed = (n: number) => (n > 0 ? '+' + n : String(n))
const clipLength = 4
type Preview = 'before' | 'after' | 'guide'

export function StartControl({
  value,
  disabled,
  nudge,
  change,
}: {
  value: number
  disabled?: boolean
  nudge?: (seconds: number) => void
  change: (v: number) => void
}) {
  const set = (v: number) => change(clamp(round(v), -60, 60))
  const step = (ms: number) => (
    <button
      disabled={disabled || (ms < 0 ? value <= -60 : value >= 60)}
      aria-label={format(ms < 0 ? '반주 {}ms 앞당기기' : '반주 {}ms 늦추기', Math.abs(ms))}
      onClick={() => (nudge ? nudge(ms / 1000) : set(value + ms / 1000))}
    >
      {signed(ms)}
    </button>
  )
  return (
    <div className="bed-start">
      <div>
        <span>{ui('앞당기기')} · ms</span>
        <b>{ui('시작')} · s</b>
        <span>{ui('늦추기')} · ms</span>
      </div>
      <div>
        {step(-100)}
        {step(-10)}
        <input
          type="number"
          step=".001"
          min="-60"
          max="60"
          value={round(value)}
          disabled={disabled || !!nudge}
          aria-label={ui('반주 시작 보정 · 초')}
          onChange={(e) => set(+e.target.value)}
        />
        {step(10)}
        {step(100)}
      </div>
    </div>
  )
}

function Adjust({
  label,
  value,
  min,
  max,
  step,
  unit,
  change,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  change: (v: number) => void
}) {
  const move = (delta: number) => change(clamp(round(value + delta), min, max))
  return (
    <div className="bed-adjust">
      <span>{label}</span>
      <button aria-label={format('{} 낮추기', label)} disabled={value <= min} onClick={() => move(-step)}>
        <Minus />
      </button>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(+e.target.value)}
      />
      <button aria-label={format('{} 높이기', label)} disabled={value >= max} onClick={() => move(step)}>
        <Plus />
      </button>
      <output>
        {unit === '%' ? round(value, 2) : signed(value)}
        <small>{unit}</small>
      </output>
    </div>
  )
}

function Ribbon({
  samples,
  duet,
  from,
  rate,
  bed,
}: {
  samples: Float32Array
  duet?: Float32Array
  from: number
  rate: number
  bed?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    function paint() {
      const width = Math.ceil(canvas.clientWidth)
      if (!width) return
      canvas.width = width * 2
      canvas.height = 80
      const bars = new Float32Array(Math.ceil(width / 3))
      const interval = (clipLength * SR * rate) / bars.length
      let peak = 0.025
      for (let i = 0; i < bars.length; i++) {
        const start = Math.round(from * SR + i * interval)
        const end = Math.min(samples.length, start + interval)
        let power = 0
        for (let j = Math.max(0, start); j < end; j += 4) power += (samples[j] + (duet?.[j] ?? 0)) ** 2
        const height = Math.sqrt((power * 4) / interval)
        bars[i] = height
        peak = Math.max(peak, height)
      }
      ctx.fillStyle = bed ? '#ffd591' : '#b5efab'
      for (let i = 0; i < bars.length; i++) {
        const h = 1 + (bars[i] / peak) ** 0.75 * 33
        ctx.fillRect(i * 6, 40 - h, 4, 2 * h)
      }
    }
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    paint()
    return () => observer.disconnect()
  }, [samples, duet, from, rate, bed])
  return <canvas ref={ref} aria-hidden="true" />
}

export function BackingMixer({ s }: { s: Studio }) {
  const guide = s.song.guide!
  const source = s.raw?.backing ?? s.song.backing!
  const original = s.backingSettings
  const duration = guide.start + guide.samples.length / SR
  const [draft, setDraft] = useState(original)
  const [time, setTime] = useState(() =>
    clamp(s.time || guide.frames.find((f) => f.hz && f.level > -50)?.t || 0, 0, duration),
  )
  const [pin, setPin] = useState<Pin>()
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState<number>()
  const [playing, setPlaying] = useState<Preview>()
  const [ready, setReady] = useState(false)
  const job = useRef<AbortController>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; start: BackingSettings; id: number }>(null)
  const busy = progress != null
  const changed = !sameRender(draft, original) || draft.offset !== original.offset
  const from = clamp(time - 1, 0, Math.max(0, duration - clipLength))
  const near = !!pin && Math.abs(time - pin.time) < 2
  function stop() {
    job.current?.abort()
    job.current = null
    setPlaying(undefined)
    setProgress(undefined)
    setReady(false)
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      job.current?.abort()
    }
  }, [])
  function update(values: Partial<BackingSettings>) {
    stop()
    if (values.offset != null && Math.abs(values.offset) > 60) {
      setNotice(ui('시작 보정은 ±60초까지 가능합니다.'))
      return
    }
    setNotice('')
    setDraft((prev) => ({ ...prev, ...values }))
  }
  async function automatic() {
    stop()
    if (s.song.separated && !s.current) {
      setDraft({ offset: 0, key: s.key, rate: 1, cents: 0 })
      setPin(undefined)
      setNotice(ui('원곡에서 함께 분리한 두 트랙의 기준을 불러왔습니다.'))
      return
    }
    const { signal } = (job.current = new AbortController())
    setProgress(0)
    setNotice('')
    try {
      const result = await matchBacking(
        leadSamples(s.raw?.guide ?? guide.samples, s.raw?.duet ?? s.song.duet?.samples),
        source,
        s.song.reference,
        60 * s.tempo,
        signal,
        (p) => setProgress(p.progress),
      )
      if (signal.aborted) return
      const next = proposal(result, s.tempo, s.key, guide.start)
      if (next.rate == null) {
        setNotice(ui('같은 구간을 찾기 어려워 설정을 유지했습니다. 반주 파형을 끌어 맞춰 보세요.'))
        return
      }
      setPin(undefined)
      setDraft({ ...draft, ...next })
      setNotice(
        result.padding
          ? ui('앞쪽 무음을 제외하면 파일 길이가 같습니다. 시작과 속도만 확인하세요.')
          : format('{}개 구간 일치', result.sections) +
              ' · ' +
              (next.key == null
                ? ui('시작과 속도만 제안합니다.')
                : next.cents == null
                  ? ui('미세 음정은 유지했습니다.')
                  : ui('두 소리를 함께 들어 보세요.')),
      )
    } catch {
      if (!signal.aborted) setNotice(ui('자동 맞춤을 완료하지 못했습니다.'))
    } finally {
      if (!signal.aborted) stop()
    }
  }
  async function preview(which: Preview) {
    stop()
    if (playing === which) return
    const { signal } = (job.current = new AbortController())
    setPlaying(which)
    const settings = which === 'before' ? original : draft
    const render = !sameRender(settings, original)
    const rate = settings.rate * s.tempo
    try {
      const ctx = new AudioContext()
      let frame = 0
      signal.addEventListener(
        'abort',
        () => {
          cancelAnimationFrame(frame)
          void ctx.close()
        },
        { once: true },
      )
      await ctx.resume()
      signal.throwIfAborted()
      const samples = await previewMix(
        guide,
        which === 'guide' ? undefined : render ? source : s.song.backing!,
        from,
        clipLength,
        settings.offset,
        rate,
        render
          ? async (clip) =>
              (await adjustBacking(clip, rate, settings.key + settings.cents / 100, signal, () => {})).backing
          : undefined,
        s.song.duet?.samples,
      )
      signal.throwIfAborted()
      const node = ctx.createBufferSource()
      node.buffer = ctx.createBuffer(1, samples.length, SR)
      node.buffer.getChannelData(0).set(samples)
      node.connect(ctx.destination)
      node.onended = () => {
        if (!signal.aborted) stop()
      }
      const start = ctx.currentTime + 0.02
      node.start(start)
      setReady(true)
      function tick() {
        if (signal.aborted) return
        if (cursor.current)
          cursor.current.style.left = clamp(((ctx.currentTime - start) / clipLength) * 100, 0, 100) + '%'
        frame = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      if (!signal.aborted) {
        stop()
        setNotice(ui('미리 듣기를 시작할 수 없습니다.'))
      }
    }
  }
  function slide(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId || near || busy) return
    update(dragBacking(d.start, ((e.clientX - d.x) * clipLength) / e.currentTarget.clientWidth, time, pin))
  }
  function listen(which: Preview, label: string) {
    const active = playing === which
    return (
      <button aria-pressed={active} onClick={() => preview(which)}>
        {active ? <Square /> : <Play />}
        {active ? (ready ? ui('중지') : ui('준비 중')) : label}
      </button>
    )
  }
  const show = playing === 'before' ? original : draft
  const enabled = duration >= 3
  return (
    <section className="bed-editor">
      <div className="bed-title">
        <div>
          <h3>{ui('반주 맞춤')}</h3>
          <small title={s.song.bedName}>{s.song.bedName ?? ui('트레이닝 반주')}</small>
        </div>
        <button className="auto-bed" onClick={busy ? stop : automatic}>
          {busy ? (
            <>
              <Square />
              {Math.round(progress * 100)}% · {ui('취소')}
            </>
          ) : (
            <>
              <WandSparkles />
              {ui('가이드에 자동 맞춤')}
            </>
          )}
        </button>
      </div>
      <fieldset disabled={busy}>
        <div className="bed-monitor">
          <div className="bed-scrub">
            <time>{seconds(time, true)}</time>
            <input
              type="range"
              aria-label={ui('함께 들을 위치')}
              aria-valuetext={seconds(time, true)}
              value={time}
              min={0}
              max={duration}
              step=".01"
              onChange={(e) => {
                stop()
                setTime(+e.target.value)
              }}
            />
            <time>{seconds(duration)}</time>
          </div>
          <div className="bed-lanes">
            <div>
              <span>{ui('가이드')}</span>
              <span>
                {ui('반주')} <ArrowLeftRight />
              </span>
            </div>
            <div className="bed-ruler">
              <Ribbon
                samples={guide.samples}
                duet={s.song.duet?.samples}
                from={from - guide.start}
                rate={1}
              />
              <div
                className="bed-drag"
                onPointerDown={(e) => {
                  if (near || busy || e.button !== 0 || !e.isPrimary) return
                  stop()
                  e.currentTarget.setPointerCapture(e.pointerId)
                  drag.current = { x: e.clientX, start: draft, id: e.pointerId }
                }}
                onPointerMove={slide}
                onLostPointerCapture={() => {
                  drag.current = null
                }}
              >
                <Ribbon
                  samples={source}
                  from={sourceAt(show, from) * s.tempo}
                  rate={show.rate * s.tempo}
                  bed
                />
              </div>
              <div className="bed-mark" style={{ left: ((time - from) / clipLength) * 100 + '%' }} />
              <div ref={cursor} hidden={!ready} className="bed-cursor" />
            </div>
          </div>
          <div className="bed-listen">
            {enabled && (
              <button
                aria-pressed={!!pin}
                onClick={() => {
                  stop()
                  setNotice('')
                  setPin(pin ? undefined : { time, source: sourceAt(draft, time) })
                }}
              >
                <PinIcon />
                {pin ? ui('해제') + ' ' + seconds(pin.time) : ui('여기 고정')}
              </button>
            )}
            {changed ? listen('before', ui('보정 전')) : listen('guide', ui('가이드만 듣기'))}
            {listen('after', changed ? ui('보정 후') : ui('함께 듣기'))}
          </div>
        </div>
        {notice ? (
          <div className="bed-status" role="status">
            {notice}
          </div>
        ) : (
          <small className="bed-tip">
            {pin
              ? near
                ? ui('고정한 곳에서 2초 이상 떨어진 위치로 이동하세요.')
                : ui('반주를 끌면 고정한 곳을 유지하며 속도를 맞춥니다.')
              : ui('아래 파형을 끌어 맞추세요.')}
          </small>
        )}
        <StartControl
          value={draft.offset}
          disabled={near}
          nudge={pin ? (delta) => update(dragBacking(draft, delta, time, pin)) : undefined}
          change={(offset) => update({ offset })}
        />
        <Adjust
          label={ui('속도')}
          value={100 * draft.rate}
          min={70}
          max={130}
          step={0.1}
          unit="%"
          change={(v) => update(pivot(v / 100, pin))}
        />
        <Adjust
          label={ui('키')}
          value={draft.key}
          min={-12}
          max={12}
          step={1}
          unit={ui('반음')}
          change={(key) => update({ key })}
        />
        <Adjust
          label={ui('미세 음정')}
          value={draft.cents}
          min={-50}
          max={50}
          step={1}
          unit="ct"
          change={(cents) => update({ cents })}
        />
        <div className="bed-done">
          <Command
            symbol="reset"
            label={ui('초기화')}
            onClick={() => {
              setPin(undefined)
              update({ offset: 0, key: s.key, rate: 1, cents: 0 })
            }}
          />
          {changed && (
            <Command
              symbol="undo"
              label={ui('되돌리기')}
              onClick={() => {
                setPin(undefined)
                update(original)
              }}
            />
          )}
          <Command
            symbol="accept"
            label={ui('완료')}
            className="primary"
            onClick={() => {
              stop()
              void s.applyBacking(draft)
            }}
          />
        </div>
      </fieldset>
    </section>
  )
}
