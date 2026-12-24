import { useState, useMemo, useRef, useLayoutEffect, type KeyboardEvent, type PointerEvent } from 'react'
import { type Segment, type Song, clamp, noteName, seconds, SR } from '../../audio/core.ts'
import { record } from '../tools/Next.tsx'
import { type ToolProps, span, context, Choose, needGuide } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { count, lead, options, trace, scaffold, redraw, renderSketch, type Dot } from './sketch.ts'

type Line = (number | undefined)[]
const voices = () => [
  tr('원래 추정', 'Original estimate', '元の推定'),
  tr('그린 목표 · 합성 시범', 'Drawn goal · synthesis', '描いた目標・合成'),
  tr('내 소리', 'Recording', '自分の声'),
]
const position = (n: number) =>
  noteName(n) +
  ' ' +
  (Math.round((n - Math.round(n)) * 100) > 0 ? '+' : '') +
  Math.round((n - Math.round(n)) * 100) +
  ' ct'
const colors = ['#a9bbd4', '#6af2db', '#ffd071']
function Roll({
  lines,
  selected,
  range,
  center,
  put,
  back,
}: {
  lines: Line[]
  selected: number
  range: Segment
  center: number
  put: (value: number[], first: boolean) => void
  back: () => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [width, size] = useState(346)
  const [cursor, seek] = useState(Math.floor(count / 2))
  const [middle, adjust] = useState(Math.round(center))
  const points = lines[1] as number[]
  const stroke = useRef<{ id: number; start: Dot; points: number[] } | undefined>(undefined)
  useLayoutEffect(() => {
    const el = svg.current!
    const observer = new ResizeObserver(() => size(el.clientWidth || 346))
    observer.observe(el)
    size(el.clientWidth || 346)
    return () => observer.disconnect()
  }, [])
  const lo = clamp(middle - 6, 21, 96),
    hi = lo + 12,
    h = 262
  const x = (i: number) => 50 + ((width - 64) * i) / (count - 1)
  const y = (note: number) => 18 + ((hi - note) * (h - 48)) / (hi - lo)
  const toPoint = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      i: clamp(Math.round(((e.clientX - rect.left - 50) * (count - 1)) / (width - 64)), 0, count - 1),
      note: clamp(Math.round((hi - ((e.clientY - rect.top - 18) * (hi - lo)) / (h - 48)) * 10) / 10, lo, hi),
    }
  }
  const start = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button || stroke.current || !e.isPrimary) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    const dot = toPoint(e)
    const data = redraw(points, dot, dot)
    stroke.current = { id: e.pointerId, start: dot, points: data }
    seek(dot.i)
    put(data, true)
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const f = stroke.current
    if (!f || e.pointerId !== f.id) return
    const dot = toPoint(e)
    f.points = redraw(f.points, f.start, dot)
    f.start = dot
    seek(dot.i)
    put(f.points, false)
  }
  const stop = (e: PointerEvent<SVGSVGElement>, abort = false) => {
    if (stroke.current?.id !== e.pointerId) return
    if (!abort) move(e)
    stroke.current = undefined
    if (abort) back()
  }
  const edit = (k: number) => {
    const next = clamp(points[cursor] + k, 21, 108)
    const dot = { i: cursor, note: next }
    if (next < lo || next > hi) adjust(Math.round(next))
    put(redraw(points, dot, dot), true)
  }
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      seek(clamp(cursor + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 8 : 1), 0, count - 1))
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      edit((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1 : 0.1))
    else if (e.key === 'Home' || e.key === 'End') seek(e.key === 'Home' ? 0 : count - 1)
    else return
    e.stopPropagation()
    e.preventDefault()
  }
  const time = (i: number) => range[0] + ((range[1] - range[0]) * i) / (count - 1)
  const value = seconds(time(cursor), true) + ' · ' + position(points[cursor])
  const path = (line: Line) =>
    line
      .map((n, i) =>
        n == null
          ? ''
          : (line[i - 1] == null ? 'M' : 'L') +
            x(i).toFixed(2) +
            ' ' +
            y(clamp(n, lo - 0.55, hi + 0.55)).toFixed(2),
      )
      .join('')
  const hint = tr(
    '좌우로 시각, 위아래로 10센트씩 이동합니다. Shift와 함께 누르면 8칸 또는 반음씩 움직입니다.',
    'Left/right for time, up/down by 10 cents. Add Shift for 8 positions or one semitone.',
    '左右で時刻、上下で10セント。Shiftで8マスまたは半音ずつ。',
  )
  return (
    <>
      <svg
        role="slider"
        tabIndex={0}
        ref={svg}
        className="note-roll"
        aria-valuemin={21}
        aria-valuemax={108}
        aria-valuenow={+points[cursor].toFixed(2)}
        aria-valuetext={value}
        aria-orientation="vertical"
        aria-label={tr('한 음 그리기', 'Draw a note', '一音を描く') + ' · ' + hint}
        viewBox={'0 0 ' + width + ' ' + h}
        onKeyDown={key}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={(e) => stop(e)}
        onPointerCancel={(e) => stop(e, true)}
        onLostPointerCapture={(e) => stop(e, true)}
        style={{
          display: 'block',
          width: '100%',
          maxWidth: '100%',
          height: h,
          touchAction: 'none',
          userSelect: 'none',
          cursor: 'crosshair',
          background: '#101c33',
        }}
      >
        {Array.from({ length: 13 }, (_, i) => {
          const n = i + lo,
            lit = !noteName(n).includes('♯')
          return (
            <g key={i}>
              <rect x={0} width={width} y={y(n) - 8.6} height={17.2} fill={lit ? '#203149' : '#14223a'} />
              <rect
                x={0}
                width={lit ? 42 : 34}
                y={y(n) - 8.6}
                height={17.2}
                fill={lit ? '#f5f7fa' : '#0d1727'}
              />
              <text x={4} y={y(n) + 4} fill={lit ? '#172a42' : 'white'} fontSize={12}>
                {noteName(n)}
              </text>
            </g>
          )
        })}
        {[0, 16, 32, 48, 64].map((i) => (
          <line key={i} x1={x(i)} x2={x(i)} y1={9} y2={h - 22} stroke="#52647f" strokeDasharray="2 4" />
        ))}
        {[0, 1, 2]
          .filter((i) => i !== selected)
          .concat(selected)
          .map((i) => (
            <path
              d={path(lines[i])}
              key={i}
              fill="none"
              stroke={colors[i]}
              strokeWidth={i === selected ? 3.8 : 1.8}
              strokeDasharray={i === selected ? undefined : i === 0 ? '7 4' : '3 3'}
              strokeLinejoin="round"
              opacity={i === selected ? 1 : 0.64}
            />
          ))}
        <line x1={x(cursor)} x2={x(cursor)} y1={9} y2={h - 21} stroke="white" opacity={0.85} />
        <circle
          cx={x(cursor)}
          cy={y(clamp(points[cursor], lo, hi))}
          r={4.5}
          fill={colors[1]}
          stroke="#101c33"
          strokeWidth={2}
        />
        {[0, count - 1].map((i) => (
          <text x={x(i)} y={h - 6} key={i} fill="#d6e4f4" textAnchor={i ? 'end' : 'start'} fontSize={12}>
            {seconds(time(i), true)}
          </text>
        ))}
      </svg>
      <div className="tools">
        <strong aria-live="polite">{value}</strong>
        <button onClick={() => edit(-0.1)}>−10 ct</button>
        <button onClick={() => edit(0.1)}>+10 ct</button>
        <button disabled={lo === 21} onClick={() => adjust(middle - 5)}>
          {tr('낮은 건반', 'Lower keys', '低い鍵盤')}
        </button>
        <button disabled={hi === 108} onClick={() => adjust(middle + 5)}>
          {tr('높은 건반', 'Higher keys', '高い鍵盤')}
        </button>
      </div>
      <small>{hint}</small>
    </>
  )
}

