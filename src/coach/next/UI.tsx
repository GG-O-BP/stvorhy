import { useState, useEffect } from 'react'
import { type Segment, type Song, clamp } from '../../audio/core.ts'
import { read, type Summary } from '../../history.ts'
import { context, Choose, span, type ToolProps } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { record } from '../tools/Next.tsx'
import { term } from '../../i18n/index.ts'

type Point = { t: number; y: number }
export function Plot({
  lines,
  range: [a, b],
  marks = [],
  bounds,
  unit = '',
  description,
  gap = 0.05,
}: {
  lines: Point[][]
  range: Segment
  marks?: number[]
  bounds?: Segment
  unit?: string
  description: string
  gap?: number
}) {
  let min = Infinity,
    max = -Infinity
  for (const line of lines)
    for (const { t, y } of line)
      if (t >= a && t <= b && Number.isFinite(y)) {
        min = Math.min(min, y)
        max = Math.max(max, y)
      }
  if (!Number.isFinite(min) || !(b > a)) return null
  const [lo, hi] = bounds ?? [Math.floor(min), Math.max(Math.floor(min) + 1, Math.ceil(max))]
  const x = (time: number) => 39 + 316 * clamp((time - a) / (b - a), 0, 1)
  const y = (v: number) => 97 - 82 * clamp((v - lo) / (hi - lo), 0, 1)
  return (
    <svg viewBox="0 0 360 112" className="tool-trace" role="img" aria-label={description}>
      {[lo, hi].map((v) => (
        <g key={v}>
          <path d={'M39 ' + y(v) + 'h317'} stroke="#adc5c1" />
          <text x={1} y={y(v) + 3} fontSize={11}>
            {Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 0.01)
              ? v.toExponential(1).replace('e+', 'e')
              : +v.toPrecision(4)}
            {unit}
          </text>
        </g>
      ))}
      {lo < 0 && hi > 0 && <path d={'M39 ' + y(0) + 'h317'} stroke="#839493" strokeDasharray="2 3" />}
      {marks
        .filter((t) => t >= a && t <= b)
        .map((t, i) => (
          <path
            key={i}
            d={'M' + x(t) + ' 6v98'}
            stroke={i % 2 ? '#8c4c94' : '#b44b15'}
            strokeDasharray={i ? '2 2' : '4 2'}
          />
        ))}
      {lines.map((line, i) => {
        let prev = -Infinity
        const path = line
          .map((p) => {
            if (!Number.isFinite(p.y) || p.t < a || p.t > b) {
              prev = -Infinity
              return ''
            }
            const op = !Number.isFinite(prev) || p.t - prev > gap ? 'M' : 'L'
            prev = p.t
            return op + x(p.t).toFixed(2) + ',' + y(p.y).toFixed(2)
          })
          .join('')
        const color = ['#08634f', '#6b489d', '#be4e12', '#255688'][i % 4]
        return (
          <g key={i}>
            <path
              data-series={i}
              fill="none"
              d={path}
              stroke={color}
              strokeWidth={i ? 1.7 : 2.4}
              strokeDasharray={i === 1 ? '5 2' : undefined}
            />
            {line.length <= 80 &&
              line.map((p, j) =>
                p.t >= a && p.t <= b && Number.isFinite(p.y) ? (
                  <circle key={j} cx={x(p.t)} cy={y(p.y)} r={2} fill={color} />
                ) : null,
              )}
          </g>
        )
      })}
    </svg>
  )
}
export const takeLabel = (t: Summary) =>
  [t.alias ?? t.title, term(t.role ?? '수강생'), new Date(t.created).toLocaleString()].join(' · ')
export function useRecording(
  p: ToolProps,
  initial: string,
  rows: Summary[],
  label = tr('비교할 녹음', 'Compare with', '比較する録音'),
  allowGuide = false,
) {
  const [choice, pick] = useState(initial)
  const [ready, set] = useState<{ id: string; song: Song }>()
  const id = rows.some((e) => e.id === choice) ? choice : allowGuide ? '' : rows[0]?.id
  const { s } = p,
    { c, song } = context(p)
  useEffect(() => {
    let live = true
    if (id)
      void read(id)
        .then((data) => {
          if (live && data) set({ id, song: data })
        })
        .catch(s.error)
    return () => {
      live = false
    }
  }, [id, c.profile])
  const other = !id && allowGuide ? song.guide : ready && id === ready.id ? ready.song.student : undefined
  const take = rows.find((e) => e.id === id)
  const items: [string, string][] = rows.map((e) => [e.id, takeLabel(e)])
  if (allowGuide) items.unshift(['', tr('현재 가이드', 'Current guide', '現在のガイド')])
  const menu = items.length ? (
    <Choose
      name={label}
      items={items}
      value={id ?? ''}
      set={(k) => {
        p.player.stop()
        pick(k)
      }}
    />
  ) : null
  return {
    menu,
    take,
    other,
    id,
    choose: pick,
    cues: ready && id === ready.id ? ready.song.lyrics?.cues : undefined,
  }
}
export const overlap = ([x, y]: Segment, [a, b]: Segment) => x < b && y > a
export function Retry({ p, text, r }: { p: ToolProps; text?: string; r?: Segment }) {
  return (
    <button onClick={() => record(p, { tag: '●', text: text ?? '' }, {}, r ?? p.r)}>
      ● {text ?? tr('이 구간 다시 부르기', 'Sing this section again', 'この区間を歌い直す')} {r && span(r)}
    </button>
  )
}
