import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Film,
  ImagePlus,
  ImageIcon,
  Minus,
  Plus,
  X,
} from 'lucide-react'
import { clamp, keyLabel, midi, type Segment } from './audio/core.ts'
import { tr } from './coach/tools/catalog.ts'
import { compactPitchQuery } from './charts/layout.ts'
import { adjustRange } from './charts/pitchRange.ts'
import { showsDeviation, type PitchBands } from './charts/pitch.ts'
import type { Studio } from './studio.ts'
import { format, ui } from './i18n/index.ts'

const compact = matchMedia(compactPitchQuery)
function subscribe(change: () => void) {
  compact.addEventListener('change', change)
  return () => compact.removeEventListener('change', change)
}
export function useCompactPitch() {
  return useSyncExternalStore(subscribe, () => compact.matches)
}

function minDeviation(height: number) {
  return clamp(Math.floor(height * 0.25), 24, 32)
}

export function visibleBands(s: Studio, h: number, small: boolean): PitchBands {
  const volume = s.conditions?.speech || s.pitchVolume
  const { level, deviation } = s.bandFractions
  return {
    level: !volume ? 0 : level ? Math.max(26, level * h) : small ? clamp(h * 0.12, 27, 58) : undefined,
    deviation: !s.pitchDeviation
      ? 0
      : deviation
        ? Math.max(minDeviation(h), deviation * h)
        : small
          ? clamp(h * 0.125, Math.min(h * 0.25, 34), 56)
          : clamp(h * 0.14, 32, 72),
  }
}

