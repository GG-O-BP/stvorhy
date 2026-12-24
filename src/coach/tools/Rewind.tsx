import { heldTime, recentPitch } from '../next/monitor.ts'
import { useState } from 'react'
import { tr } from './catalog.ts'
import type { Props } from '../fields.tsx'
import { midi, noteName, type Frame } from '../../audio/core.ts'
export function Rewind({ s }: Props) {
  const [frames, set] = useState<Frame[]>(),
    [i, seek] = useState(0)
  const points = frames ?? [],
    n = points[i]
  const pitches = points.filter((f) => f.hz > 0).map((f) => midi(f.hz, s.prefs.a4))
  const x = (index: number) => (index * 100) / Math.max(1, points.length - 1) + '%'
  const top = Math.max(...pitches, 60) + 1,
    low = Math.min(...pitches, 60) - 1
  if (s.coach.holdMeter) {
    const g = s.coach.holdMeter.goal,
      f = s.student
    const agc = !!s.conditions?.input?.agc
    const data = heldTime(s.song.student?.frames ?? [], g, s.prefs.a4, s.prefs.gate, agc)
    const level = f?.level ?? -110
    const pitch = f?.hz ? midi(f.hz, s.prefs.a4) : 0
    const hint =
      data.position === 'quiet'
        ? tr('소리 기다리는 중', 'Waiting for sound', '声を待っています')
        : data.position === 'both' || (agc && data.position === 'pitch')
          ? tr('유지 중', 'Holding', 'キープ')
          : data.position === 'pitch'
            ? tr('크기 확인', 'Check level', '音量を確認')
            : data.position === 'level' || agc
              ? tr('음높이 확인', 'Check pitch', '音高を確認')
              : tr('높이와 크기 확인', 'Check pitch and level', '音高と音量を確認')
    return (
      <div className="pitch-rewind zone-live">
        <small>
          {agc
            ? tr('자동 게인 · 높이만', 'Auto gain · pitch only', '自動ゲイン・音高のみ')
            : tr('음높이와 크기', 'Pitch and level', '音高と音量')}
        </small>
        <b>{data.held.toFixed(2)} s</b>
        <strong role="status">{hint}</strong>
        <span>
          {pitch ? noteName(pitch) : '—'} · {g.pitch.join(' – ')} MIDI
        </span>
        {!agc && (
          <span>
            {level.toFixed(1)} · {g.level.join(' ~ ')} dBFS
          </span>
        )}
        <button type="button" onClick={() => s.stop()}>
          ■ {tr('시간 확인', 'Review time', '時間を見る')}
        </button>
      </div>
    )
  }
  return (
    <div className="pitch-rewind">
      <button
        onClick={() => {
          if (frames) set(undefined)
          else {
            const a = (s.song.student?.frames ?? []).slice(-500).map((f) => ({ ...f }))
            set(a)
            seek(Math.max(0, a.length - 1))
          }
        }}
      >
        {frames
          ? tr('실시간으로', 'Resume live', 'ライブへ')
          : tr('피치 되감기', 'Review pitch', '音程を振り返る')}
      </button>
      {frames && (
        <div>
          <strong>{tr('화면 정지 · 모니터 중', 'Frozen view · monitoring', '表示停止・モニター中')}</strong>
          <svg role="img" aria-label={tr('최근 피치 궤적', 'Recent pitch', '直近の音程')}>
            {points.map(
              (p, j) =>
                p.hz > 0 && (
                  <circle
                    key={j}
                    cx={x(j)}
                    cy={(95 * (top - midi(p.hz, s.prefs.a4))) / (top - low) + 2.5 + '%'}
                    r={j === i ? 4 : 1.3}
                    fill="#beffc1"
                  />
                ),
            )}
            {pitches.length ? (
              <line x1={x(i)} x2={x(i)} y1="0" y2="100%" stroke="#fff" strokeWidth={2} />
            ) : (
              <text x="50%" y="56%" textAnchor="middle" fill="#fff">
                {tr('검출된 피치 없음', 'No pitch detected', '音程なし')}
              </text>
            )}
          </svg>
          <label>
            {n?.t.toFixed(2)} s · {n?.hz ? noteName(midi(n.hz, s.prefs.a4)) : '—'}
            <input
              type="range"
              min={0}
              max={Math.max(0, points.length - 1)}
              value={i}
              onChange={(e) => seek(+e.target.value)}
            />
          </label>
          <button
            className="pitch-phrase"
            disabled={points.length < 8 || !pitches.length}
            onClick={() => {
              const selected = recentPitch(points)
              s.stop()
              s.monitorReport = undefined
              s.coach.pitchDraft = selected
              s.coach.browse('N132')
            }}
          >
            {tr('멈추고 연습할 음형 고르기', 'Stop and select a phrase', '停止して音型を選ぶ')} →
          </button>
        </div>
      )}
    </div>
  )
}
