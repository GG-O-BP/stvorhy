import { Command } from '../Command.tsx'
import { format, ui, term } from '../i18n/index.ts'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { noteName, seconds, clamp } from '../audio/core.ts'
import { actions, type Pin, type Ink, type XY } from './page.ts'
import { Num, Pick, Field, type Props } from './fields.tsx'

const colors = ['#c52e3c', '#005cb0', '#ffc500']
export function PaperOverlay({
  s,
  id,
  page,
  count,
  ready,
  move,
  children,
}: Props & {
  id: string
  page: number
  count: number
  ready: boolean
  move: (page: number) => void
  children: ReactNode
}) {
  const c = s.coach,
    file = c.book.sheets.find((f) => f.id === id)!
  const [mode, tool] = useState('읽기'),
    [color, pen] = useState(0),
    [action, pick] = useState<Pin['action']>('기준음')
  const [name, label] = useState(''),
    [target, book] = useState(page),
    [note, sound] = useState(60),
    [bpm, tempo] = useState(s.prefs.bpm)
  const [start, from] = useState(c.range[0]),
    [end, until] = useState(c.range[1])
  const tasks = c.book.tasks.filter((t) => t.source === file.source)
  const [task, assign] = useState(tasks[0]?.id ?? '')
  const [zoom, enlarge] = useState(1)
  const drawing = useRef<{ id: number; points: XY[] } | undefined>(undefined)
  const [shared, share] = useState(true),
    [mine, view] = useState(true)
  const [preview, show] = useState<XY[]>([])
  const ink = file.ink ?? [],
    pins = file.pins ?? [],
    onPage = ink.filter((i) => i.page === page)
  const update = (ink: Ink[], pins: Pin[]) =>
    c.update({ sheets: c.book.sheets.map((x) => (x.id === id ? { ...x, ink, pins } : x)) })
  function position(e: PointerEvent<SVGSVGElement>): XY {
    const box = e.currentTarget.getBoundingClientRect()
    return [
      Math.round(10000 * clamp((e.clientX - box.left) / box.width, 0, 1)),
      Math.round(10000 * clamp((e.clientY - box.top) / box.height, 0, 1)),
    ]
  }
  function run(p: Pin) {
    if (p.action === '책갈피') {
      move(Math.min(count, p.value))
      return
    }
    if (p.action === '기준음') return void c.tones([p.value]).catch(s.error)
    if (p.action === '과제') {
      const t = tasks.find((x) => x.id === p.task)
      if (!t) return s.notify('연결한 과제를 찾을 수 없습니다.')
      return void c.openTask(t).catch(s.error)
    }
    if (p.action === '연습 구간') {
      if (p.value / c.tempo >= Math.min(s.duration, p.end / c.tempo))
        return s.notify('구간을 다시 지정하세요.')
      s.setLoop([p.value / c.tempo, Math.min(s.duration, p.end / c.tempo)], true)
      return
    }
    if (p.action === '메트로놈') s.set({ bpm: p.value, metronome: true })
    s.stop()
    s.seek((p.action === '메트로놈' ? p.end : p.value) / c.tempo)
    s.open(null)
    s.play()
  }
  const value =
    action === '책갈피' ? target : action === '기준음' ? note : action === '메트로놈' ? bpm : start * c.tempo
  const valid = action === '과제' ? !!task : action === '연습 구간' ? end - start >= 0.2 : true
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!ready || !e.isPrimary || e.button !== 0) return
    const point = position(e)
    if (mode === '버튼 배치') {
      if (!valid) return
      const title =
        name.trim().slice(0, 80) ||
        (action === '기준음'
          ? noteName(note)
          : action === '책갈피'
            ? format('{}쪽', target)
            : action === '메트로놈'
              ? bpm + ' BPM'
              : action + ' ' + seconds(start, true))
      if (
        update(ink, [
          ...pins,
          {
            title,
            point,
            page,
            value,
            action,
            end: (action === '메트로놈' ? start : end) * c.tempo,
            task: action === '과제' ? task : undefined,
          },
        ])
      )
        tool('읽기')
    } else if (mode === '필기') {
      view(true)
      e.currentTarget.setPointerCapture(e.pointerId)
      drawing.current = { id: e.pointerId, points: [point] }
    }
  }
  function drag(e: PointerEvent<SVGSVGElement>, stop = false) {
    const line = drawing.current
    if (!line || line.id !== e.pointerId) return
    const p = position(e),
      a = line.points.at(-1)!
    if (line.points.length < 6000 && (stop || Math.hypot(a[0] - p[0], a[1] - p[1]) > 7)) line.points.push(p)
    if (stop) {
      drawing.current = undefined
      show([])
      update([...ink, { page, color, points: line.points }], pins)
    } else show(line.points.slice())
  }
  function stroke(points: XY[], color: number) {
    return (
      <polyline
        points={points.join(' ')}
        vectorEffect="non-scaling-stroke"
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
        stroke={colors[color]}
        strokeWidth={(color === 2 ? 12 : 2) * zoom}
        opacity={color === 2 ? 0.42 : 1}
      />
    )
  }
  return (
    <>
      <div className="tools">
        {['읽기', '필기', '버튼 배치'].map((t) => (
          <button key={t} aria-pressed={mode === t} onClick={() => tool(t)}>
            {term(t)}
          </button>
        ))}
        <button onClick={() => enlarge((zoom % 3) + 1)}>
          {ui('확대')} {zoom}×
        </button>
      </div>
      {!!file.sharedInk?.length && (
        <div className="tools">
          <button aria-pressed={shared} onClick={() => share(!shared)}>
            {ui('받은 필기')}
          </button>
          <button aria-pressed={mine} onClick={() => view(!mine)}>
            {ui('내 필기')}
          </button>
        </div>
      )}
      {mode === '필기' && (
        <div className="tools">
          {['빨강', '파랑', '형광펜'].map((t, i) => (
            <button key={i} aria-pressed={color === i} onClick={() => pen(i)}>
              {term(t)}
            </button>
          ))}
          <Command
            symbol="undo"
            label={ui('마지막 획 지우기')}
            disabled={!onPage.length}
            onClick={() =>
              update(
                ink.filter((i) => i !== onPage.at(-1)),
                pins,
              )
            }
          />
        </div>
      )}
      {mode === '버튼 배치' && (
        <>
          <div className="fields">
            <Pick
              title={ui('악보 버튼 동작')}
              value={action}
              items={[...actions]}
              set={(x) => pick(x as Pin['action'])}
            />
            <Field title={ui('악보 버튼 이름')} value={name} set={label} />
            {action === '책갈피' ? (
              <Num title={ui('이동할 쪽')} min={1} max={count} value={target} set={book} />
            ) : action === '기준음' ? (
              <Num title={ui('기준음') + ' ' + noteName(note)} min={21} max={108} value={note} set={sound} />
            ) : action === '과제' ? (
              <label>
                {ui('연결할 과제')}
                <select value={task} onChange={(e) => assign(e.target.value)}>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.goal}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <Num
                  title={ui('연결할 시각')}
                  value={start}
                  set={from}
                  min={0}
                  max={s.duration}
                  step={0.01}
                />
                {action === '연습 구간' && (
                  <Num title={ui('구간 종료')} value={end} set={until} min={0} max={s.duration} step={0.01} />
                )}
                {action === '메트로놈' && (
                  <Num title={ui('재생 BPM')} value={bpm} set={tempo} min={40} max={220} />
                )}
              </>
            )}
          </div>
          <p>
            {valid
              ? ui('악보에서 버튼을 둘 위치를 누르세요.')
              : action === '과제'
                ? ui('먼저 이 곡에 과제를 만드세요.')
                : ui('구간은 0.2초 이상으로 설정하세요.')}
          </p>
        </>
      )}
      <div className="score-zoom">
        <div className="score-mark" style={{ width: zoom * 100 + '%' }}>
          {children}
          <svg
            aria-label={ui('악보 필기')}
            viewBox="0 0 10000 10000"
            preserveAspectRatio="none"
            style={{
              pointerEvents: mode === '읽기' ? 'none' : 'auto',
              touchAction: mode === '필기' ? 'none' : 'auto',
            }}
            onPointerDown={down}
            onPointerMove={(e) => drag(e)}
            onPointerUp={(e) => drag(e, true)}
            onPointerCancel={() => {
              drawing.current = undefined
              show([])
            }}
          >
            {shared &&
              file.sharedInk
                ?.filter((i) => i.page === page)
                .map((x, i) => <g key={'model' + i}>{stroke(x.points, x.color)}</g>)}
            {mine && onPage.map((x, i) => <g key={i}>{stroke(x.points, x.color)}</g>)}
            {!!preview.length && stroke(preview, color)}
          </svg>
          {mode === '읽기' &&
            pins
              .filter((p) => p.page === page)
              .map((p, i) => (
                <button
                  className="pinned-score"
                  key={i}
                  style={{
                    left: clamp(p.point[0] / 100, 5, 95) + '%',
                    top: clamp(p.point[1] / 100, 3, 97) + '%',
                  }}
                  title={term(p.action)}
                  onClick={() => run(p)}
                >
                  {p.title}
                </button>
              ))}
        </div>
      </div>
      {pins.length > 0 && (
        <details>
          <summary>
            {ui('악보 버튼')} {pins.length}
            {ui('개')}
          </summary>
          {pins.map((p, i) => (
            <div className="coach-item" key={i}>
              <button onClick={() => run(p)}>
                {p.page}
                {ui('쪽 ·')} {p.title} · {term(p.action)}
              </button>
              <Command
                symbol="delete"
                label={ui('버튼 삭제')}
                onClick={() =>
                  update(
                    ink,
                    pins.filter((x) => x !== p),
                  )
                }
              />
            </div>
          ))}
        </details>
      )}
    </>
  )
}
