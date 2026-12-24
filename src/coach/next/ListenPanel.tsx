import { useState } from 'react'
import type { Segment } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { Num } from '../fields.tsx'
import { span, type ToolProps } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { bounds, soundRange } from './evaluations.ts'
export function ExampleRange({
  p,
  take,
  value,
  set,
  max = 30,
  within,
  anonymous = false,
}: {
  p: ToolProps
  take: Summary
  value?: Segment
  set: (v: Segment) => void
  max?: number
  within?: Segment
  anonymous?: boolean
}) {
  const [start, end] = within ?? bounds(take)
  const [a, b] = value ?? [start, Math.min(end, start + max)]
  const offset = anonymous ? start : 0
  const rel: Segment = [a - offset, b - offset]
  const valid = soundRange(take, [a, b], max) && a >= start && b <= end + 0.00001
  const name = '▶ ' + span(rel)
  return (
    <>
      <div className="fields">
        <Num
          title={tr('소리 시작 (초)', 'Sound start (s)', '音の開始 (秒)')}
          min={start - offset}
          max={end - offset - 0.05}
          step={0.01}
          value={rel[0]}
          set={(v) => {
            p.player.stop()
            const x = v + offset
            set([x, Math.min(end, x + max, Math.max(x + 0.05, b <= x ? x + max : b))])
          }}
        />
        <Num
          title={tr('소리 끝 (초)', 'Sound end (s)', '音の終了 (秒)')}
          min={rel[0] + 0.05}
          max={Math.min(end, a + max) - offset}
          step={0.01}
          value={rel[1]}
          set={(v) => {
            p.player.stop()
            set([a, v + offset])
          }}
        />
      </div>
      <div className="tools">
        <button disabled={!valid} onClick={() => p.player.play(name, [take], [a, b])}>
          {name}
        </button>
        <small>
          {tr('전체', 'Total', '全体')} {span([start - offset, end - offset])} · ≤ {max} s
        </small>
      </div>
    </>
  )
}
export function useExampleRange(t?: Summary, max = 30, initial?: Segment) {
  const [draft, change] = useState<{ id: string; range: Segment }>()
  if (!t) return {}
  const [a, b] = bounds(t)
  const r: Segment =
    draft?.id === t.id
      ? draft.range
      : initial && soundRange(t, initial, max)
        ? initial
        : [a, Math.min(b, a + max)]
  return { r, valid: soundRange(t, r, max), set: (range: Segment) => change({ id: t.id, range }) }
}
