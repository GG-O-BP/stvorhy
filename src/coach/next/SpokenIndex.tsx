import { Command } from '../../Command.tsx'
import { useState, useMemo } from 'react'
import { SR, seconds, clamp, type Segment } from '../../audio/core.ts'
import { Field, Num, Check } from '../fields.tsx'
import { span, context, Choose, needVoice, type ToolProps } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { amend } from '../tools/log.ts'
import { outline, hearRange, type Marker } from './earReview.ts'

export default function SpokenIndex(p: ToolProps) {
  const { s, r } = p,
    { c, voice, take, b, logs, add, listen } = context(p)
  const [time, seek] = useState(r[0]),
    [role, tag] = useState('demo'),
    [text, note] = useState('')
  const [pause, setPause] = useState(0.42),
    [filter, search] = useState(''),
    [marked, show] = useState(false)
  const [page, move] = useState(0)
  const roles: [string, string][] = [
    ['demo', tr('시범', 'Example', '見本')],
    ['q', tr('질문', 'Question', '質問')],
    ['a', tr('답변', 'Answer', '回答')],
    ['note', tr('메모', 'Memo', 'メモ')],
  ]
  const name = (v: string) => roles.find((x) => x[0] === v)?.[1] ?? ''
  const clips = useMemo(() => {
    if (!take || !voice) return []
    const all: Segment = [voice.start, voice.start + voice.samples.length / SR]
    const rows = (b.entries ?? []).filter((e) => e.take === take.id)
    const markers: Marker[] = [
      ...rows
        .filter((e) => (e.tool === 'K04' && e.tag === '?') || (e.tool === 'N134' && e.tag !== 'join'))
        .map((e) => ({ id: e.id, at: e.range[0], role: e.tool === 'K04' ? 'q' : e.tag, note: e.text })),
      ...take.notes.map((n, i) => ({ id: 'm' + i, at: n.t, role: 'note', note: n.text })),
      ...b.comments
        .filter((n) => n.take === take.id && n.text)
        .map((n) => ({ id: 'c' + n.id, at: n.range[0], role: 'note', note: n.text })),
    ]
    const bridges = rows.filter((e) => e.tool === 'N134' && e.tag === 'join').map((e) => e.range)
    return outline(voice, all, take.conditions?.gate ?? s.prefs.gate, pause, markers, bridges)
  }, [take, voice, pause, b.entries, b.comments])
  if (!take || !voice) return needVoice()
  const all: Segment = [voice.start, voice.start + voice.samples.length / SR]
  const mark = clamp(time, all[0], all[1] - 0.001)
  const rows = clips
    .map((x, i) => ({ ...x, i }))
    .filter(
      (x) =>
        (!marked || x.markers.length) &&
        (!filter.trim() ||
          x.markers.some((m) =>
            (name(m.role) + ' ' + m.note).toLowerCase().includes(filter.trim().toLowerCase()),
          )),
    )
  const n = 12,
    count = Math.ceil(rows.length / n),
    at = clamp(page, 0, Math.max(0, count - 1))
  const joins = logs.filter((e) => e.take === take.id && e.tag === 'join')
  const point = (t: number) => {
    p.player.stop()
    seek(t)
    const pos = rows.findIndex((v) => v.range[0] <= t && v.range[1] >= t)
    if (pos >= 0) move(Math.floor(pos / n))
  }
  return (
    <>
      <p>
        {tr(
          '녹음의 원래 시각을 유지합니다. 표시한 지점과 그 주변 소리를 기기에서만 찾습니다.',
          'Find marked moments and nearby sound locally. All timestamps stay on the recording clock.',
          '元の録音時刻を保ち、印の周りの音を端末内で探します。',
        )}
      </p>
      <div className="fields">
        <Num
          title={tr('표시할 원래 시각 (초)', 'Original time (s)', '元の時刻 (秒)')}
          min={all[0]}
          max={all[1]}
          step={0.01}
          value={mark}
          set={point}
        />
        <Choose name={tr('표시 종류', 'Mark type', '印の種類')} items={roles} value={role} set={tag} />
      </div>
      <div className="tools">
        {listen(voice, hearRange([mark, mark], all, 1.5), '▶ ' + seconds(mark, true))}
        <button onClick={() => point(r[0])}>
          {tr('선택 구간 시작', 'Selection start', '選択範囲の開始')}
        </button>
      </div>
      <Field title={tr('목차에 붙일 말', 'Chapter label', '目次のラベル')} value={text} set={note} />
      <button
        className="primary"
        onClick={() => {
          if (
            add({ range: [mark, Math.min(all[1], mark + 0.1)], tag: role, text: text.trim() || name(role) })
          ) {
            note('')
            search('')
            move(0)
          }
        }}
      >
        + {tr('목차에 표시', 'Add marker', '目次に追加')}
      </button>
      <div className="fields">
        <Num
          title={tr('나눌 무음 길이 (초)', 'Split on pause (s)', '区切る無音 (秒)')}
          min={0.1}
          max={3}
          step={0.01}
          value={pause}
          set={(v) => {
            setPause(v)
            move(0)
          }}
        />
        <Field
          title={tr('목차 검색', 'Search chapters', '目次を検索')}
          value={filter}
          set={(v) => {
            search(v)
            move(0)
          }}
        />
      </div>
      <Check
        title={tr('표시한 곳만', 'Marked only', '印のみ')}
        value={marked}
        set={(v) => {
          show(v)
          move(0)
        }}
      />
      <small>
        {tr(
          '배경음도 잡힐 수 있습니다. 합치기 전에 두 곳을 확인하세요.',
          'Background sounds may be included. Check both clips before joining.',
          '背景音も拾います。結合前に両方を確認してください。',
        )}
      </small>
      <strong>
        {rows.length} / {clips.length} · {tr('발성 구간 후보', 'Possible speech regions', '発声区間の候補')}
      </strong>
      {joins.length > 0 && (
        <button onClick={() => amend(s, joins[0])}>
          ↶ {tr('마지막 합치기 취소', 'Undo last join', '最後の結合を戻す')}
        </button>
      )}
      {rows.slice(at * n, at * n + n).map(({ range: q, markers, i }) => {
        const next = clips[i + 1]
        return (
          <article key={q[0]} className="tool-line" data-chapter={i + 1}>
            <b>
              {i + 1}. {span(q)}
            </b>
            {markers.map((m) => {
              const saved = logs.find((x) => x.id === m.id)
              return (
                <div className="tools" key={m.id}>
                  <button onClick={() => point(m.at)}>
                    {seconds(m.at, true)} · {name(m.role)} · {m.note}
                  </button>
                  {saved && (
                    <button onClick={() => amend(s, saved)}>
                      {tr('표시 지우기', 'Remove mark', '印を削除')}
                    </button>
                  )}
                </div>
              )
            })}
            <div className="tools">
              {listen(voice, q, '▶ ' + span(q))}
              <button
                onClick={() => {
                  p.select(q)
                  point(q[0])
                  s.seek(q[0])
                }}
              >
                {tr('원래 시각으로', 'Original position', '元の時刻へ')}
              </button>
              {next && (
                <button
                  onClick={() => {
                    add({ tag: 'join', text: '', range: [q[0], next.range[1]] })
                  }}
                >
                  {tr('다음과 합치기', 'Join next', '次と結合')} · {span(next.range)}
                </button>
              )}
            </div>
          </article>
        )
      })}
      {count > 1 && (
        <div className="tools">
          <Command
            symbol="previous"
            label={tr('이전', 'Previous', '前')}
            disabled={!at}
            onClick={() => move(at - 1)}
          />{' '}
          {at + 1}/{count}
          <Command
            symbol="forward"
            label={tr('다음', 'Next', '次')}
            disabled={at + 1 >= count}
            onClick={() => move(at + 1)}
          />
        </div>
      )}
      <button onClick={() => c.browse('K04', [mark, Math.min(all[1], mark + 1.5)])}>
        {tr('이 시각에 질문 남기기', 'Ask at this position', 'この時刻に質問')} →
      </button>
    </>
  )
}
