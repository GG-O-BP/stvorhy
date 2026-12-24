import { useState, useMemo } from 'react'
import { noteName, midi, clamp, step, type Segment } from '../../audio/core.ts'
import { Num } from '../fields.tsx'
import { context, Trace, type ToolProps } from '../tools/shared.tsx'
import { record } from '../tools/Next.tsx'
import { tr } from '../tools/catalog.ts'
import { piano } from '../piano.ts'
import { repeatTones, type Zone } from './monitor.ts'

function Repeat(p: ToolProps) {
  const { s } = p,
    { c, listen, guide, voice, take, go } = context(p)
  const points = c.pitchDraft ?? []
  const end = Math.min(8, (points.at(-1)?.t ?? 0) + step)
  const [r, change] = useState<Segment>([0, end])
  const tones = useMemo(() => repeatTones(points, r, s.prefs.a4), [points, r, s.prefs.a4])
  const name = tr('되감은 음형 · 합성 피아노', 'Recalled phrase · synth piano', '直近の音型・合成ピアノ')
  const demo = useMemo(
    () =>
      tones.length ? piano(tones, name, s.prefs.a4, 'monitor-pattern/' + crypto.randomUUID()) : undefined,
    [tones, name, s.prefs.a4],
  )
  const active = s.song.uid?.startsWith('monitor-pattern/')
  const clear = () => {
    p.player.stop()
    c.pitchDraft = undefined
    s.emit()
  }
  const move = (v: Segment) => {
    p.player.stop()
    change(v)
  }
  if (!points.length)
    return (
      <>
        {active && guide && (
          <>
            <strong>{name}</strong>
            <div className="tools">
              {listen(guide, [0, s.duration], '▶ ' + tr('합성 기준음', 'Synth reference', '合成基準音'))}
              {take &&
                voice &&
                listen(
                  voice,
                  [0, s.duration],
                  '▶ ' + tr('새로 녹음한 내 소리', 'New recording', '新しい録音'),
                )}
              <button className="primary" onClick={() => record(p, { tag: 'piano' }, {}, [0, s.duration])}>
                ● {tr('한 번 더 부르기', 'Try again', 'もう一度')}
              </button>
              {take && go('N131')}
            </div>
          </>
        )}
        <p>
          {tr(
            '모니터로 짧게 부르고 피치 되감기를 누르세요. 최대 8초의 궤적에서 음을 골라 합성 피아노로 다시 듣습니다. 모니터 원음은 지웁니다.',
            'Sing briefly and press Review pitch. Select up to eight seconds for a piano reference. Monitor audio is discarded.',
            '短く歌い、音程を振り返ります。最大8秒の音型を合成ピアノで試聴。原音は消去します。',
          )}
        </p>
        <button
          onClick={() => {
            p.player.stop()
            s.open(null)
            s.play('listen')
          }}
        >
          {tr('모니터 시작', 'Start monitor', 'モニター開始')}
        </button>
      </>
    )
  return (
    <>
      <b>
        {tr('모니터 종료 · 최근 피치만 사용', 'Monitoring stopped · pitch only', 'モニター停止・音高のみ')}
      </b>
      <Trace lines={[points]} r={[0, end]} />
      <div className="fields">
        <Num
          title={tr('음형 시작 (초)', 'Phrase start (s)', '音型開始 (秒)')}
          value={r[0]}
          min={0}
          max={r[1] - 0.08}
          step={0.01}
          set={(v) => move([v, r[1]])}
        />
        <Num
          title={tr('음형 끝 (초)', 'Phrase end (s)', '音型終了 (秒)')}
          value={r[1]}
          min={r[0] + 0.08}
          max={end + 0.001}
          step={0.01}
          set={(v) => move([r[0], v])}
        />
      </div>
      <p>
        {tr(
          '짧거나 포화된 음은 빼고 가까운 반음에 맞춥니다. 닫으면 임시 음형이 지워집니다.',
          'Short or clipped notes omitted. Pitches rounded to the nearest semitone. Closing clears the draft.',
          '短音・飽和した音を除き、半音単位に丸めます。閉じると一時音型は消えます。',
        )}
      </p>
      {demo ? (
        <>
          <b>{tones.map((x) => noteName(x.note)).join(' · ')}</b>
          {listen(demo.guide, [0, demo.duration], '▶ ' + tr('합성 기준음', 'Synth reference', '合成基準音'))}
          <button
            className="primary"
            onClick={() => {
              clear()
              c.practice(demo, s.prefs.bpm, true)
              record({ ...p, r: [0, demo.duration] }, { tag: 'piano' }, {}, [0, demo.duration])
            }}
          >
            ● {tr('이 음형으로 새로 녹음', 'Record a new take', 'この音型で録音')}
          </button>
        </>
      ) : (
        <small>
          {tr(
            '음이 잡히지 않았습니다. 범위를 넓혀 보세요.',
            'No usable notes. Widen the range.',
            '音が見つかりません。範囲を広げてください。',
          )}
        </small>
      )}
      <button onClick={clear}>
        {tr('취소하고 음형 지우기', 'Cancel and clear phrase', 'キャンセルして消去')}
      </button>
    </>
  )
}
function Hold(p: ToolProps) {
  const { s } = p,
    { c, b, add, logs } = context(p),
    result = c.holdResult
  const a4 = s.prefs.a4
  const target = s.guide?.hz ?? s.student?.hz
  const center = clamp(
    target ? Math.round(midi(target, a4)) : Math.round(b.comfort ? (b.comfort[0] + b.comfort[1]) / 2 : 57),
    22,
    107,
  )
  const [goal, set] = useState<Zone>(
    result?.goal ?? { pitch: [center - 0.5, center + 0.5], level: [-36, -16] },
  )
  const start = () => {
    const profile = c.profile,
      prior = s.song
    p.player.stop()
    c.practice({ name: '♪ N135', kind: '자유 연습', duration: 0 }, s.prefs.bpm, true)
    c.holdMeter = {
      goal,
      finish: (values) => {
        c.before?.()
        if (profile !== c.profile || prior !== s.song) return
        c.holdResult = values ? { goal, values } : undefined
        queueMicrotask(() => {
          if (profile === c.profile && prior === s.song && !s.mode && !s.modal) c.browse('N135', p.r)
        })
      },
    }
    s.play('listen')
  }
  const show = (g: Zone) =>
    noteName(g.pitch[0]) + ' – ' + noteName(g.pitch[1]) + ' · ' + g.level.join(' ~ ') + ' dBFS'
  const v = result?.values
  return (
    <>
      <p>
        {tr(
          '목표 음역과 마이크의 상대 크기를 고르세요. 자동 게인이 켜져 있으면 높이만 셉니다.',
          'Set pitch and relative input level. Auto gain counts pitch only.',
          '目標音域と相対入力レベルを指定。自動ゲインの場合は音高のみ。',
        )}
      </p>
      <strong>{show(goal)}</strong>
      {(['pitch', 'level'] as const).map((key, i) => (
        <div key={key} className="fields">
          {[0, 1].map((j) => {
            const value = goal[key][j],
              first = j === 0
            const label =
              i === 0
                ? (first ? tr('낮은 음', 'Low note', '下限音') : tr('높은 음', 'High note', '上限音')) +
                  ' · MIDI'
                : (first
                    ? tr('최소 크기', 'Minimum level', '最小音量')
                    : tr('최대 크기', 'Maximum level', '最大音量')) + ' · dBFS'
            return (
              <Num
                key={j}
                title={label}
                value={value}
                min={first ? (i === 0 ? 21 : -100) : goal[key][0] + 0.01}
                max={!first ? (i === 0 ? 108 : 0) : goal[key][1] - 0.01}
                step={0.01}
                set={(n) => set({ ...goal, [key]: first ? [n, goal[key][1]] : [goal[key][0], n] })}
              />
            )
          })}
        </div>
      ))}
      <small>
        {tr('소리 감지 기준', 'Input gate', '入力検出')} {s.prefs.gate} dBFS
      </small>
      <div className="tools">
        <button onClick={() => void c.tones([(goal.pitch[0] + goal.pitch[1]) / 2]).catch(s.error)}>
          ♪ {tr('가운데 음', 'Centre pitch', '中央の音')}
        </button>
        <button onClick={start} className="primary">
          {tr('두 조건 모니터 시작', 'Start target monitor', '目標モニター開始')}
        </button>
      </div>
      {v && result && (
        <section className="tool-line">
          <b>
            {tr('방금 연습', 'Previous trial', '直前の練習')} · {show(result.goal)}
          </b>
          <strong>
            {v.agc
              ? tr('자동 게인 · 높이만', 'Auto gain · pitch only', '自動ゲイン・音高のみ')
              : tr('둘 다 맞은 시간', 'Both in range', '両方の範囲内')}{' '}
            {v.held.toFixed(2)} s
          </strong>
          <small>
            {tr('가장 길게 유지', 'Longest continuous', '最長連続')} {v.longest.toFixed(2)} s
          </small>
          {!v.agc && (
            <small>
              {tr('음높이만', 'Pitch only', '音高のみ')} {v.pitch.toFixed(2)} s ·{' '}
              {tr('크기만', 'Level only', '音量のみ')} {v.level.toFixed(2)} s
            </small>
          )}
          <small>
            {tr('범위 밖', 'Outside', '範囲外')} {v.outside.toFixed(2)} s ·{' '}
            {tr('쉼·확인 보류', 'Rest or uncertain', '休み・保留')} {v.quiet.toFixed(2)} s
          </small>
          <button
            onClick={() => {
              if (
                add({
                  tag: v.agc ? 'pitch' : 'both',
                  text: show(result.goal),
                  values: [v.held, v.longest, v.pitch, v.level, v.outside, v.quiet],
                  take: undefined,
                })
              ) {
                c.holdResult = undefined
                s.emit()
              }
            }}
          >
            {tr('시간만 기록', 'Save times only', '時間だけ記録')}
          </button>
        </section>
      )}
      {logs.slice(0, 5).map((e) => (
        <small key={e.id}>
          {e.text} · {e.tag === 'pitch' ? 'AGC · ' : ''}
          {e.values?.[0]?.toFixed(2)} s
        </small>
      ))}
    </>
  )
}
export default function MonitorPractice(p: ToolProps) {
  return p.id === 'N132' ? <Repeat {...p} /> : <Hold {...p} />
}
