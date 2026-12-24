import { Command } from '../Command.tsx'
import { songTitle } from '../i18n/display.ts'
import { ui, term } from '../i18n/index.ts'
import { useEffect, useMemo, useState } from 'react'
import { clamp, SR, seconds, type Segment } from '../audio/core.ts'
import { saveFile } from '../audio/io.ts'
import type { VowelPoint } from '../audio/vowels.ts'
import {
  checkGrid,
  parseGrid,
  formatGrid,
  fromLyrics,
  defaultTiers,
  scaleGrid,
  type Grid,
  type Entry,
  type Tier,
} from './textgrid.ts'
import { Num, Field, type Props } from './fields.tsx'

type View = Props & { range: Segment; set: (r: Segment) => void }
export function Annotations(p: View) {
  const [open, show] = useState(false)
  return (
    <details onToggle={(e) => show(e.currentTarget.open)}>
      <summary>{ui('TextGrid · 발음과 강사 주석')}</summary>
      {open && <Layers {...p} />}
    </details>
  )
}

function Layers({ s, range, set }: View) {
  const c = s.coach,
    source = s.song.uid!,
    grids = c.book.grids ?? [],
    saved = grids.find((x) => x.source === source)
  const grid = useMemo(
    () => (saved ? scaleGrid(saved.grid, 1 / c.tempo) : fromLyrics(s.song.lyrics?.cues ?? [], s.duration)),
    [saved, c.tempo, s.song.lyrics, s.duration],
  )
  // Imported and manually added tiers keep their names, including Korean ones.
  const displayTiers = grid.tiers.map((t, i) =>
    t.name === defaultTiers[i] ? { ...t, name: term(t.name) } : t,
  )
  const [layer, choose] = useState(0),
    [index, go] = useState(-1),
    [name, title] = useState(''),
    [text, label] = useState('')
  const [at, mark] = useState(range[0]),
    [end, finish] = useState(range[1])
  const [left, right] = range
  const tr = s.song.student ?? s.song.guide
  const [peaks, show] = useState<VowelPoint[]>()
  const gate = s.conditions?.gate ?? s.prefs.gate
  const [shift, offset] = useState(0)
  useEffect(() => {
    show(undefined)
    if (right - left > 12 || !tr || s.conditions?.mixed) return
    const lo = Math.max(0, Math.round((left - tr.start) * SR)),
      hi = Math.round((right - tr.start) * SR)
    if (lo >= hi || lo >= tr.samples.length) return
    const samples = tr.samples.slice(lo, hi)
    const w = new Worker(new URL('../audio/expert.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => show(data.paths?.[0] ?? [])
    w.onerror = () => show([])
    w.postMessage(
      {
        vowels: [
          {
            samples,
            frames: tr.frames.filter((f) => f.t >= left && f.t <= right),
            start: lo / SR + tr.start,
            gate,
          },
        ],
      },
      [samples.buffer],
    )
    return () => w.terminate()
  }, [left, right, tr, gate, s.conditions?.mixed])
  const tier = grid.tiers[layer],
    current = tier?.items[index],
    point = tier?.kind === 'TextTier'
  const commit = (next: Grid) => {
    try {
      const grid = checkGrid(scaleGrid(next, c.tempo))
      return c.update({ grids: [...grids.filter((x) => x.source !== source), { source, grid }] })
    } catch (e) {
      s.error(e)
      return false
    }
  }
  function select(n: number, i = -1) {
    choose(n)
    go(i)
    const v = grid.tiers[n]?.items[i]
    label(v?.text ?? '')
    mark(v?.a ?? left)
    finish(v?.b ?? right)
  }
  const save = (remove = false) => {
    if (!tier) return
    const e = { a: at, b: point ? at : end, text }
    const items = tier.items.filter((_, i) => i !== index)
    // A new interval can occupy an unlabelled part of an interval tier.
    if (!point && !remove) {
      for (let i = items.length - 1; i >= 0; i--) {
        const p = items[i]
        if (p.text || p.a >= end || p.b <= at) continue
        items.splice(i, 1)
        if (p.a < at) items.push({ ...p, b: at })
        if (p.b > end) items.push({ ...p, a: end })
      }
    }
    if (!remove) items.push(e)
    items.sort((a, b) => a.a - b.a)
    if (commit({ ...grid, tiers: grid.tiers.map((t, i) => (i === layer ? { ...t, items } : t)) })) {
      go(items.indexOf(e))
      if (remove) label('')
    }
  }
  function append(tiers: Tier[], domain: Segment = grid.domain) {
    if (
      commit({
        domain: [Math.min(domain[0], grid.domain[0]), Math.max(domain[1], grid.domain[1])],
        tiers: [...grid.tiers, ...tiers],
      })
    ) {
      select(grid.tiers.length)
      title('')
    }
  }
  const load = async (f: File) => {
    if (f.size > 8 * 1024 * 1024) throw Error('TextGrid 파일은 8MB까지 지원합니다.')
    const profile = c.profile
    const doc = scaleGrid(parseGrid(new Uint8Array(await f.arrayBuffer())), 1, shift)
    if (
      c.profile === profile &&
      s.song.uid === source &&
      saved === c.book.grids?.find((x) => x.source === source)
    )
      append(doc.tiers, doc.domain)
  }
  function download() {
    try {
      void saveFile(
        songTitle(s.song) + '.TextGrid',
        new TextEncoder().encode(formatGrid({ ...grid, tiers: displayTiers })),
        'text/plain',
      ).catch(s.error)
    } catch (e) {
      s.error(e)
    }
  }
  const x = (t: number) => (100 * (t - left)) / (right - left)
  const pick = (e: Entry) => {
    const a = Math.max(0, e.a - (e.a === e.b ? 0.25 : 0)),
      b = Math.min(s.duration, e.b + (e.a === e.b ? 0.4 : 0))
    if (b > a) set([a, b])
  }
  const visible = tier?.items.map((e, i) => ({ e, i })).filter(({ e }) => e.a <= right && e.b >= left) ?? []
  return (
    <>
      <p>
        {ui(
          '곡 전체를 기준으로 같은 시간축에 주석을 겹칩니다. 지도를 짚어 이동하고 아래에서 경계를 고치세요.',
        )}
      </p>
      <button
        className="overview-grid"
        aria-label={ui('전체 곡에서 검토 위치 이동')}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect(),
            w = right - left
          const pos = clamp(((e.clientX - rect.left) / rect.width) * s.duration - w / 2, 0, s.duration - w)
          set([pos, pos + w])
        }}
      >
        <i
          style={{ left: (left * 100) / s.duration + '%', width: ((right - left) * 100) / s.duration + '%' }}
        />
        {displayTiers
          .flatMap((t) =>
            t.items
              .filter((e) => e.a >= 0 && e.a <= s.duration)
              .slice(0, 500)
              .map((e) => e.a),
          )
          .map((a, i) => (
            <span key={i} style={{ left: (a * 100) / s.duration + '%' }} />
          ))}
      </button>
      <div className="tools">
        <button onClick={() => set([0, s.duration])}>{ui('곡 전체 보기')}</button>
        <button disabled={right - left < 0.15} onClick={() => set([left, (left + right) / 2])}>
          {ui('앞 절반 확대')}
        </button>
        <button disabled={right - left < 0.15} onClick={() => set([(left + right) / 2, right])}>
          {ui('뒤 절반 확대')}
        </button>
      </div>
      {tr && !s.conditions?.mixed && (
        <>
          <p>
            {s.demo ? ui('합성 예시') : tr === s.song.student ? ui('녹음') : ui('가이드')}{' '}
            {ui('· 음높이 / 음량 / F1·F2 추정 (0~4 kHz)')}
          </p>
          <svg
            className="grid-trace"
            viewBox="0 0 500 112"
            preserveAspectRatio="none"
            aria-label={ui('주석 기준 음향 곡선')}
          >
            {[36, 72].map((y) => (
              <path key={y} d={'M0 ' + y + ' H500'} stroke="#c9d5d2" />
            ))}
            {[0, 1, 2, 3].map((k) => {
              let last = -1
              const d = (k < 2 ? tr.frames : (peaks ?? []))
                .map((f) => {
                  if (f.t < left || f.t > right) return ''
                  const value =
                    'level' in f
                      ? k
                        ? 1 + f.level / 85
                        : Math.log2(f.hz / 50) / 5
                      : (k === 2 ? f.f1 : f.f2) / 4000
                  if (!Number.isFinite(value)) return ''
                  const cmd = f.t - last < 0.045 ? 'L' : 'M'
                  last = f.t
                  return (
                    cmd +
                    (5 * x(f.t)).toFixed(2) +
                    ' ' +
                    (34 + 36 * Math.min(2, k) - 32 * clamp(value, 0, 1)).toFixed(1)
                  )
                })
                .join('')
              return (
                <path
                  key={k}
                  d={d}
                  stroke={['#0d6352', '#145598', '#a34321', '#652d8b'][k]}
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={1.6}
                />
              )
            })}
            <path d={'M' + x(at) * 5 + ' 0v112'} stroke="#a34227" />
          </svg>
          {right - left > 12 ? (
            <small>{ui('포먼트는 12초 이하로 확대하세요.')}</small>
          ) : peaks && !peaks.length ? (
            <small>{ui('일치하는 포먼트 추정 없음')}</small>
          ) : null}
        </>
      )}
      <div className="grid-layers">
        {displayTiers.map((t, j) => (
          <div key={j} hidden={j !== layer && !t.items.length}>
            <small>
              {t.name} · {t.items.length}
            </small>
            <div>
              {t.items.map(
                (e, i) =>
                  e.a <= right &&
                  e.b >= left && (
                    <button
                      key={i}
                      title={e.text + ' ' + seconds(e.a, true)}
                      aria-label={t.name + ' ' + (i + 1) + ' ' + e.text}
                      aria-pressed={layer === j && index === i}
                      style={{
                        left: clamp(x(e.a), 0, 99) + '%',
                        width: Math.max(1, Math.min(100, x(e.b)) - Math.max(0, x(e.a))) + '%',
                      }}
                      onClick={() => select(j, i)}
                    >
                      {e.text}
                    </button>
                  ),
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="fields">
        <label>
          {ui('주석 층')}
          <select aria-label={ui('주석 층')} value={layer} onChange={(e) => select(+e.target.value)}>
            {displayTiers.map((t, i) => (
              <option value={i} key={i}>
                {t.name} · {t.kind === 'TextTier' ? ui('위치') : ui('구간')}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ui('표지')}
          <select aria-label={ui('표지')} value={index} onChange={(e) => select(layer, +e.target.value)}>
            <option value={-1}>{ui('새 표지')}</option>
            {visible.map(({ e, i }) => (
              <option key={i} value={i}>
                {seconds(e.a, true)} {e.text || ui('빈 구간')}
              </option>
            ))}
          </select>
        </label>
        <Field title={ui('표지 내용')} value={text} set={label} />
        <Num
          title={ui('표지 시각')}
          min={tier?.domain[0] ?? 0}
          max={tier?.domain[1] ?? s.duration}
          value={at}
          set={mark}
          step={0.001}
        />
        {!point && (
          <Num
            title={ui('표지 끝')}
            min={at}
            max={tier?.domain[1] ?? s.duration}
            value={end}
            set={finish}
            step={0.001}
          />
        )}
      </div>
      <div className="tools">
        <button disabled={!tier || (!point && at >= end)} onClick={() => save()}>
          {ui('표지 저장')}
        </button>
        {current && (
          <>
            <button onClick={() => pick(current)}>{ui('이 표지 확대')}</button>
            <button onClick={() => save(true)}>{ui('표지 삭제')}</button>
          </>
        )}
        <button onClick={() => select(layer)}>{ui('검토 구간 가져오기')}</button>
      </div>
      <details>
        <summary>{ui('층 추가와 파일 교환')}</summary>
        <Field title={ui('새 층 이름')} value={name} set={title} />
        <div className="tools">
          {(['TextTier', 'IntervalTier'] as const).map((kind) => (
            <button
              disabled={!name.trim()}
              key={kind}
              onClick={() => append([{ kind, items: [], domain: grid.domain, name: name.trim() }])}
            >
              {kind === 'TextTier' ? ui('위치 층 추가') : ui('구간 층 추가')}
            </button>
          ))}
          <Command
            symbol="delete"
            label={ui('선택한 층 삭제')}
            disabled={!tier}
            onClick={() => {
              if (commit({ ...grid, tiers: grid.tiers.filter((_, i) => i !== layer) })) select(0)
            }}
          />
        </div>
        <Num
          title={ui('가져올 주석 이동 (초)')}
          min={-36000}
          max={36000}
          step={0.001}
          value={shift}
          set={offset}
        />
        <label className="file">
          {ui('TextGrid 층 가져오기')}
          <input
            type="file"
            accept=".TextGrid,.textgrid"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void load(file).catch(s.error)
            }}
          />
        </label>
        <button onClick={download}>{ui('TextGrid 내보내기')}</button>
      </details>
    </>
  )
}
