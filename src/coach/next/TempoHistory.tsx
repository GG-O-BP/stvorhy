import { useState } from 'react'
import { clamp, type Segment } from '../../audio/core.ts'
import { Num } from '../fields.tsx'
import { type ToolProps, context, date, needGuide } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { record } from '../tools/Next.tsx'
import { tempoSource, tempoHistory, speed, type SpeedStatus } from './tempoHistory.ts'

function status(v: SpeedStatus) {
  return {
    consistent: tr('연속 확인', 'Repeated', '連続達成'),
    occasional: tr('가끔 성공', 'Occasional', '時々達成'),
    retry: tr('다시 시도', 'Retry', '再挑戦'),
    pending: tr('미확인', 'Unverified', '未確認'),
    new: tr('아직 안 해 봄', 'Not tried', '未挑戦'),
  }[v]
}

export default function TempoHistory(p: ToolProps) {
  const { s, r } = p,
    { c, guide, take, song, listen, go } = context(p)
  const [anchor, change] = useState(take?.id)
  const [spacing, setSpacing] = useState(5)
  if (!guide) return needGuide()
  const source = tempoSource(song.uid)
  const bpm = source.bpm ?? take?.conditions?.bpm ?? s.prefs.bpm
  const focus = {
    profile: c.profile,
    source: song.uid,
    duration: s.duration,
    key: c.key,
    bpm,
    range: r,
    tempo: c.tempo,
  }
  const full = take?.conditions?.range
  const current = speed(focus)
  const steps = Array.from(
    { length: 7 },
    (_, i) => Math.round((current + (i - 3) * spacing) * 10) / 10,
  ).filter((b) => b >= 0.5 * s.baseTempo * bpm && b <= 1.5 * s.baseTempo * bpm)
  const { rows, reference, best, excluded } = tempoHistory(c.records, focus, anchor, steps)
  const [lo, hi] = [0.5 * s.baseTempo * bpm, 1.5 * s.baseTempo * bpm]
  const launch = async (value: number) => {
    if (s.waiting || s.stage || s.liveOn || r[1] - r[0] < 0.25) return
    const t = value === current ? c.tempo : clamp(value / bpm, s.baseTempo * 0.5, s.baseTempo * 1.5)
    const scale = c.tempo / t,
      range: Segment = [r[0] * scale, r[1] * scale]
    p.player.stop()
    await c.loadSetting({ ...c.setting, bpm, tempo: t, range, offset: s.offset * scale })
    if (
      c.profile !== focus.profile ||
      s.song.uid !== focus.source ||
      Math.abs(c.tempo - t) > 0.0001 ||
      s.liveOn ||
      !s.loop
    )
      return
    const q: Segment = [range[0], Math.min(s.duration, range[1])]
    if (q[1] - q[0] < 0.25) return
    record({ ...p, r: q }, { tag: 'tempo', value }, {}, q)
  }
  return (
    <>
      {full && full.some((v, i) => Math.abs(v - r[i]) > 0.05) && (
        <button onClick={() => p.select(full)}>
          {tr('녹음한 소절 전체로 보기', 'Use recorded phrase', '録音した区間全体に戻る')}
        </button>
      )}
      <div className="tool-callout" role="status">
        <small>
          {tr(
            '같은 소절에서 연속으로 확인한 최고 속도',
            'Highest repeated speed on this phrase',
            '同じ区間で連続達成した最高速度',
          )}
        </small>
        <strong>{best == null ? tr('아직 확인 중', 'Still checking', '確認中') : best + ' BPM'}</strong>
        <p>
          {tr(
            '같은 조건에서 최근 두 번 연속으로 모든 음을 확인하고 목표를 85% 이상 맞추면 표시합니다.',
            'Requires two consecutive takes with all notes verified and at least 85% passed.',
            '全音を確認して85%以上を直近2回連続達成したときに表示します。',
          )}
        </p>
      </div>
      <div className="tools">
        {listen(guide, r, '▶ ' + current + ' BPM')}
        <button className="primary" disabled={r[1] - r[0] < 0.25} onClick={() => void launch(current)}>
          ● {tr('현재 속도로 녹음', 'Record current speed', '今の速度で録音')}
        </button>
      </div>
      {!source.bpm && (
        <small>
          {tr('설정 BPM으로 환산한 속도입니다.', 'Speed based on the set BPM.', '設定BPMでの換算値です。')} ·{' '}
          {bpm} × {Math.round(c.tempo * 100)}%
        </small>
      )}
      {!s.prefs.checked && (
        <aside className="tool-callout">
          {tr(
            '지연 확인 뒤부터 속도를 판정합니다.',
            'Check input delay to assess tempo.',
            '遅延を確認後、速度を判定します。',
          )}{' '}
          {go('N125')}
        </aside>
      )}
      <Num
        value={spacing}
        set={setSpacing}
        min={1}
        max={20}
        step={1}
        title={tr('다음 속도 간격 (BPM)', 'Speed step (BPM)', '刻み (BPM)')}
      />
      {reference && (
        <small>
          {tr('비교 기준', 'Reference', '比較基準')} · {date(reference.created)} ·{' '}
          {tr('다른 조건', 'Other settings', '別条件')} {excluded}
          {reference.id !== take?.id && take && (
            <button onClick={() => change(take.id)}>
              {tr('현재 녹음 기준', 'Use this take', '現在の録音を基準に')}
            </button>
          )}
        </small>
      )}
      {rows.map((row) => (
        <article className="tool-line" key={row.bpm} data-bpm={row.bpm}>
          <div className="tools">
            <b>
              {row.bpm} BPM {row.bpm === current ? ' ●' : ''}
            </b>
            <span>{status(row.state)}</span>
            {row.bpm !== current && (
              <button
                disabled={row.bpm < lo || row.bpm > hi || ((r[1] - r[0]) * current) / row.bpm < 0.25}
                onClick={() => void launch(row.bpm)}
              >
                ● {tr('이 속도로 녹음', 'Record at this speed', 'この速度で録音')}
              </button>
            )}
          </div>
          {!!row.takes.length && (
            <small>
              {tr('성공', 'Passed', '達成')} {row.pass} · {tr('미달', 'Below target', '未達')} {row.fail} ·{' '}
              {status('pending')} {row.pending}
              {row.timing > 0 && (
                <>
                  {' '}
                  ({tr('박자 보류', 'Timing on hold', '拍の保留')} {row.timing})
                </>
              )}
            </small>
          )}
        </article>
      ))}
      <small>
        {tr(
          '지연을 확인하지 않았거나 자유 박자, 음정 전용, 음 누락, 입력 손상이 있으면 보류합니다.',
          'Unverified latency, free time, pitch-only, missing notes and damaged input are held.',
          '遅延未確認、自由拍、音高のみ、欠落、入力不良は保留します。',
        )}
      </small>
    </>
  )
}
