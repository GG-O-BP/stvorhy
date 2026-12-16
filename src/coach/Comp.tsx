import { songTitle } from '../i18n/display.ts'
import { ui, format, locale } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { clamp, seconds, type Segment } from '../audio/core.ts'
import { read } from '../history.ts'
import { wave } from '../audio/mix.ts'
import { saveFile } from '../audio/io.ts'
import { assemble, envelope, replaceCut, type Cut } from './comp.ts'
import { isModel } from './book.ts'
import { Num, Box, type Props } from './fields.tsx'

type View = Props & { range: Segment }
export function Comp(p: View) {
  const [open, show] = useState(false)
  if (!p.s.coach.related.some((x) => !isModel(x) && !x.conditions?.mixed)) return null
  return (
    <Box
      title={ui('테이크 이어 붙이기')}
      detail={ui('같은 곡·키·속도의 녹음입니다. 편집본은 WAV로만 내보내며 평가에서 제외합니다.')}
    >
      <button aria-expanded={open} onClick={() => show(!open)}>
        {open ? ui('파형 접기') : ui('테이크 파형 열기')}
      </button>
      {open && <Editor {...p} />}
    </Box>
  )
}
function Editor({ s, range }: View) {
  const c = s.coach,
    b = c.book,
    source = s.song.uid!,
    tempo = c.tempo,
    key = c.key
  const rows = c.related.filter((x) => !isModel(x) && !x.conditions?.mixed).reverse()
  const comps = b.comps ?? [],
    list = comps.find((x) => x.source === source && x.tempo === tempo && x.key === key)
  const cuts = list?.cuts ?? []
  const [selection, pick] = useState<Segment>(range)
  const [window, zoom] = useState<Segment>([0, s.duration])
  const [paths, plot] = useState<Map<string, string>>(new Map())
  const [ms, fade] = useState(18)
  const [busy, lock] = useState(false),
    [undo, keep] = useState<Cut[][]>([])
  const [a, z] = window
  const drag = useRef<number | null>(null)
  const revision = rows.map((r) => r.id).join()
  const generation = useRef(0)
  const load = async (id: string) => {
    if (!rows.some((r) => r.id === id)) throw Error('해당 녹음을 찾지 못했습니다.')
    const track = (await read(id))?.student
    if (c.profile !== s.prefs.profile || (c.book !== b && !c.related.some((r) => r.id === id)) || !track)
      throw Error('녹음 정보를 다시 확인하세요.')
    return track
  }
  useEffect(() => {
    let live = true
    void (async () => {
      const next = new Map<string, string>()
      for (const r of rows) {
        const track = await load(r.id)
        if (!live) return
        next.set(r.id, envelope(track, window))
      }
      plot(next)
    })().catch((e) => {
      if (live) s.error(e)
    })
    return () => {
      live = false
      generation.current++
    }
  }, [revision, a, z])
  function update(next: Cut[], back = false) {
    if (c.update({ comps: [...comps.filter((x) => x !== list), { source, key, tempo, cuts: next }] }))
      keep(back ? undo.slice(0, -1) : [...undo.slice(-19), cuts])
  }
  const stamp = (r: Segment) => r.map((t) => seconds(t, true)).join(' – ')
  const name = (id: string) => {
    const i = rows.findIndex((r) => r.id === id)
    return rows[i]?.alias || ui('시도') + ' ' + (i + 1)
  }
  async function run(parts: Cut[], download = false) {
    const gen = ++generation.current
    lock(true)
    try {
      const result = await assemble(parts, load, ms)
      if (generation.current !== gen || source !== s.song.uid) return
      if (download) await saveFile(songTitle(s.song) + ui('-편집본.wav'), wave(result.samples), 'audio/wav')
      else s.playFiltered(result.samples, result.range)
    } catch (e) {
      s.error(e)
    } finally {
      lock(false)
    }
  }
  const coord = (n: number) => (100 * (n - a)) / (z - a)
  const position = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return a + (z - a) * clamp((e.clientX - r.left) / r.width, 0, 1)
  }
  const valid = selection[1] - selection[0] >= 0.04
  return (
    <>
      <p>
        {ui(
          '파형 위를 가로로 쓸어 범위를 정하세요. 다른 시도를 넣으면 겹친 부분만 교체됩니다. 빈 곳은 무음입니다.',
        )}
      </p>
      <div className="fields">
        {['편집 시작', '편집 끝'].map((title, i) => (
          <Num
            key={i}
            title={title}
            min={0}
            max={s.duration}
            step={0.001}
            value={selection[i]}
            set={(n) => pick(i ? [selection[0], n] : [n, selection[1]])}
          />
        ))}
        <Num title={ui('교차 길이 (ms)')} min={0} max={100} value={ms} set={fade} />
      </div>
      <div className="tools">
        <button onClick={() => zoom([0, s.duration])}>{ui('전체 파형')}</button>
        <button disabled={!valid} onClick={() => zoom(selection)}>
          {ui('선택 확대')}
        </button>
        <button onClick={() => pick(range)}>{ui('검토 범위 선택')}</button>
      </div>
      <small>
        {stamp(window)}　·　{rows.length}
        {ui('개 녹음')}
      </small>
      <div className="comp-stack">
        {rows.map((r, i) => {
          const bounds = r.conditions!.range
          const part: Segment = [Math.max(selection[0], bounds[0]), Math.min(selection[1], bounds[1])]
          const off = busy || part[1] - part[0] < 0.04
          return (
            <div key={r.id}>
              <div className="tools">
                <strong>{name(r.id)}</strong>
                <small>{new Date(r.created).toLocaleTimeString(locale)}</small>
                <button disabled={off} onClick={() => run([{ take: r.id, range: part }])}>
                  {format('시도 {} 듣기', i + 1)}
                </button>
                <button disabled={off} onClick={() => update(replaceCut(cuts, part, r.id))}>
                  {ui('시도')} {i + 1} {ui('넣기')}
                </button>
              </div>
              <svg
                viewBox="0 0 100 32"
                aria-label={name(r.id) + ' ' + ui('파형')}
                preserveAspectRatio="none"
                onPointerDown={(e) => {
                  if (e.isPrimary) {
                    drag.current = position(e)
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }
                }}
                onPointerCancel={() => {
                  drag.current = null
                }}
                onPointerMove={(e) => {
                  if (e.isPrimary && drag.current != null) {
                    const n = position(e)
                    pick([Math.min(drag.current, n), Math.max(drag.current, n)])
                  }
                }}
                onPointerUp={() => {
                  drag.current = null
                }}
              >
                {cuts
                  .filter((x) => x.take === r.id)
                  .map((x) => (
                    <rect
                      key={x.range[0]}
                      x={coord(x.range[0])}
                      width={coord(x.range[1]) - coord(x.range[0])}
                      height="32"
                      fill="#b3e8b4"
                    />
                  ))}
                <path
                  d={paths.get(r.id)}
                  stroke="#14564b"
                  fill="none"
                  transform="scale(.238095 1)"
                  strokeWidth=".92"
                />
                {valid && (
                  <rect
                    x={coord(selection[0])}
                    width={coord(selection[1]) - coord(selection[0])}
                    height="32"
                    fill="#2858b427"
                    stroke="#30497e"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>
            </div>
          )
        })}
      </div>
      <div className="tools">
        <button disabled={!valid || !cuts.length} onClick={() => update(replaceCut(cuts, selection))}>
          {ui('선택 구간 비우기')}
        </button>
        <button disabled={!undo.length} onClick={() => update(undo.at(-1)!, true)}>
          {ui('편집 취소')}
        </button>
        {s.filtered ? (
          <button onClick={() => s.stop()}>{ui('편집 재생 정지')}</button>
        ) : (
          <button className="primary" disabled={busy || !cuts.length} onClick={() => run(cuts)}>
            {ui('편집본 듣기')}
          </button>
        )}
        <button disabled={busy || !cuts.length} onClick={() => run(cuts, true)}>
          {ui('편집본 WAV')}
        </button>
      </div>
      {cuts.map((x) => (
        <div className="coach-item comp-cut" key={x.range[0]}>
          <button onClick={() => pick(x.range)}>
            {name(x.take)}　{stamp(x.range)}
          </button>
          <button onClick={() => update(cuts.filter((y) => y !== x))}>{ui('빼기')}</button>
        </div>
      ))}
    </>
  )
}
