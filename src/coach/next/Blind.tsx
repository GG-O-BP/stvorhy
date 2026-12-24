import { useEffect, useMemo, useRef, useState } from 'react'
import { SR, type Segment } from '../../audio/core.ts'
import { read, type Summary } from '../../history.ts'
import { Field, Num, Check } from '../fields.tsx'
import { context, cut, span, needVoice, Choose, History, type ToolProps } from '../tools/shared.tsx'
import { label, tr } from '../tools/catalog.ts'
import { excerpt } from '../listening.ts'
import { taskCriteria } from '../criteria.ts'
import { phraseSlots } from './mora.ts'
import { takeLabel, useRecording, Retry } from './UI.tsx'
import {
  randomSlot,
  shuffleIndices,
  matched,
  sameClip,
  abxCounts,
  votes,
  phraseSequence,
  type Verdict,
} from './blind.ts'
import { evidenceFor } from '../tools/progress.ts'
import { amend } from '../tools/log.ts'
type Pack = { range: Segment; rows: Summary[]; clips: Float32Array[]; order: number[]; same: boolean }
function Blind(p: ToolProps) {
  const { r, s, id, player } = p,
    { c, here, go } = context(p)
  const multi = id === 'N084'
  const [criterion, set] = useState('0'),
    [rounds, count] = useState(6),
    [size, limit] = useState(4)
  const [pack, arrange] = useState<Pack>(),
    [loading, busy] = useState(false),
    [error, warn] = useState('')
  const [chosen, toggle] = useState<string[]>([])
  const token = useRef(0)
  useEffect(
    () => () => {
      token.current++
    },
    [r[0], r[1], s.song, c.profile],
  )
  useEffect(() => {
    busy(false)
    warn('')
  }, [r[0], r[1], s.song, c.profile])
  const rows = c
    .overlapping(r)
    .filter((t) => t.conditions && !t.conditions.mixed && t.conditions.intent !== '무성')
  const selected = rows.filter((t) => chosen.includes(t.id))
  const min = multi ? 3 : 2
  const desired = Math.min(rows.length, multi ? size : 2)
  const list = selected.length ? selected : rows.slice(0, desired)
  const options = ['음색|Timbre|音色', '전달력|Delivery|伝わり方', '정확도|Accuracy|正確さ'].map(label)
  const shuffle = async () => {
    const key = ++token.current,
      profile = c.profile
    busy(true)
    warn('')
    try {
      const parts: { start: number; samples: Float32Array }[] = []
      const range: Segment = [...r]
      for (const row of list) {
        const track = (await read(row.id))?.student
        if (key !== token.current || profile !== c.profile) return
        if (track) {
          range[0] = Math.max(range[0], track.start)
          range[1] = Math.min(range[1], track.start + track.samples.length / SR)
        }
        if (!track || range[1] - range[0] < 0.05) {
          warn(
            tr(
              '모든 녹음이 있는 구간을 고르세요.',
              'Select a range covered by every take.',
              'すべての録音がある区間を選択。',
            ),
          )
          return
        }
        const left = Math.round(range[0] * SR) - Math.round(track.start * SR),
          right = Math.round(range[1] * SR) - Math.round(track.start * SR)
        parts.push({ start: range[0], samples: track.samples.slice(left, right) })
      }
      const adjusted = matched(parts.map((x) => excerpt({ ...x, frames: [] }, range)!))
      if (!adjusted) {
        warn(
          tr(
            '공통으로 들리는 구간이 너무 짧습니다.',
            'Too little shared audible material.',
            '共通の発声が短すぎます。',
          ),
        )
        return
      }
      arrange({
        range,
        rows: list,
        clips: adjusted,
        order: shuffleIndices(list.length, multi),
        same: sameClip(adjusted[0], adjusted[1]),
      })
    } finally {
      if (key === token.current) busy(false)
    }
  }
  const exit = () => {
    player.stop()
    arrange(undefined)
    toggle([])
  }
  if (pack) {
    const active = { ...p, r: pack.range }
    return (
      <>
        <small>
          {tr('공통 구간', 'Common section', '共通区間')} · {span(pack.range)}
        </small>
        {multi ? (
          <Multi p={active} pack={pack} exit={exit} criterion={options[+criterion]} />
        ) : (
          <ABX p={active} pack={pack} exit={exit} rounds={rounds} />
        )}
      </>
    )
  }
  return (
    <>
      <p>
        {tr(
          '같은 곡·키·속도에서 공통 구간의 체감 크기를 RMS로 맞춥니다. 시작하면 녹음 정보는 가립니다.',
          'Same song, key and speed. Match RMS in the common section and hide identities during the trial.',
          '同じ曲・キー・速度で共通区間のRMSを合わせ、試聴中は録音情報を非表示。',
        )}
      </p>
      <div className="fields">
        <Num
          title={tr('시작 (초)', 'Start (s)', '開始 (秒)')}
          min={0}
          max={Math.max(0, r[1] - 0.05)}
          value={r[0]}
          step={0.01}
          set={(t) => {
            toggle([])
            p.select([t, r[1]])
          }}
        />
        <Num
          title={tr('끝 (초)', 'End (s)', '終了 (秒)')}
          min={r[0] + 0.05}
          max={s.duration}
          value={r[1]}
          step={0.01}
          set={(t) => {
            toggle([])
            p.select([r[0], t])
          }}
        />
        {multi ? (
          <>
            <Choose
              name={tr('한 가지 기준', 'One criterion', '基準を一つ')}
              value={criterion}
              set={set}
              items={options.map((x, i) => [String(i), x])}
            />
            <Num
              title={tr('최근 몇 개', 'Latest takes', '直近の数')}
              min={3}
              max={8}
              value={size}
              set={limit}
            />
          </>
        ) : (
          <Num title={tr('시행 수', 'Trials', '試行数')} min={2} max={32} value={rounds} set={count} />
        )}
      </div>
      <details>
        <summary>
          {tr('직접 고르기', 'Choose takes', '録音を選択')} · {list.length}
        </summary>
        {rows.map((t) => (
          <Check
            key={t.id}
            value={chosen.includes(t.id)}
            disabled={!chosen.includes(t.id) && chosen.length >= (multi ? 8 : 2)}
            set={(yes) => toggle(yes ? [...chosen, t.id] : chosen.filter((id) => id !== t.id))}
            title={takeLabel(t)}
          />
        ))}
      </details>
      {r[1] - r[0] > 30 && (
        <button onClick={() => p.select([r[0], r[0] + 10])}>
          {tr('10초로 줄이기', 'Use first 10 seconds', '10秒に短縮')}
        </button>
      )}
      <button
        disabled={loading || list.length < min || list.length > (multi ? 8 : 2) || r[1] - r[0] > 30}
        onClick={() => void shuffle().catch(s.error)}
      >
        {tr('가려 듣기 시작', 'Start blind trial', 'ブラインド試聴を開始')} · {list.length}/
        {multi ? '3–8' : '2'}
      </button>
      {error && <p role="alert">{error}</p>}
      {rows.length < min && (
        <div className="tools">
          <Retry p={p} />
          {go('JP')}
        </div>
      )}
      <History p={p} rows={here} />
    </>
  )
}
type Session = { p: ToolProps; pack: Pack; exit: () => void }
// A cancelled or failed start is not an audition. Wait for the audio clock
// to advance, independently of the hidden recording and the listener's pick.
function useAuditions(p: ToolProps, index: number) {
  const [played, mark] = useState<number[]>([])
  useEffect(() => {
    if (index < 0 || played.includes(index)) return
    const threshold = Math.min(0.09, (p.r[1] - p.r[0]) * 0.16)
    let raf = 0
    const wait = () => {
      if (p.player.elapsed() >= threshold)
        mark((prior) => (prior.includes(index) ? prior : [...prior, index]))
      else raf = requestAnimationFrame(wait)
    }
    wait()
    return () => cancelAnimationFrame(raf)
  }, [index, p.player.playing])
  return { played, reset: () => mark([]) }
}
function ABX({ p, pack, rounds, exit }: Session & { rounds: number }) {
  const { add, listen } = context(p)
  const [x, pick] = useState(() => randomSlot(2)),
    [trials, set] = useState<Verdict[]>([]),
    [done, finish] = useState(false)
  const [why, write] = useState(''),
    [pref, choose] = useState(''),
    [saved, save] = useState(false)
  const { played: heard, reset } = useAuditions(p, done ? -1 : ['A', 'B', 'X'].indexOf(p.player.playing))
  const scores = abxCounts(trials),
    last = trials.length >= rounds
  const play = (n: number) => {
    const k = n === 2 ? x : n
    p.player.play(['A', 'B', 'X'][n], [pack.clips[pack.order[k]]], p.r)
  }
  const guess = (choice: number) => {
    p.player.stop()
    set([...trials, { id: x, choice }])
    pick(randomSlot(2))
    reset()
  }
  if (done)
    return (
      <>
        <b>
          {tr('구별', 'Recognition', '識別')} {scores.correct} / {scores.tried}　
          {tr('모름', 'Unsure', '不明')} {scores.unknown}
        </b>
        {pack.same && (
          <p>
            {tr(
              '두 소리가 동일합니다. 개선 여부를 판단할 수 없습니다.',
              'The samples match. Improvement cannot be inferred.',
              '同一音声のため改善は判断できません。',
            )}
          </p>
        )}
        <p>
          ♡ {pref || '—'} · {why}
        </p>
        {pack.order.map((id, k) => (
          <div className="tool-line" key={k}>
            {k ? 'B' : 'A'} · {takeLabel(pack.rows[id])}
            {listen(pack.clips[id], p.r, '▶ ' + (k ? 'B' : 'A'))}
          </div>
        ))}
        <button onClick={exit}>{tr('다른 비교', 'New comparison', '別の比較')}</button>
      </>
    )
  return (
    <>
      <b>
        ABX · {trials.length} / {rounds}
      </b>
      <p>
        {tr(
          'A와 B를 듣고 X와 같은 쪽을 고르세요. 선호는 마지막에 따로 남깁니다.',
          'Listen to A and B, then identify X. Give a preference separately at the end.',
          'AとBを聴き、Xと同じ方を選択。好みは最後に別途記録。',
        )}
      </p>
      <div className="tools">
        {['A', 'B', 'X'].map((key, k) => (
          <button
            key={key}
            data-heard={heard.includes(k)}
            disabled={k === 2 && (last || !heard.includes(0) || !heard.includes(1))}
            onClick={() => play(k)}
          >
            ▶ {key}
            {heard.includes(k) && <span aria-hidden="true"> ✓</span>}
          </button>
        ))}
      </div>
      {!last ? (
        <div className="tools">
          {[0, 1, -1].map((k) => (
            <button key={k} disabled={!heard.includes(2)} onClick={() => guess(k)}>
              {k < 0 ? tr('모름', 'Unsure', '不明') : 'X = ' + (k ? 'B' : 'A')}
            </button>
          ))}
        </div>
      ) : (
        <>
          <Choose
            name={tr('선호', 'Preference', '好み')}
            value={pref}
            set={choose}
            items={[
              ['', '—'],
              ['A', 'A'],
              ['B', 'B'],
              ['≈', '≈'],
            ]}
          />
          <Field title={tr('이유', 'Why', '理由')} value={why} set={write} />
          <button
            disabled={saved}
            onClick={() => {
              p.player.stop()
              const ok = add({
                tag: 'ABX',
                text:
                  scores.correct +
                  '/' +
                  scores.tried +
                  ' · ? ' +
                  scores.unknown +
                  ' · ♡ ' +
                  (pref || '—') +
                  ' ' +
                  why +
                  (pack.same ? ' · A=B' : ''),
                values: [scores.correct, scores.tried, scores.unknown],
                data: JSON.stringify(trials),
                take: pack.rows[pack.order[0]].id,
                link: pack.rows[pack.order[1]].id,
              })
              if (ok) {
                save(true)
                finish(true)
              }
            }}
          >
            {tr('저장하고 공개', 'Save and reveal', '保存して公開')}
          </button>
        </>
      )}
      <button onClick={exit}>{tr('기록 없이 마치기', 'Exit without saving', '保存せず終了')}</button>
    </>
  )
}
function Multi({ p, pack, exit, criterion }: Session & { criterion: string }) {
  const { add, listen } = context(p)
  const [ratings, rate] = useState<(number | undefined)[]>([]),
    [done, end] = useState(false)
  const { played } = useAuditions(
    p,
    !done && p.player.playing.startsWith('#') ? Number(p.player.playing.slice(1)) - 1 : -1,
  )
  const rows = votes(pack.order, ratings)
  const unknown = tr('미평가', 'Unrated', '未評価')
  const duplicate = rows.find((x) => x.consistency != null)
  return (
    <>
      <p>
        {criterion} ·{' '}
        {tr(
          '한 기준으로만 1–5를 고르세요. 중복한 소리는 한 건으로 셉니다. 듣지 않은 녹음은 미평가로 남습니다.',
          'Rate one criterion from 1–5. Repeats count once. Unheard takes stay unrated.',
          '一基準で1〜5を選択。重複は1件、未試聴は未評価。',
        )}
      </p>
      {done ? (
        <>
          {rows.map(({ id, score }) => (
            <div key={id} className="tool-line">
              <b>{score ?? unknown}</b>
              {takeLabel(pack.rows[id])}
              {listen(
                pack.clips[id],
                p.r,
                '▶ ' + pack.order.flatMap((v, i) => (v === id ? ['#' + (i + 1)] : [])).join(' · '),
              )}
            </div>
          ))}
          <small>
            {tr('같은 소리의 평가 차이', 'Repeat difference', '同音の評価差')} {duplicate?.consistency ?? '—'}
          </small>
          <button onClick={exit}>{tr('다른 비교', 'New comparison', '別の比較')}</button>
        </>
      ) : (
        <>
          {pack.order.map((source, i) => (
            <div key={i} className="tool-line">
              <div className="tools">
                <button
                  data-heard={played.includes(i)}
                  onClick={() => {
                    p.player.play('#' + (i + 1), [pack.clips[source]], p.r)
                  }}
                >
                  ▶ #{i + 1}
                  {played.includes(i) && <span aria-hidden="true"> ✓</span>}
                </button>
                <Choose
                  name={criterion + ' ' + (i + 1)}
                  disabled={!played.includes(i)}
                  value={String(ratings[i] ?? '')}
                  set={(n) => {
                    if (!played.includes(i)) return
                    const x = [...ratings]
                    x[i] = n ? +n : undefined
                    rate(x)
                  }}
                  items={[
                    ['', unknown],
                    ...Array.from({ length: 5 }, (_, j): [string, string] => [String(j + 1), String(j + 1)]),
                  ]}
                />
              </div>
            </div>
          ))}
          <button
            onClick={() => {
              p.player.stop()
              const total = rows.filter((x) => x.score != null).length
              if (
                add({
                  tag: criterion,
                  text: total + ' / ' + rows.length + ' · Δ ' + (duplicate?.consistency ?? '—'),
                  values: [total, rows.length],
                  take: undefined,
                  data: JSON.stringify(rows.map((x) => ({ ...x, id: pack.rows[x.id].id }))),
                })
              )
                end(true)
            }}
          >
            {tr('여기까지 저장하고 공개', 'Save current ratings and reveal', 'ここまでを保存して公開')}
          </button>
          <button onClick={exit}>{tr('기록 없이 마치기', 'Exit without saving', '保存せず終了')}</button>
        </>
      )}
    </>
  )
}

