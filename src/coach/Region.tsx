import { csvHeader } from '../i18n/csv.ts'
import { songTitle } from '../i18n/display.ts'
import { ui, term } from '../i18n/index.ts'
import { useEffect, useMemo, useState } from 'react'
import { SR, clamp, seconds, type Segment, type Track } from '../audio/core.ts'
import { saveFile } from '../audio/io.ts'
import { wave } from '../audio/mix.ts'
import { isolate, measureRegion } from '../audio/region.ts'
import { Num, type Props } from './fields.tsx'
import { guideColor, priorColor, voiceColor } from '../charts/pitch.ts'
const modes = ['장기 평균 스펙트럼', '배음 궤적', '대역 에너지']
export function Region({ s, n }: { n: number } & Props) {
  const [visible, show] = useState(false)
  return (
    <details id="lab-region" className="more region-panel" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>{ui('구간 스펙트럼 · 배음 추적과 필터 청취')}</summary>
      {visible &&
        (s.liveOn ? <p>{ui('녹음이 끝나면 같은 범위에서 비교할 수 있습니다.')}</p> : <Inspect s={s} n={n} />)}
    </details>
  )
}
function Inspect({ s, n }: { n: number } & Props) {
  const colors = [s.comparison ? priorColor : guideColor, voiceColor]
  const c = s.coach
  const a = s.comparison ?? s.song.guide,
    b = s.song.student
  const [mode, choose] = useState(0)
  const [low, setLow] = useState(1500),
    [high, setHigh] = useState(4000),
    [partial, harmonic] = useState(2)
  const [filter, select] = useState(false)
  const [left, right] = c.range
  const [peak, point] = useState<number>()
  const gate = s.current?.conditions?.gate ?? s.prefs.gate
  const start = left,
    end = Math.min(left + 45, right)
  const range: Segment = [start, end]
  const cfg = { low, high, n, partial, gate }
  const streams = [a, b]
  const names = [s.comparison ? c.comparisonName || '비교' : '가이드', s.demo ? '예시' : '녹음']
  const result = useMemo(
    () => streams.map((tr) => tr && measureRegion(tr, range, cfg)),
    [a, b, left, right, low, high, n, gate],
  )
  const band = mode === 0
  const data = result.map((x) =>
    !x
      ? []
      : band
        ? x.levels.slice(0, Math.ceil((10000 * n) / SR)).map((db, i) => ({ at: (i * SR) / n, db }))
        : x.points.map((d) => ({ at: d.t, db: mode === 1 ? d.harmonics[partial - 1] : d.band })),
  )
  const coord = (x: number) => (band ? x / 10000 : (x - start) / (end - start))
  const pos = peak ?? (band ? (low + high) / 2 : start)
  const overlap = [
    Math.max(start, a?.start ?? start, b?.start ?? start),
    Math.min(end, ...streams.flatMap((t) => (t ? [t.start + t.samples.length / SR] : []))),
  ]
  const listen = async (track: Track, download: boolean) => {
    const samples = isolate(track, range, cfg, filter)
    if (download)
      return saveFile(
        songTitle(s.song) + '-' + (filter ? 'H' + partial : low + '-' + high + 'Hz') + '.wav',
        wave(samples),
        'audio/wav',
      )
    s.playFiltered(samples, range)
  }
  useEffect(() => {
    point(undefined)
  }, [mode, start, end])
  const exportData = () => {
    const rows = [
      csvHeader(
        'track,from_s,to_s,fft,gate_dBFS,low_Hz,high_Hz,axis,position,dB,partial',
        s.prefs.technicalCsv,
      ),
    ]
    for (const [i, stream] of data.entries())
      for (const p of stream)
        if (Number.isFinite(p.db))
          rows.push(
            [
              i ? 'B' : 'A',
              start,
              end,
              n,
              gate,
              low,
              high,
              band ? 'Hz' : 's',
              p.at,
              p.db,
              mode === 1 ? partial : '',
            ].join(','),
          )
    void saveFile(
      songTitle(s.song) + ui('-구간.csv'),
      new TextEncoder().encode(rows.join('\n')),
      'text/csv',
    ).catch(s.error)
  }
  return (
    <div className="region">
      <div className="row">
        {modes.map((name, i) => (
          <button key={i} className="mini" aria-pressed={mode === i} onClick={() => choose(i)}>
            {term(name)}
          </button>
        ))}
      </div>
      <p>
        {seconds(start, true)} — {seconds(end, true)} · {n} FFT · Hann · {gate} {ui('dBFS 이상')}{' '}
        {right > end ? ' ' + ui('· 앞 45초만 분석') : ''}
      </p>
      {a && b && (overlap[0] > start + 0.01 || overlap[1] < end - 0.01) && (
        <p>
          {ui('두 소리의 범위가 다릅니다.')}{' '}
          {overlap[0] >= overlap[1]
            ? ui('겹치는 구간이 없습니다.')
            : ui('공통 구간') + ' ' + overlap.map((v) => seconds(v, true)).join(' — ')}
        </p>
      )}
      <div className="scope">
        <div aria-hidden="true" className="region-gain">
          {[0, -25, -50, -75, -100].map((d) => (
            <span key={d} style={{ top: ((12 - 1.54 * d) / 184) * 100 + '%' }}>
              {d}
            </span>
          ))}
        </div>
        <svg
          className="region-chart"
          onPointerDown={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const x = clamp((e.clientX - box.left) / box.width, 0, 1)
            point(band ? x * 10000 : start + x * (end - start))
          }}
          viewBox="0 0 740 184"
          preserveAspectRatio="none"
          role="img"
          aria-label={term(modes[mode])}
        >
          {[0, -25, -50, -75, -100].map((d) => (
            <g key={d}>
              <line x1="0" y1={12 - 1.54 * d} x2="740" y2={12 - 1.54 * d} stroke="#394644" />
            </g>
          ))}
          {band && (
            <rect
              x={740 * coord(low)}
              y="0"
              width={(740 * (high - low)) / 10000}
              height="184"
              fill="#b2e78516"
            />
          )}
          {data.map((stream, k) => {
            let last = -Infinity
            return (
              <path
                key={k}
                stroke={colors[k]}
                strokeDasharray={k ? undefined : '6 3'}
                fill="none"
                strokeWidth={1.7}
                vectorEffect="non-scaling-stroke"
                d={stream
                  .map((v) => {
                    if (!Number.isFinite(v.db)) {
                      last = -Infinity
                      return ''
                    }
                    const startGap = band
                      ? !Number.isFinite(last)
                      : v.at - last > (result[k]?.step ?? 0) * 1.4
                    last = v.at
                    return (
                      (startGap ? 'M' : 'L') +
                      (740 * coord(v.at)).toFixed(2) +
                      ' ' +
                      (12 - 1.54 * clamp(v.db, -109, 4)).toFixed(1)
                    )
                  })
                  .join(' ')}
              />
            )
          })}
          <line x1={740 * coord(pos)} x2={740 * coord(pos)} y1="0" y2="184" stroke="#fff" />
        </svg>
        <div className="region-units">
          {[0, 0.25, 0.5, 0.75, 1].map((x) => (
            <span key={x}>{band ? x * 10 + ' kHz' : (start + x * (end - start)).toFixed(1) + ' s'}</span>
          ))}
        </div>
        <input
          aria-label={band ? ui('주파수 탐침') : ui('구간 시각')}
          type="range"
          min={band ? 0 : start}
          max={band ? 10000 : end}
          step={band ? 1 : 0.01}
          value={pos}
          onChange={(e) => point(+e.target.value)}
        />
      </div>
      <div className="row">
        <b>{band ? pos.toFixed(0) + ' Hz' : seconds(pos, true)}</b>
        {data.map((row, i) => {
          const nearest = row.reduce((m, x) => (Math.abs(x.at - pos) < Math.abs(m.at - pos) ? x : m), {
            at: -Infinity,
            db: NaN,
          })
          return (
            <span key={i} style={{ color: colors[i] }}>
              {i ? '━ ' : '┄ '}
              {term(names[i])}　
              {Number.isFinite(nearest.db) &&
              Math.abs(nearest.at - pos) < (band ? SR / n : (result[i]?.step ?? 0))
                ? nearest.db.toFixed(1) + ' dBFS'
                : '—'}
            </span>
          )
        })}
      </div>
      <div className="region-controls">
        <Num title={ui('하한 Hz')} min={0} max={high - 1} set={setLow} value={low} />
        <Num title={ui('상한 Hz')} min={low + 1} max={10000} set={setHigh} value={high} />
        <Num title={ui('배음 차수 H')} min={1} max={16} set={harmonic} value={partial} />
      </div>
      <p>
        {ui('유효 프레임')}{' '}
        {result.map((x, i) => names[i] + ' ' + (x?.points.length ?? 0) + '개').join(' · ')}
        {ui('. 입력 장치와 마이크 거리가 다르면 크기를 직접 비교하기 어렵습니다.')}
      </p>
      <div className="row">
        <button className="mini" aria-pressed={!filter} onClick={() => select(false)}>
          {ui('대역 통과')}
        </button>
        <button className="mini" aria-pressed={filter} onClick={() => select(true)}>
          H{partial} {ui('따라가기')}
        </button>
        {streams.map(
          (tr, i) =>
            tr && (
              <button key={i} className="mini" onClick={() => void listen(tr, false).catch(s.error)}>
                {term(names[i])} {ui('필터 듣기')}
              </button>
            ),
        )}
        {s.audition === 'filter' && (
          <button className="mini" onClick={() => s.stop()}>
            {ui('필터 정지')}
          </button>
        )}
        <button className="mini" onClick={exportData}>
          {ui('분석 CSV')}
        </button>
        {b && (
          <button className="mini" onClick={() => void listen(b, true).catch(s.error)}>
            {term(names[1])} {ui('필터 WAV')}
          </button>
        )}
      </div>
    </div>
  )
}