type EditorProps = { p: ToolProps; root: Song; range: Segment; index: number; center: number; scope: Segment }
function Editor({ p, root, range: q, index, center, scope }: EditorProps) {
  const { s, player } = p,
    { song, c, voice, take } = context(p)
  const a = s.prefs.a4
  const active = c.sketch?.copy === song.uid ? c.sketch : undefined
  const estimate = useMemo(() => trace(root.guide, q, a), [root, q[0], q[1], a])
  const base = useMemo(() => scaffold(estimate, center), [estimate, center])
  const [points, write] = useState(active?.points ?? base)
  const [past, remember] = useState<number[][]>([])
  const [sel, pick] = useState(1)
  const [listening, hear] = useState(false)
  const name = tr('직접 그린 한 음 · 합성 시범', 'Drawn note · synthesized', '描いた音・合成見本')
  const v: Segment = active ? [lead, lead + q[1] - q[0]] : q
  const answer = useMemo(() => trace(voice, v, a), [voice, v[0], v[1], a])
  const hasVoice = !!voice && voice.start < v[1] && voice.start + voice.samples.length / SR > v[0]
  const changed = points.some((n, i) => n !== base[i])
  const put = (data: number[], first: boolean) => {
    if (first) {
      player.stop()
      remember((history) => [points, ...history.slice(0, 39)])
    }
    hear(false)
    write(data)
    pick(1)
  }
  const undo = () => {
    if (!past.length) return
    player.stop()
    write(past[0])
    remember(past.slice(1))
  }
  const synth = () => renderSketch({ range: q, points }, a, name)
  const play = (i: number) => {
    pick(i)
    hear(true)
    if (i === 1) {
      const copy = synth()
      player.play(voices()[1], [copy.guide!], [0, copy.duration])
    } else if (i === 0) player.play(voices()[0], [root.guide!], q)
    else if (voice) player.play(voices()[2], [voice], v)
  }
  const apply = () => {
    if (s.waiting || s.stage || s.liveOn) return
    player.stop()
    const copy = active && points === active.points ? song : synth()
    if (copy !== song) {
      if (active) c.before?.()
      c.practice(copy, s.prefs.bpm, true)
      c.sketch = { original: root, range: scope, index, points: [...points], copy: copy.uid! }
    }
    const r: Segment = [0, copy.duration]
    record({ ...p, r }, { tag: 'synth', values: [...points] }, { intent: '따라 부르기' }, r)
  }
  return (
    <>
      {active && (
        <div className="tool-callout">
          <b>{name}</b>
          {voice && take && (
            <small>
              {tr(
                '내 소리는 이 복사본에서 새로 녹음한 소리입니다.',
                'Recorded separately on the copy.',
                '自分の声は練習用コピーでの新しい録音です。',
              )}
            </small>
          )}
          <button
            onClick={() => {
              player.stop()
              c.before?.()
              if (s.song === root) c.browse('N144', scope)
            }}
          >
            {tr('원곡과 이전 결과로 복귀', 'Return to original and prior results', '元の曲と以前の結果へ')}
          </button>
        </div>
      )}
      <small>
        {tr(
          '고칠 부분만 끌어 그리거나 한 점을 누르세요. 원래 가이드와 평가 기록은 그대로 남습니다.',
          'Draw over a section or touch a point. Original guide and assessment stay intact.',
          '修正箇所をなぞるか一点をタップ。元のガイドと評価は維持されます。',
        )}
      </small>
      <Roll
        lines={[estimate, points, answer]}
        selected={sel}
        range={q}
        center={center}
        put={put}
        back={undo}
      />
      <div className="tools">
        {voices().map((name, i) => (
          <button key={i} aria-pressed={sel === i} disabled={i === 2 && !hasVoice} onClick={() => play(i)}>
            {listening && player.playing === name ? '■ ' : '▶ '}
            {name}
          </button>
        ))}
      </div>
      <div className="tools">
        <button disabled={!past.length} onClick={undo}>
          ↶ {tr('한 획 취소', 'Undo stroke', '一筆戻す')}
        </button>
        <button disabled={!changed} onClick={() => put(base, true)}>
          {tr('추정선으로 초기화', 'Reset to estimate', '推定に戻す')}
        </button>
        {[-1, 1].map((n) => (
          <button
            key={n}
            onClick={() =>
              put(
                points.map((x) => clamp(x + n, 21, 108)),
                true,
              )
            }
          >
            {n > 0 ? '+1' : '−1'} {tr('반음', 'st', '半音')}
          </button>
        ))}
      </div>
      <button className="primary" disabled={!changed && !active} onClick={apply}>
        ●{' '}
        {active
          ? tr('합성음에 다시 녹음', 'Record again', '合成音でもう一度')
          : tr('합성 시범 복사본으로 녹음', 'Record with synthetic copy', '合成見本のコピーで録音')}
      </button>
    </>
  )
}
export default function DrawNote(p: ToolProps) {
  const { r, s } = p,
    { song, guide, c } = context(p)
  const visit = c.sketch?.copy === song.uid ? c.sketch : undefined
  const root = visit?.original ?? song
  const region = visit?.range ?? r
  const [choice, set] = useState(visit?.index ?? 0)
  const notes = useMemo(
    () => options(root.guide?.frames ?? [], region, s.prefs.a4),
    [root, region[0], region[1], s.prefs.a4],
  )
  if (!guide) return needGuide()
  const [a, b] = region
  const fallback = { range: [a, Math.min(a + 12, b)] as Segment, center: 60 }
  const i = choice < 0 ? -1 : Math.min(choice, notes.length - 1),
    current = notes[i] ?? fallback
  if (current.range[1] - current.range[0] < 0.05)
    return (
      <p>
        {tr('조금 더 긴 구간을 고르세요.', 'Choose a longer section.', 'もう少し長い区間を選んでください。')}
      </p>
    )
  return (
    <>
      {!visit && (
        <Choose
          name={tr('고칠 음', 'Note to redraw', '描き直す音')}
          value={String(i)}
          set={(x) => {
            p.player.stop()
            set(+x)
          }}
          items={[
            ...notes.map((v, i): [string, string] => [
              String(i),
              i + 1 + ' · ' + noteName(v.center) + ' · ' + span(v.range),
            ]),
            ['-1', tr('직접 선택한 범위 · 최대 12초', 'Selection · up to 12 s', '選択範囲・最大12秒')],
          ]}
        />
      )}
      {!notes.length && (
        <small>
          {tr(
            '검출된 음이 없어 C4에서 시작합니다.',
            'No detected notes. Starting on C4.',
            '検出音なし。C4から始めます。',
          )}
        </small>
      )}
      <Editor
        p={p}
        root={root}
        range={current.range}
        index={i}
        center={current.center}
        scope={region}
        key={[song.uid, i, ...current.range, s.prefs.a4].join('/')}
      />
    </>
  )
}
