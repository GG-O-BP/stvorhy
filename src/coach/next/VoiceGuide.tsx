import { useLayoutEffect, useMemo, useRef } from 'react'
import { Check, Speech, Music2, MicVocal, Drum } from 'lucide-react'
import { SR, clamp } from '../../audio/core.ts'
import { tr } from '../tools/catalog.ts'
import type { ToolProps } from '../tools/shared.tsx'
import type { Attempt } from './voiceFocus.ts'

const modeIcon = { speak: Speech, rhythm: Drum, sing: Music2, solo: MicVocal }

export function LessonSteps({
  names,
  current,
  reviewed,
  change,
}: {
  names: string[]
  current: number
  reviewed: (i: number) => boolean | undefined
  change: (i: number) => void
}) {
  return (
    <div className="cv-steps" role="group" aria-label={tr('단계 이동', 'Go to a lesson', '課題を選択')}>
      {names.map((name, i) => {
        const done = reviewed(i)
        const title = [i + 1, name, done && tr('복습 완료', 'Reviewed', '復習済み')]
          .filter(Boolean)
          .join(' · ')
        return (
          <button
            key={i}
            title={title}
            aria-label={title}
            aria-current={current === i ? 'step' : undefined}
            data-done={!!done}
            onClick={() => change(i)}
          >
            {done && <Check size={13} strokeWidth={3} aria-hidden />}
            {(!done || current === i) && i + 1}
          </button>
        )
      })}
    </div>
  )
}

export function AttemptTitle({ attempt, side }: { attempt: Attempt; side: string }) {
  const Icon = modeIcon[attempt.mode]
  return (
    <b>
      <Icon size={18} aria-hidden />
      <span>
        {side} · {attempt.title}
      </span>
    </b>
  )
}

// These shapes illustrate the requested gesture, never measured audio.
// Compare the same vowel, volume envelope or spacing as the choice changes.
export function CueSketch({ axis, choice }: { axis: number; choice: number }) {
  const path = (d: string) => <path d={d} />
  const line = (d: string, width = 3) => (
    <path d={d} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
  )
  function gesture() {
    switch (axis) {
      case 0: {
        const w = [32, 14, 24][choice],
          h = [7, 14, 10][choice]
        return (
          <>
            <ellipse cx={40} cy={18} rx={w} ry={h} stroke="currentColor" strokeWidth={2.5} fill="none" />
            {line('M' + (40 - w + 4) + ' 18 Q40 ' + [25, 13, 18][choice] + ' ' + (40 + w - 4) + ' 18', 2)}
          </>
        )
      }
      case 1:
        return [0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={5 + i * 18}
            y={[15, 10, 13][choice]}
            width={14}
            height={[6, 16, 10][choice]}
            rx={3}
          />
        ))
      case 2:
        return (
          <>
            <path d="M3 18H77" stroke="currentColor" strokeDasharray="3 4" opacity=".6" />
            {line(
              ['M5 20Q16 20 23 11T40 7H75', 'M5 16Q16 16 23 25T40 29H75', 'M5 18Q15 14 24 18T45 18H75'][
                choice
              ],
              4,
            )}
          </>
        )
      case 3:
        return line(
          [
            'M4 22Q16 4 27 20T48 17T63 9L76 25',
            'M4 18Q14 13 26 18T49 18T76 19',
            'M4 24H22C33 24 29 5 40 5S47 24 58 24H76',
          ][choice],
          3.5,
        )
      case 4:
        return path(
          ['M3 18Q19 17 31 9T76 8V28Q43 30 31 27T3 18', 'M4 18L9 6L24 9H76V27H24L9 30Z', 'M4 18L74 5V31Z'][
            choice
          ],
        )
      case 5:
        return [0, 1, 2, 3].map((i) => (
          <g key={i}>
            <rect x={4 + i * 18} y={13} width={[10, 19, 15][choice]} height={10} rx={choice === 1 ? 2 : 5} />
            {choice === 2 && <rect x={4 + i * 18} y={8} width={3} height={20} rx={1} />}
          </g>
        ))
      case 6:
        return path(['M4 8H40L43 18L40 28H4Z', 'M4 8H22Q38 8 76 18Q38 28 22 28H4Z', 'M4 8H73V28H4Z'][choice])
    }
  }
  return (
    <svg className="cv-sketch" viewBox="0 0 80 36" fill="currentColor" aria-hidden>
      {gesture()}
    </svg>
  )
}

// One peak per bar, taken from the exact excerpt passed to the player.
// The playhead follows AudioContext, including the gap between two takes.
export function VoiceWave({
  audio,
  player,
  active,
  start = 0,
  compact = false,
}: {
  audio: Float32Array
  player: ToolProps['player']
  active: boolean
  start?: number
  compact?: boolean
}) {
  const head = useRef<SVGLineElement>(null)
  const width = compact ? 72 : 192
  const path = useMemo(() => {
    const bars = width / 3
    const peaks = Array.from({ length: bars }, (_, i) => {
      let peak = 0
      const end = Math.floor(((i + 1) * audio.length) / bars)
      for (let k = Math.floor((i * audio.length) / bars); k < end; k++)
        peak = Math.max(peak, Math.abs(audio[k]))
      return peak
    })
    const scale = 12 / Math.max(0.001, ...peaks)
    return peaks
      .map((v, i) => {
        const r = Math.max(0.55, scale * v)
        return 'M' + (2 + i * 3) + ' ' + (14 - r).toFixed(1) + 'v' + (r * 2).toFixed(1)
      })
      .join('')
  }, [audio, width])
  useLayoutEffect(() => {
    const node = head.current
    if (!active || !node) return
    let id = 0
    const tick = () => {
      const pos = ((player.elapsed() - start) * SR) / Math.max(1, audio.length)
      node.style.visibility = pos >= 0 && pos <= 1 ? 'visible' : 'hidden'
      node.setAttribute('transform', 'translate(' + clamp(pos, 0, 1) * width + ' 0)')
      if (pos <= 1) id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [active, audio, player, start, width])
  return (
    <svg className="cv-wave" viewBox={'0 0 ' + width + ' 28'} preserveAspectRatio="none" aria-hidden>
      <path d={path} stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
      {active && <line ref={head} y1={0} y2={28} stroke="#b04a0d" strokeWidth={4} />}
    </svg>
  )
}
