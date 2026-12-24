import { csvHeader } from '../i18n/csv.ts'
import { songTitle } from '../i18n/display.ts'
import { ui, term } from '../i18n/index.ts'
import { useState, useEffect, useRef } from 'react'
import { SR, clamp, frameIndex, seconds } from '../audio/core.ts'
import { saveFile } from '../audio/io.ts'
import type { VowelPoint } from '../audio/vowels.ts'
import type { Props } from './fields.tsx'
const colors = ['#b8beff', '#b2e785']
const x = (f: number) => 30 + (550 * (3800 - f)) / 3400
const y = (f: number) => 15 + (240 * (f - 150)) / 1200
export function VowelMap({ s }: Props) {
  const [visible, show] = useState(false)
  return (
    <details id="lab-vowels" className="more region-panel" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>{ui('모음 궤적 · F1과 F2')}</summary>
      {visible && (s.liveOn ? <p>{ui('녹음을 마친 뒤 분석합니다.')}</p> : <MapBody s={s} />)}
    </details>
  )
}
function MapBody({ s }: Props) {
  const a = s.comparison ?? s.song.guide,
    b = s.song.student,
    [left, right] = s.coach.range
  const [result, set] = useState<{ paths: VowelPoint[][]; engine: string }>()
  const [error, warn] = useState(false)
  const [position, mark] = useState(0)
  const end = Math.min(right, left + 12),
    t = left + clamp(position, 0, end - left)
  const gate = s.conditions?.gate ?? s.prefs.gate
  const idle = useRef<Worker | null>(null)
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const names = [s.comparison ? s.coach.comparisonName || '비교' : '가이드', s.demo ? '예시' : '녹음']
  // Reuse a completed analysis worker while adjusting this pair's region.
  // Closing the panel or changing either track releases the active WASM PCM.
  useEffect(
    () => () => {
      clearTimeout(expiry.current)
      idle.current?.terminate()
      idle.current = null
    },
    [a, b],
  )
  useEffect(() => {
    set(undefined)
    warn(false)
    mark(0)
    clearTimeout(expiry.current)
    const worker =
      idle.current ?? new Worker(new URL('../audio/expert.worker.ts', import.meta.url), { type: 'module' })
    idle.current = null
    let finished = false
    worker.onerror = worker.onmessageerror = () => {
      worker.terminate()
      warn(true)
    }
    worker.onmessage = ({ data }) => {
      if (data.error) {
        worker.terminate()
        warn(true)
        return
      }
      finished = true
      idle.current = worker
      expiry.current = setTimeout(() => {
        worker.terminate()
        idle.current = null
      }, 8000)
      set(data)
    }
    const vowels = [a, b].map((tr) => {
      if (!tr) return null
      const lo = Math.max(0, Math.round((left - tr.start) * SR)),
        hi = Math.round((end - tr.start) * SR)
      if (hi <= lo) return null
      const from = frameIndex(tr.frames, left)
      let to = frameIndex(tr.frames, end)
      while (tr.frames[to]?.t === end) to++
      return {
        frames: tr.frames.slice(from, to),
        start: tr.start + lo / SR,
        samples: tr.samples.slice(lo, hi),
        gate,
      }
    })
    worker.postMessage(
      { vowels },
      vowels.flatMap((v) => (v ? [v.samples.buffer] : [])),
    )
    return () => {
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      if (!finished) worker.terminate()
    }
  }, [a, b, left, end, gate])
  if (error) return <p>{ui('포먼트 계산을 마치지 못했습니다. 더 짧은 구간을 선택하세요.')}</p>
  if (!result) return <p>{ui('일곱 가지 주파수 상한으로 비교하는 중…')}</p>
  const series = result.paths.map((row) => (row.length >= 4 ? row : []))
  const nearest = series.map((points) => points.find((p) => Math.abs(p.t - t) <= 0.0101))
  function download() {
    const rows = [
      csvHeader('track,time_s,F0_Hz,F1_Hz,F2_Hz,support_of_7,engine,gate_dBFS', s.prefs.technicalCsv),
    ]
    series.forEach((points, i) =>
      points.forEach((p) =>
        rows.push([i ? 'B' : 'A', p.t, p.hz, p.f1, p.f2, p.agreement, result?.engine, gate].join(',')),
      ),
    )
    void saveFile(
      songTitle(s.song) + '-F1-F2.csv',
      new TextEncoder().encode(rows.join('\n')),
      'text/csv',
    ).catch(s.error)
  }
  return (
    <div className="region vowel-map">
      <p>
        {result.engine} · Burg 25 ms / 20 ms　{seconds(left, true)} – {seconds(end, true)}
        {right > end ? ' ' + ui('· 앞 12초') : ''}
      </p>
      <p>
        {ui(
          '상한 5,000·5,500·6,000 Hz 중 두 설정 이상에서 비슷한 F1·F2를 얻은 유성 구간입니다. 고음과 겹친 목소리에서는 모음을 확정할 수 없습니다.',
        )}
      </p>
      {series.some((row) => row.length) ? (
        <>
          <div className="vowel-layout">
            <div>
              <svg
                role="img"
                aria-label={ui('모음 공간에서 시간에 따른 움직임')}
                viewBox="0 0 600 290"
                onPointerDown={(e) => {
                  const box = e.currentTarget.getBoundingClientRect(),
                    u = ((e.clientX - box.left) * 600) / box.width,
                    v = ((e.clientY - box.top) * 290) / box.height
                  let best = Infinity
                  for (const p of series.flat()) {
                    const cost = Math.hypot(u - x(p.f2), v - y(p.f1))
                    if (cost < best) {
                      best = cost
                      mark(p.t - left)
                    }
                  }
                }}
              >
                {[200, 450, 700, 950, 1200].map((f) => (
                  <g key={f}>
                    <text x="0" y={y(f) + 4}>
                      {f}
                    </text>
                    <line x1={34} x2={581} y1={y(f)} y2={y(f)} />
                  </g>
                ))}
                {[3500, 3000, 2500, 2000, 1500, 1000, 500].map((f) => (
                  <g key={f}>
                    <text x={x(f)} y="274" textAnchor="middle">
                      {f}
                    </text>
                    <line x1={x(f)} x2={x(f)} y1={14} y2={256} />
                  </g>
                ))}
                {series.map((row, i) => (
                  <g key={i}>
                    <path
                      stroke={colors[i]}
                      strokeWidth={1.7}
                      strokeDasharray={i ? undefined : '5 3'}
                      vectorEffect="non-scaling-stroke"
                      fill="none"
                      opacity=".72"
                      d={row
                        .map(
                          (p, j) =>
                            (j && p.t - row[j - 1].t < 0.042 ? 'L' : 'M') +
                            x(p.f2).toFixed(1) +
                            ' ' +
                            y(p.f1).toFixed(1),
                        )
                        .join(' ')}
                    />
                    {row.map((p) => (
                      <circle key={p.t} cx={x(p.f2)} cy={y(p.f1)} r={1.65} fill={colors[i]} />
                    ))}
                    {nearest[i] && (
                      <circle
                        cx={x(nearest[i].f2)}
                        cy={y(nearest[i].f1)}
                        r={7 + i * 2}
                        fill="none"
                        strokeWidth="3"
                        stroke={colors[i]}
                      />
                    )}
                  </g>
                ))}
              </svg>
              <small>{ui('← F2 주파수 (Hz)　　↓ F1 주파수 (Hz)')}</small>
            </div>
            <div>
              <b>{seconds(t, true)}</b>
              <input
                aria-label={ui('모음 궤적 시각')}
                type="range"
                min={0}
                max={end - left}
                step={0.005}
                value={position}
                onChange={(e) => mark(+e.currentTarget.value)}
              />
              {series.map((points, i) => (
                <p key={i} style={{ color: colors[i] }}>
                  {i ? '━' : '┄'} {term(names[i])}　{points.length}
                  {ui('점')}
                  <br />
                  {nearest[i]
                    ? 'F1 ' + nearest[i].f1 + '　F2 ' + nearest[i].f2 + ' Hz'
                    : ui('해당 시점 보류')}
                </p>
              ))}
              <div className="row">
                <button
                  className="mini"
                  onClick={() => s.setLoop([Math.max(left, t - 0.16), Math.min(end, t + 0.24)], true)}
                >
                  {ui('선택 시점 확대')}
                </button>
                <button className="mini" onClick={download}>
                  {ui('포먼트 CSV')}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <p>{ui('안정적인 관찰점이 부족합니다. 긴 모음 한 개를 선택해 보세요.')}</p>
      )}
    </div>
  )
}