function Sequence(p: ToolProps) {
  const { r, s } = p,
    { c, voice, guide, take, logs, add, go, listen, song } = context(p)
  const previous = useRecording(
    p,
    '',
    c.overlapping(r).filter((t) => t.id !== take?.id && !t.conditions?.mixed),
    tr('전 시도', 'Previous', '前回'),
  )
  const earlier = logs.find(
    (e) =>
      e.values?.length === 2 &&
      e.values[0] >= 0 &&
      e.values[0] <= 3 &&
      Number.isInteger(e.values[1]) &&
      e.values[1] >= 0 &&
      e.values[1] < 6,
  )
  const [gap, delay] = useState(earlier?.values?.[0] ?? 0.24),
    [order, arrange] = useState(earlier?.values?.[1] ?? 0),
    [idx, pick] = useState(-1)
  useEffect(() => pick(-1), [r[0], r[1], song.uid])
  const names = [
    tr('전 시도', 'Previous', '前回'),
    tr('이번', 'Current', '今回'),
    tr('가이드', 'Guide', 'ガイド'),
  ]
  const options = useMemo(
    () => [
      [0, 1, 2],
      [2, 0, 1],
      [1, 2, 0],
      [2, 1, 0],
      [0, 2, 1],
      [1, 0, 2],
    ],
    [],
  )
  const slots = useMemo(() => phraseSlots(song, r), [song.lyrics, r[0], r[1]])
  const earned = useMemo(() => (take ? evidenceFor(song, take, r) : []), [take, song, r[0], r[1]])
  const spec = taskCriteria(take?.conditions)
  const parts = slots.length
    ? slots.map((x) => ({ text: x.m.kana, r: x.range }))
    : earned.map((x) => ({ text: x.syllable || '#' + x.number, r: x.range }))
  const mark = ({ r: q }: { r: Segment }) =>
    earned.some(
      (x) =>
        q[0] < x.range[1] &&
        q[1] > x.range[0] &&
        (!x.valid ||
          (spec.mode !== 'rhythm' && Math.abs(x.row?.center ?? 0) > spec.cents) ||
          (spec.mode !== 'pitch' && take?.conditions?.checked && Math.abs(x.row?.onset ?? 0) > spec.entry)),
    )
  const at = parts[idx] ? idx : Math.max(0, parts.findIndex(mark))
  const selected = parts[at],
    clip = selected?.r
  const list = options[order] ?? options[0]
  const beat = 60 / (take?.conditions?.bpm ?? s.prefs.bpm)
  const preview = useMemo(
    () => (clip ? phraseSequence([previous.other, voice, guide], clip, beat, list, gap) : undefined),
    [previous.other, voice, guide, clip?.[0], clip?.[1], beat, list, gap],
  )
  if (!voice) return needVoice()
  if (!parts.length)
    return (
      <>
        {go('JP')}
        {go('F02')}
      </>
    )
  return (
    <>
      {previous.menu}
      {previous.id && !previous.other && (
        <small role="status">
          {tr('전 시도를 읽고 있습니다.', 'Loading prior take.', '前回の録音を読み込んでいます。')}
        </small>
      )}
      <Choose
        name={tr('모라 · ! 확인할 음', 'Mora · ! check', 'モーラ・! 要確認')}
        value={String(at)}
        set={(i) => {
          p.player.stop()
          pick(+i)
        }}
        items={parts.map((v, i) => [String(i), (mark(v) ? '! ' : '') + v.text + ' · ' + span(v.r)])}
      />
      <div className="fields">
        <Choose
          name={tr('순서', 'Order', '順番')}
          value={String(order)}
          set={(v) => {
            p.player.stop()
            arrange(+v)
          }}
          items={options.map((list, i) => [String(i), list.map((k) => names[k]).join(' → ')])}
        />
        <Num
          title={tr('간격 (초)', 'Gap (s)', '間隔 (秒)')}
          min={0}
          max={3}
          value={gap}
          step={0.01}
          set={(v) => {
            p.player.stop()
            delay(v)
          }}
        />
      </div>
      <div className="tools">
        <button
          onClick={() => {
            if (earlier) amend(s, earlier, { values: [gap, order] })
            else add({ values: [gap, order], take: undefined })
          }}
        >
          {earlier?.values?.[0] === gap && earlier.values[1] === order ? '✓ ' : ''}
          {tr('다음에도 이 순서와 간격 사용', 'Remember order and gap', '順番と間隔を保存')}
        </button>
        <button
          onClick={() => {
            p.player.stop()
            pick((at + 1) % parts.length)
          }}
        >
          {tr('다음 모라', 'Next mora', '次のモーラ')} →
        </button>
      </div>
      {preview ? (
        <div className="tool-line">
          <small>
            {list
              .map((k, j) => names[k] + (preview.present[j] ? '' : ' · ' + tr('빈칸', 'Missing', '空欄')))
              .join(' → ')}
          </small>
          {(!previous.id || previous.other) &&
            listen(preview.samples, clip, '▶ ' + selected.text + '　± 1 ♩')}
          <Retry p={p} r={cut(clip, beat).map((v) => Math.min(s.duration, v)) as Segment} />
        </div>
      ) : (
        <p>{tr('30초 이내로 고르세요.', 'Select at most 30 seconds.', '30秒以内を選択。')}</p>
      )}
    </>
  )
}
export default function Listening(p: ToolProps) {
  return p.id === 'N085' ? <Sequence {...p} /> : <Blind {...p} />
}
