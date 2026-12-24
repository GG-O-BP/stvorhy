import { tr } from './tools/catalog.ts'
import { csv } from './next/instruments.ts'
import { songTitle } from '../i18n/display.ts'
import { ui, format, locale } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { clamp, seconds, type Segment } from '../audio/core.ts'
import { read } from '../history.ts'
import { wave } from '../audio/mix.ts'
import { saveFile } from '../audio/io.ts'
import { assemble, envelope, replaceCut, boundary, restorePiece, type Cut, type Fade } from './comp.ts'
import { isModel } from './book.ts'
import { Num, Box, type Props } from './fields.tsx'

type View = Props & { range: Segment; player?: import('./tools/shared.tsx').ToolProps['player'] }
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
export function Editor({ s, range, player }: View) {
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
  const [setup, setSetup] = useState<Fade>(list?.fade ?? { ms: 18, balance: 50, margin: 0.32 })
  const { ms, balance, margin } = setup
  useEffect(() => {
    pick(range)
  }, [range[0], range[1]])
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
  const save = (next: Cut[], fade: Fade) =>
    c.update({ comps: [...comps.filter((x) => x !== list), { source, key, tempo, cuts: next, fade }] })
  function configure(settings: Partial<Fade>) {
    const chosen = { ...setup, ...settings }
    player?.stop()
    if (!list || save(cuts, chosen)) setSetup(chosen)
  }
  function update(next: Cut[], back = false) {
    player?.stop()
    if (save(next, setup)) keep(back ? undo.slice(0, -1) : [...undo.slice(-19), cuts])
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
      const result = await assemble(parts, load, ms, balance / 100)
      if (generation.current !== gen || source !== s.song.uid) return
      if (download) await saveFile(songTitle(s.song) + ui('-편집본.wav'), wave(result.samples), 'audio/wav')
      else if (player)
        player.play(ui('편집본 듣기') + ' ' + stamp(result.range), [result.samples], result.range)
      else s.playFiltered(result.samples, result.range)
    } catch (e) {
      s.error(e)
    } finally {
      lock(false)
    }
  }
  const saveList = () => {
    const out = csv([
      [
        'take',
        'from_s',
        'to_s',
        'key_st',
        'tempo_factor',
        'fade_left_limit_ms',
        'fade_right_limit_ms',
        'take_time',
      ],
      ...cuts.map((x) => [
        name(x.take),
        ...x.range,
        key,
        tempo,
        (ms * balance) / 100,
        (ms * (100 - balance)) / 100,
        rows.find((v) => v.id === x.take)?.created,
      ]),
    ])
    void saveFile('Stvorhy-comp.csv', new TextEncoder().encode(out), 'text/csv').catch(s.error)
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
        {[ui('편집 시작'), ui('편집 끝')].map((title, i) => (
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
        <Num title={ui('교차 길이 (ms)')} min={0} max={100} value={ms} set={(ms) => configure({ ms })} />
        <Num
          title={tr('경계 앞 비율 (%)', 'Before cut (%)', '境界の前 (%)')}
          min={0}
          max={100}
          value={balance}
          set={(balance) => configure({ balance })}
        />
        <Num
          title={tr('들어볼 양쪽 여유 (초)', 'Preview handles (s)', '前後の試聴 (秒)')}
          min={0.05}
          max={3}
          step={0.01}
          value={margin}
          set={(margin) => configure({ margin })}
        />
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
      {!!cuts.length && (
        <button onClick={saveList}>↓ {tr('조합 출처표', 'Source list', '編集元一覧')} CSV</button>
      )}
      {cuts.map((x, i) => {
        const t = x.range[0]
        const u = rows.find((r) => r.id === cuts[i - 1]?.take)?.conditions?.range,
          v = rows.find((r) => r.id === x.take)?.conditions?.range
        const edge = u && v && boundary(cuts, i, t, u, v)
        const prior = undo
          .slice()
          .reverse()
          .find((history) => JSON.stringify(restorePiece(cuts, history, x.range)) !== JSON.stringify(cuts))
        return (
          <div key={i} className="tool-line">
            {edge && u && v && (
              <>
                <small>
                  {name(cuts[i - 1].take)} → {name(x.take)} ·{' '}
                  {tr('겹칠 여유', 'Available handles', '前後余裕')} {Math.max(0, t - v[0]).toFixed(3)} /{' '}
                  {Math.max(0, u[1] - t).toFixed(3)} s
                </small>
                <div className="tools">
                  <Num
                    title={tr('교체 지점 (초)', 'Cut time (s)', '切替点 (秒)')}
                    min={edge.lo}
                    max={edge.hi}
                    value={t}
                    step={0.001}
                    set={(n) => update(boundary(cuts, i, n, u, v)!.next)}
                  />
                  <button
                    disabled={busy}
                    onClick={() =>
                      run([
                        { take: cuts[i - 1].take, range: [Math.max(t - margin, cuts[i - 1].range[0]), t] },
                        { take: x.take, range: [t, Math.min(t + margin, x.range[1])] },
                      ])
                    }
                  >
                    ▶ {tr('경계만', 'Boundary', '境界のみ')}
                  </button>
                </div>
              </>
            )}
            <div className="coach-item comp-cut" key={x.range[0]}>
              <button onClick={() => pick(x.range)}>
                {name(x.take)}　{stamp(x.range)}
              </button>
              <button onClick={() => update(cuts.filter((y) => y !== x))}>{ui('빼기')}</button>
              {prior && (
                <button onClick={() => update(restorePiece(cuts, prior, x.range))}>
                  {tr('이 조각만 복원', 'Restore this piece', 'この部分のみ復元')}
                </button>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}