export function PitchTools({ s }: { s: Studio }) {
  const [open, show] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const manual = Array.isArray(s.pitchViewport) ? s.pitchViewport : undefined
  const locked = !!s.coach.book.pitchWindow
  const label = manual
    ? manual.map((n) => keyLabel(n, s.coach.naming)).join('–')
    : locked && !s.pitchViewport
      ? ui('고정 음역')
      : ui('전체 음역')
  function close() {
    show(false)
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const anchor = trigger.current!.getBoundingClientRect()
      const el = panel.current!
      const main = root.current!.closest('main')!.getBoundingClientRect()
      el.style.maxHeight = Math.max(90, main.height - 8) + 'px'
      el.style.left = clamp(anchor.left, 8, innerWidth - el.offsetWidth - 8) + 'px'
      el.style.top = clamp(anchor.bottom + 4, main.top + 4, main.bottom - el.offsetHeight - 4) + 'px'
    }
    place()
    window.addEventListener('resize', place)
    const observer = new ResizeObserver(place)
    observer.observe(root.current!.closest('main')!)
    return () => {
      window.removeEventListener('resize', place)
      observer.disconnect()
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) show(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  const update = (range?: Segment | 'full') => {
    s.pitchViewport = range
    s.emit()
  }
  function zoom(span: number) {
    const [lo, hi] = s.displayedRange
    const n = midi(s.frame?.hz || 0, s.prefs.a4)
    const center = Math.round(!manual && n >= lo && n <= hi ? n : (lo + hi) / 2)
    update(adjustRange([center, center], span))
  }
  const shift = (step: number) => {
    const [a, b] = s.displayedRange
    update(adjustRange([a + step, b + step], b - a))
  }
  const span = manual && manual[1] - manual[0]
  const pitch = s.layout === 'pitch'
  const compare = showsDeviation(s, (!pitch && !s.song.duet) || s.pitchGuide, !pitch || s.pitchVoice)
  return (
    <div className="pitch-tools" ref={root}>
      <button
        type="button"
        ref={trigger}
        className="pitch-range"
        title={ui('세로 음역')}
        aria-label={ui('세로 음역')}
        aria-expanded={open}
        data-manual={!!manual}
        onClick={() => show(!open)}
      >
        <ArrowUpDown />
        <span>{manual || locked ? label : null}</span>
        <ChevronDown />
      </button>
      {!s.pitchBackground && s.library?.state === 'saved' && !s.conditions?.speech && (
        <button
          type="button"
          className="video-toggle"
          aria-label={ui('배경 추가')}
          title={ui('배경 추가')}
          disabled={s.liveOn || !!s.waiting}
          onClick={() => s.open('background')}
        >
          <ImagePlus aria-hidden="true" />
        </button>
      )}
      {s.pitchBackground && (
        <button
          type="button"
          className="video-toggle"
          aria-label={s.pitchBackground.image ? ui('배경 이미지') : ui('배경 영상')}
          title={s.pitchBackground.image ? ui('배경 이미지') : ui('배경 영상')}
          aria-pressed={s.showBackground}
          onClick={() => {
            s.showBackground = !s.showBackground
            s.emit()
          }}
        >
          {s.pitchBackground.image ? <ImageIcon aria-hidden="true" /> : <Film aria-hidden="true" />}
        </button>
      )}
      {open && (
        <div ref={panel} className="range-panel" role="group" aria-label={ui('세로 음역')}>
          <div className="range-title">
            <b>{ui('세로 음역')}</b>
            <strong>{label}</strong>
            <button title={ui('닫기')} onClick={close}>
              <X />
            </button>
          </div>
          <div className="range-options">
            <button
              aria-pressed={!manual && (!locked || !!s.pitchViewport)}
              onClick={() => update(locked ? 'full' : undefined)}
            >
              {ui('전체 음역')}
            </button>
            {locked && (
              <button aria-pressed={!s.pitchViewport} onClick={() => update()}>
                {ui('고정 음역')}
              </button>
            )}
            {[1, 2].map((n) => (
              <button key={n} aria-pressed={span === n * 12} onClick={() => zoom(12 * n)}>
                {format('{}옥타브', n)}
              </button>
            ))}
          </div>
          <div className="range-options">
            <button
              title={ui('세로 축소')}
              disabled={span === 87}
              onClick={() => zoom(s.displayedRange[1] - s.displayedRange[0] + 2)}
            >
              <Minus />
            </button>
            <button
              title={ui('세로 확대')}
              disabled={span === 5}
              onClick={() => zoom(s.displayedRange[1] - s.displayedRange[0] - 2)}
            >
              <Plus />
            </button>
            <button title={ui('음역 내리기')} disabled={manual?.[0] === 21} onClick={() => shift(-1)}>
              <ArrowDown />
            </button>
            <button title={ui('음역 올리기')} disabled={manual?.[1] === 108} onClick={() => shift(1)}>
              <ArrowUp />
            </button>
          </div>
          <div className="range-options textures">
            {(['breath', 'ribbon', 'grain', 'line'] as const).map((kind, i) => {
              const label = [
                tr('번짐', 'Glow', '光'),
                tr('폭', 'Width', '幅'),
                tr('입자', 'Dots', '粒'),
                tr('선', 'Line', '線'),
              ][i]
              return (
                <button
                  key={kind}
                  aria-label={label}
                  title={label}
                  aria-pressed={s.pitchInk === kind}
                  onClick={() => {
                    s.pitchInk = kind
                    s.emit()
                  }}
                >
                  <svg viewBox="0 0 52 28" aria-hidden="true">
                    {Array.from({ length: 25 }, (_, j) => {
                      const v = 2 + 10 * Math.sin((Math.PI * j) / 24) ** 2
                      return (
                        <path
                          key={j}
                          d={'M' + (2 + 2 * j) + ' ' + (14 - v) + 'v' + 2 * v}
                          stroke="currentColor"
                          strokeWidth={i === 1 ? 2 : 1}
                          opacity={[0.55, 0.48, 0.8, 0][i]}
                          strokeDasharray={i === 2 ? '1 2' : undefined}
                        />
                      )
                    })}
                    <path stroke="currentColor" strokeWidth="2" d="M0 14H52" />
                  </svg>
                </button>
              )
            })}
          </div>
          <p>{ui('두 손가락으로 확대하고 위아래로 끌어 음역을 옮기세요.')}</p>
          {s.pitchBackground && s.library?.state === 'saved' && (
            <button
              className="background-change"
              type="button"
              disabled={s.liveOn || !!s.waiting}
              onClick={() => {
                close()
                s.open('background')
              }}
            >
              <ImagePlus aria-hidden="true" />
              {ui('배경 변경')}
            </button>
          )}
          {s.pitchBackground && s.showBackground && (
            <label className="video-level">
              {s.pitchBackground.image ? ui('배경 이미지 밝기') : ui('배경 영상 밝기')}
              <input
                type="range"
                min={10}
                max={44}
                step={2}
                value={s.backgroundOpacity}
                aria-label={s.pitchBackground.image ? ui('배경 이미지 밝기') : ui('배경 영상 밝기')}
                onChange={(e) => {
                  s.backgroundOpacity = e.target.valueAsNumber
                  s.emit()
                }}
              />
              <span>{s.backgroundOpacity}%</span>
            </label>
          )}
          <div className="range-options">
            {compare && (
              <button
                aria-pressed={s.pitchDeviation}
                onClick={() => {
                  s.pitchDeviation = !s.pitchDeviation
                  s.emit()
                }}
              >
                {ui('음정 편차')}
              </button>
            )}
            <button
              aria-pressed={s.pitchVolume}
              onClick={() => {
                s.pitchVolume = !s.pitchVolume
                s.emit()
              }}
            >
              {ui('볼륨 그래프')}
            </button>
            <button
              onClick={() => {
                s.bandFractions = {}
                s.pitchVolume = false
                s.pitchInk = 'breath'
                s.pitchDeviation = true
                s.backgroundOpacity = 32
                update()
              }}
            >
              {ui('초기화')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function BandHandle({
  s,
  band,
  top,
  size,
  height,
  limit,
}: {
  s: Studio
  band: keyof PitchBands
  top: number
  size: number
  height: number
  limit: number
}) {
  const start = useRef<{ y: number; size: number } | undefined>(undefined)
  const min = band === 'level' ? 26 : minDeviation(height)
  const max = Math.round(limit)
  if (size < min || max <= min) return null
  const resize = (px: number) => {
    s.bandFractions = { ...s.bandFractions, [band]: clamp(px, min, max) / height }
    s.emit()
  }
  const title = band === 'level' ? ui('볼륨 그래프 높이') : ui('음정 편차 높이')
  return (
    <div
      className="band-handle"
      role="slider"
      tabIndex={0}
      style={{ top }}
      aria-label={title}
      title={title}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(size)}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        start.current = { y: e.clientY, size }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (start.current && e.isPrimary) resize(start.current.size + start.current.y - e.clientY)
      }}
      onLostPointerCapture={() => {
        start.current = undefined
      }}
      onKeyDown={(e) => {
        const next = { ArrowUp: size + 6, ArrowDown: size - 6, Home: min, End: max }[e.key]
        if (next == null) return
        e.preventDefault()
        resize(next)
      }}
    />
  )
}
