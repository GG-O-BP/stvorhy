import { Command } from '../../Command.tsx'
import { useMemo, useState, useEffect } from 'react'
import { clamp, seconds, noteName, type Segment } from '../../audio/core.ts'
import { read, type Summary } from '../../history.ts'
import { single } from '../session.ts'
import { term } from '../../i18n/index.ts'
import { terms } from '../tools/Assessment.tsx'
import { Field, Num } from '../fields.tsx'
import {
  context,
  span,
  date,
  signed,
  Choose,
  History,
  needGuide,
  needVoice,
  cut,
  type ToolProps,
} from '../tools/shared.tsx'
import { amend, daysAfter, day, type LogItem } from '../tools/log.ts'
import { tr, label, title } from '../tools/catalog.ts'
import { useTakes, record } from '../tools/Next.tsx'
import { evidenceFor } from '../tools/progress.ts'
import { piano } from '../piano.ts'
import { taskCriteria, valueKey } from '../criteria.ts'
import { supportedTool } from './registry.ts'
import { Retry } from './UI.tsx'
import {
  calendar,
  localDate,
  compactPlan,
  remainingSeconds,
  readiness,
  assistance,
  correctionDelta,
  cueSeries,
  rotate,
  reviewQueue,
  direction,
  vote,
  settings,
  methodResults,
  type Phase,
  type Task,
} from './progress.ts'

const stages: Record<Phase, string> = {
  first: '첫 녹음|First take|初回録音',
  isolate: '어려운 한 줄|Hard lines|難しい行',
  join: '이어 부르기|Connect|つなげる',
  solo: '가이드 없이|Unaided|補助なし',
  show: '모의 공연|Mock performance|模擬本番',
}
function Calendar(p: ToolProps) {
  const { s } = p,
    { here, song, go, guide, listen } = context(p)
  const today = day()
  const goal = here.find((e) => e.tag === 'goal' && !e.done && e.due != null && e.due >= today)
  const [due, change] = useState(localDate(goal?.due ?? daysAfter(Date.now(), 13))),
    [minutes, set] = useState(goal?.value ?? 10)
  const [days, choose] = useState(goal?.values?.slice(1) ?? [1, 3, 5])
  const deadline = new Date(due + 'T00:00:00').getTime()
  const data = useMemo(
    () => calendar(song, deadline, days, minutes, goal?.values?.[0]),
    [song, song.lyrics, song.guide?.frames, deadline, days, minutes, goal, today],
  )
  if (!guide) return needGuide()
  const current =
    goal && goal.due === deadline && goal.value === minutes && goal.values?.slice(1).join() === days.join()
  const save = () => {
    const first = goal?.values?.[0] ?? day()
    const props = {
      tag: 'goal',
      value: minutes,
      due: deadline,
      values: [first, ...days],
      text: song.name,
      take: undefined,
    }
    if (goal) amend(s, goal, props)
    else context(p).add(props)
  }
  return (
    <>
      <div className="fields">
        <label>
          {tr('공연일', 'Performance date', '本番日')}
          <input
            type="date"
            min={localDate(day())}
            max={localDate(daysAfter(Date.now(), 730))}
            value={due}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <Num
          title={tr('하루 연습 (분)', 'Daily minutes', '1日の分数')}
          min={1}
          max={240}
          value={minutes}
          set={set}
        />
      </div>
      <div className="tools">
        {[1, 2, 3, 4, 5, 6, 0].map((i) => (
          <button
            aria-pressed={days.includes(i)}
            key={i}
            onClick={() => choose(days.includes(i) ? days.filter((d) => d !== i) : [...days, i])}
          >
            {new Date(2024, 0, 7 + i).toLocaleDateString(label('ko|en|ja'), { weekday: 'short' })}
          </button>
        ))}
      </div>
      <div className="next-match">
        <strong>
          {data.list.length}
          {tr('회 · 남은 줄 ', ' sessions · uncovered lines ', '回・未配置の行 ')}
          {data.remaining.length}
        </strong>
        {!!data.remaining.length && (
          <details>
            <summary>{tr('배치하지 못한 줄', 'Unscheduled lines', '未配置の行')}</summary>
            {data.remaining.map((x) => (
              <div key={x.r.join('/')} className="tools">
                {x.name} {listen(guide, x.r)}
              </div>
            ))}
          </details>
        )}
        {!!data.short.length && (
          <small>
            {tr('완곡에 시간이 더 필요합니다.', 'Allow more time for a full run.', '通しの時間不足。')}{' '}
            {seconds(song.duration)}
          </small>
        )}
        <button disabled={!!current || !data.list.length || deadline < day()} onClick={save}>
          {current
            ? tr('달력 저장됨', 'Plan saved', '保存済み')
            : tr('이 곡에 달력 저장', 'Save plan for this song', 'この曲の予定を保存')}
        </button>
      </div>
      <div className="tools">
        {go('N015')}
        {go('N014')}
      </div>
      {!data.list.length && (
        <small role="status">
          {tr(
            '공연일까지 연습할 요일을 하나 이상 고르세요.',
            'Choose an available day before the performance.',
            '本番までの練習曜日を選択。',
          )}
        </small>
      )}
      {data.list.map((row) => {
        const done = here.filter((q) => q.link === String(row.at) && q.tag === row.phase)
        return (
          <details key={row.at} open={row.at === day() || undefined} className="tool-line">
            <summary>
              {date(row.at)}　{label(stages[row.phase])} · {seconds(row.duration)}{' '}
              {done.length ? '✓ ' + done.length : ''}
            </summary>
            {!row.lines.length && go('N019')}
            {row.lines.map(({ name, r }) => (
              <div key={r[0]} className="tools">
                {listen(guide, r, '▶ ' + name + ' ' + seconds(r[0]))}
                <button
                  onClick={() => {
                    if (!current) save()
                    record(
                      p,
                      { link: String(row.at), tag: row.phase, text: name },
                      {
                        silentGuide: ['solo', 'show'].includes(row.phase),
                        stage: row.phase === 'show' ? '가사' : undefined,
                        taskRange: true,
                      },
                      r,
                    )
                  }}
                >
                  ● {label(stages[row.phase])}
                </button>
              </div>
            ))}
            <History p={p} rows={done} />
          </details>
        )
      })}
    </>
  )
}
const taskNames: Record<Task, string> = {
  warm: '준비 · 가볍게 허밍|Warm up · gentle hum|準備・ハミング',
  fix: '한 곳만 교정|One correction|一点練習',
  return: '원곡으로 녹음|Return to the song|原曲で録音',
  close: '듣고 마무리|Listen and reflect|聴いて振り返る',
}
function Minutes(p: ToolProps) {
  const { r } = p,
    { song, c, guide, voice, take, listen, here, add } = context(p)
  const session = here.find((q) => q.tag === 'plan' && day(q.at) === day() && !q.done)
  const [minutes, set] = useState(session?.value ?? 7)
  const finished = here.filter((e) => session && e.link === session.id)
  const [note, write] = useState('')
  const [now, tick] = useState(Date.now)
  const left = remainingSeconds(session ?? { value: minutes }, now)
  const running = session?.due != null && left > 0
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  const start = () => {
    const current = Date.now()
    tick(current)
    return add({
      tag: 'plan',
      value: minutes,
      due: current + minutes * 60000,
      text: song.name,
      take: undefined,
    })
  }
  const q: Segment = session
    ? (session.range.map((x) => clamp((x * session.tempo) / c.tempo, 0, p.s.duration)) as Segment)
    : r
  const { included, deferred } = compactPlan(
    left / 60,
    finished.map((x) => x.tag),
    q[1] - q[0],
  )
  const target = useMemo(() => {
    if (!take || !voice || !guide) return
    const spec = taskCriteria(take.conditions)
    const priority = (n: ReturnType<typeof evidenceFor>[number]) =>
      Math.max(
        spec.mode === 'rhythm' ? 0 : Math.abs(n.row?.center ?? 0) / Math.max(1, spec.cents),
        spec.mode === 'pitch' || n.row?.onset == null
          ? 0
          : Math.max(
              Math.abs(n.row.onset) / Math.max(1, spec.entry),
              Math.abs(n.row.duration) / Math.max(1, spec.length),
            ),
      )
    return evidenceFor(song, take, q)
      .filter((x) => x.valid)
      .sort((x, y) => priority(y) - priority(x))[0]?.range
  }, [song, take, voice, guide, q[0], q[1]])
  const focus: Segment = target
    ? [Math.max(q[0], target[0] - 0.22), Math.min(q[1], target[1] + 0.22)]
    : [q[0], Math.min(q[1], q[0] + 15)]
  const apply = (n: number) => {
    set(n)
    const current = Date.now()
    tick(current)
    if (session)
      amend(p.s, session, { value: n, due: running ? current + n * 60000 : undefined, values: [n * 60] })
  }
  return (
    <>
      <div className="tools">
        <Num
          title={tr('남은 시간 (분)', 'Remaining minutes', '残り時間（分）')}
          value={minutes}
          min={1}
          max={90}
          set={apply}
        />
        {[4, 7, 10].map((n) => (
          <button key={n} aria-pressed={n === minutes} onClick={() => apply(n)}>
            {n} min
          </button>
        ))}
      </div>
      <div className="jp-step">
        <strong role="timer" aria-live="off">
          {seconds(left)}
        </strong>
        {!session ? (
          <button className="primary" onClick={() => start()}>
            {tr('시간 재기', 'Start timer', '計測開始')}
          </button>
        ) : running ? (
          <button
            onClick={() => amend(p.s, session, { due: undefined, values: [remainingSeconds(session)] })}
          >
            {tr('시간 일시 정지', 'Pause timer', '計測を一時停止')}
          </button>
        ) : left > 0 ? (
          <button
            onClick={() => {
              const current = Date.now()
              tick(current)
              amend(p.s, session, { due: current + left * 1000 })
            }}
          >
            {tr('시간 계속 재기', 'Resume timer', '計測を再開')}
          </button>
        ) : (
          <span>
            {tr('시간을 늘리거나 마무리하세요.', 'Extend or finish.', '時間を延長するか終了します。')}
          </span>
        )}
      </div>
      <p>
        {tr(
          '완료한 단계는 유지합니다. 녹음은 시간에 맞춰 자동으로 자르지 않습니다.',
          'Adjusts future steps only. Recording is never cut by the timer.',
          '残りの課題だけ調整。録音は途中で切りません。',
        )}
      </p>
      {!guide && (
        <div className="tools">
          {context(p).go('JP')} {context(p).go('N124')}
        </div>
      )}
      {session && !included.length && !deferred.length && (
        <strong>{tr('오늘 계획을 마쳤어요.', 'All steps done.', '全ステップ完了。')}</strong>
      )}
      {finished.map((e) => (
        <small key={e.id}>
          ✓ {label(taskNames[e.tag as Task] ?? e.tag)}　{e.text}
        </small>
      ))}
      {included.map(({ task, seconds: len }, i) => (
        <div className={i ? 'tool-line' : 'next-match'} data-step={task} key={task}>
          <strong>
            {seconds(len)}　{label(taskNames[task])}
          </strong>
          <div className="tools">
            {task === 'close' ? (
              <>
                {listen(voice, q)}
                <Field title={tr('남긴 변화', 'What changed', '残った変化')} value={note} set={write} />
              </>
            ) : (
              listen(guide, task === 'fix' ? focus : q)
            )}
            {task !== 'close' && (
              <button
                onClick={() => {
                  const plan = session ?? start()
                  if (!plan) return
                  record(
                    p,
                    { tag: task, link: plan.id, value: len },
                    { intent: task === 'warm' ? '낭독 재현' : '따라 부르기' },
                    task === 'fix'
                      ? focus
                      : task === 'warm'
                        ? [q[0], Math.min(q[1], q[0] + Math.min(20, len))]
                        : q,
                  )
                }}
              >
                ● {label(taskNames[task])}
              </button>
            )}
            <button
              onClick={() => {
                const plan = session ?? start()
                if (plan)
                  add({
                    tag: task,
                    link: plan.id,
                    value: len,
                    text: task === 'close' ? note : '',
                    take: undefined,
                  })
              }}
            >
              ✓ {tr('완료', 'Done', '完了')}
            </button>
          </div>
        </div>
      ))}
      {!!deferred.length && (
        <p>
          {tr('다음으로 미룸', 'Deferred', '次回へ')} · {deferred.map((t) => label(taskNames[t])).join(' · ')}
        </p>
      )}
      {session && (
        <button onClick={() => amend(p.s, session, { done: true })}>
          {tr('이번 연습 마치기', 'Finish practice', '今回を終了')}
        </button>
      )}
      <div className="tools">
        <button onClick={() => c.browse('N016', focus)}>{title('N016')}</button>
        {context(p).go('JP')}
      </div>
    </>
  )
}
const states = ['new', 'changed', 'retry', 'help', 'solo', 'repeat']
const stateNames = [
  '아직 안 부름|Untried|未練習',
  '편곡 변경|Arrangement changed|編曲変更',
  '다시 확인|Recheck|再確認',
  '도움받음|With help|補助あり',
  '혼자 성공|Unaided pass|自力で成功',
  '다른 날 재현|Repeated on a later day|別の日にも再現',
]
function MapView(p: ToolProps) {
  const { song, c, guide, listen, go } = context(p)
  const items = useTakes(p, 'song')
  const data = useMemo(() => readiness(song, items, c.key, c.tempo), [song, items, c.key, c.tempo])
  if (!guide) return needGuide()
  const next = [...data].sort(
    (x, y) => states.indexOf(x.state) - states.indexOf(y.state) || x.tried - y.tried,
  )[0]
  return (
    <>
      <p>
        {tr(
          '현재 키와 속도에서 한 줄 전체를 확인합니다. 혼자 성공은 도움 없이 확인한 모든 음이 있고 85% 이상 통과한 경우입니다.',
          'Each line, this key and speed. Independent means all notes verified with an unaided pass of at least 85%.',
          '現在のキーと速度で各行を確認。全音を確認し補助なし85%以上で成功。',
        )}
      </p>
      {next && (
        <div className="next-match">
          <b>
            {tr('먼저 확인', 'Check first', '最初に確認')} · {next.name}
          </b>
          <div className="tools">
            {listen(guide, next.r)}
            <Retry p={p} r={next.r} />
          </div>
        </div>
      )}
      <div className="tools">
        {go('N017')}
        {go('N013')}
      </div>
      {data.map((x, i) => (
        <div className="tool-line" key={i}>
          <b>
            {i + 1}　{x.name}
          </b>
          <small>
            {label(stateNames[states.indexOf(x.state)])} · {x.tried} {tr('회', 'takes', '回')} · {x.days}{' '}
            {tr('일', 'days', '日')}
          </small>
          <div className="tools">
            {listen(guide, x.r)}
            <button onClick={() => c.browse('N017', x.r)}>{title('N017')}</button>
          </div>
        </div>
      ))}
    </>
  )
}
function Correction(p: ToolProps) {
  const { s, r } = p,
    { take, voice, guide, c, song, logs, listen, add } = context(p)
  const [position, choose] = useState(0)
  const [stats, render] = useState('')
  const [archive, selectArchive] = useState('')
  const stored = logs.filter(
    (q) => q.tag === 'before' && q.done && q.values?.length === 3 && c.records.some((t) => t.id === q.take),
  )
  const saved = stored.find((q) => q.id === archive)
  const prompt =
    saved ??
    logs.find(
      (q) =>
        q.tag === 'before' && q.values?.length === 3 && !q.done && c.records.some((t) => q.take === t.id),
    )
  const base = c.records.find((t) => t.id === prompt?.take)
  const follow = logs.filter((q) => prompt && q.link === prompt.id)
  const restore = async () => {
    if (!base || !prompt) return
    p.player.stop()
    if (c.before && song.uid !== base.source && song.kind === '건반 음형') c.before()
    if (await restoreTake(p, prompt)) c.browse(p.id, prompt.range)
  }
  const notes = useMemo(
    () => (take && voice && guide ? evidenceFor(song, take, r) : []),
    [take, voice, guide, ...r],
  )
  const one = notes[position] ?? notes[0]
  const target = prompt?.values ?? (one ? [...one.range, one.goal.pitch] : undefined)
  const compare = async (other: Summary) => {
    if (!base || !target || !prompt) return
    const [a, b] = await Promise.all([read(base.id), read(other.id)])
    const measure = (song: typeof a, t: Summary) =>
      evidenceFor(song, t, prompt.range).find((x) => x.valid && Math.abs(target[0] - x.goal.start) < 0.04)
        ?.row
    const x = measure(a, base),
      y = measure(b, other)
    const delta = (l?: number, m?: number, unit = ' ct') => {
      const v = correctionDelta(base, other, l, m, [target[0], target[1]])
      return v.gain == null
        ? tr('청취만', 'Listen only', '試聴のみ') +
            ' ' +
            v.diff.map((k) => tr(terms[k] ?? k, k, k)).join(', ')
        : signed(l, unit) +
            ' → ' +
            signed(m, unit) +
            ' · ' +
            tr('오차 감소', 'Error reduction', '誤差の減少') +
            ' ' +
            signed(v.gain, unit)
    }
    const spec = taskCriteria(base.conditions)
    if (base.profile !== c.profile || other.profile !== c.profile) return
    render(
      [
        spec.mode !== 'rhythm' && delta(x?.center, y?.center),
        spec.mode !== 'pitch' && delta(x?.onset, y?.onset, ' ms'),
      ]
        .filter(Boolean)
        .join(' / '),
    )
  }
  if (!prompt || !base || !target) {
    const history = !!stored.length && (
      <details>
        <summary>
          {tr('마친 교정 묶음', 'Past corrections', '終了した練習')} · {stored.length}
        </summary>
        {stored.map((g) => (
          <button
            key={g.id}
            onClick={() => {
              render('')
              selectArchive(g.id)
            }}
          >
            {g.text} · {date(g.at)} · {span(g.range)}
          </button>
        ))}
      </details>
    )
    if (!take || !voice || !guide || !one)
      return (
        <>
          {history}
          {!voice || !take ? needVoice() : needGuide()}
        </>
      )
    return (
      <>
        <Choose
          name={tr('교정할 음', 'Target note', '練習音')}
          items={notes.map((q, i) => [
            String(i),
            noteName(q.goal.pitch) + ' · ' + q.syllable + ' · ' + span(q.range),
          ])}
          value={String(position)}
          set={(n) => choose(+n)}
        />
        <div className="tools">
          {listen(voice, cut(one.range))}
          <button
            onClick={() =>
              add({
                tag: 'before',
                data: JSON.stringify({ ...c.setting, range: r }),
                text: one.syllable || noteName(one.goal.pitch),
                values: [...one.range, one.goal.pitch],
              })
            }
          >
            {tr('이 시도를 시작점으로', 'Use as baseline', 'この録音を基準に')}
          </button>
        </div>
        {history}
      </>
    )
  }
  const q: Segment = [target[0], target[1]]
  return (
    <>
      <b>
        {base.title} · {prompt.text}
      </b>
      <div className="tools">
        {listen(base, cut(q), tr('▶ 전', '▶ Before', '▶ 前'))}
        {!saved && (
          <>
            <button
              onClick={() => {
                if (
                  c.before &&
                  song.uid !== base.source &&
                  follow.some((e) => e.take === take?.id && e.tag === 'practice')
                )
                  c.before()
                const demo = piano(
                  [-2, 0, 2, 0].map((n, i) => ({
                    note: target[2] + n,
                    start: i * 0.5,
                    end: i * 0.5 + 0.42,
                    text: 'あ',
                  })),
                  noteName(target[2]),
                  s.prefs.a4,
                )
                c.practice(demo, 120, true)
                record(
                  { ...p, r: [0, demo.duration] },
                  { tag: 'practice', link: prompt.id, text: prompt.text },
                )
              }}
            >
              ● {tr('교정 음형', 'Practice pattern', '練習音型')}
            </button>
            <button onClick={() => void restore().catch(s.error)}>
              {tr('처음 조건으로 복귀', 'Return to original conditions', '元に戻す')}
            </button>
            {song.uid === base.source && (
              <button
                onClick={() => {
                  const k = (base.conditions?.tempo ?? 1) / c.tempo
                  record(
                    p,
                    { tag: 'after', text: prompt.text, link: prompt.id },
                    { reviewCriteria: base.conditions?.criteria, intent: base.conditions?.intent },
                    [prompt.range[0] * k, Math.min(s.duration, prompt.range[1] * k)],
                  )
                }}
              >
                ● {tr('원곡 재시도', 'Retry song', '原曲を再試行')}
              </button>
            )}
          </>
        )}
      </div>
      {follow.map((e) => {
        const t = c.records.find((t) => t.id === e.take)
        return (
          t && (
            <div className="tools" key={e.id}>
              {listen(
                t,
                e.tag === 'practice'
                  ? e.range
                  : cut(
                      q.map(
                        (x) => (x * (base.conditions?.tempo ?? 1)) / (t.conditions?.tempo ?? 1),
                      ) as Segment,
                    ),
                '▶ ' +
                  (e.tag === 'practice' ? '♫' : tr('후', 'After', '後')) +
                  ' ' +
                  new Date(e.at).toLocaleTimeString(),
              )}
              {e.tag === 'after' && (
                <button onClick={() => void compare(t).catch(s.error)}>
                  {tr('전후 비교', 'Compare', '前後比較')}
                </button>
              )}
            </div>
          )
        )
      })}
      {stats && <p role="status">{stats}</p>}
      {saved ? (
        <button
          onClick={() => {
            render('')
            selectArchive('')
          }}
        >
          {tr('현재 연습으로', 'Current practice', '今の練習へ')}
        </button>
      ) : (
        <button
          onClick={() => {
            render('')
            amend(s, prompt, { done: true })
          }}
        >
          {tr('묶음 마치기', 'Close group', 'まとめを終了')}
        </button>
      )}
    </>
  )
}

const assistNames = {
  guide: '가이드와 함께|With guide|ガイドあり',
  first: '첫 음만|First note|初音のみ',
  solo: '도움 없이|Unaided|補助なし',
  unknown: '조건 미상|Unknown|条件不明',
}
const grade = (t: Summary) =>
  !t.observation?.assessment?.reason && t.observation?.assessment?.pass != null
    ? t.observation.assessment.pass + '%'
    : '—'
function Independence(p: ToolProps) {
  const { r } = p,
    { c, guide, listen, go } = context(p)
  if (!guide) return needGuide()
  const { series, next } = cueSeries(c.related, r)
  return (
    <>
      <p>
        {tr(
          '같은 키·속도의 기록을 도움별로 나누어 봅니다. 첫 음은 먼저 듣고, 녹음할 때는 가이드를 끕니다.',
          'Same key and speed, separate aids. Hear the first note before recording without guide.',
          '同じキー・速度で補助別に表示。初音を聴いた後はガイドなし。',
        )}
      </p>
      {(['guide', 'first', 'solo'] as const).map((key) => {
        const list = series.filter((t) => assistance(t) === key)
        return (
          <div className="tool-line" key={key}>
            <b>
              {label(assistNames[key])} · {list.length}
            </b>
            <button
              disabled={!!c.layer && key !== 'guide'}
              onClick={() =>
                record(
                  p,
                  { tag: key },
                  {
                    guideLevel: key === 'guide' ? p.s.mix.guide || 0.65 : 0,
                    silentGuide: key !== 'guide',
                    echo: key === 'first',
                    firstNote: key === 'first',
                    intent: '따라 부르기',
                  },
                  r,
                )
              }
            >
              ● {label(assistNames[key])}
            </button>
            {list
              .slice(-4)
              .reverse()
              .map((t) => (
                <div className="tools" key={t.id}>
                  {listen(t, r, '▶ ' + new Date(t.created).toLocaleString())}
                  <small>
                    {grade(t)} · {t.conditions?.guide}× ·{' '}
                    {t.conditions?.support && term(t.conditions.support)}
                  </small>
                </div>
              ))}
          </div>
        )
      })}
      {c.layer && (
        <p>
          {tr(
            '겹쳐 듣는 성부를 먼저 해제하세요.',
            'Remove the layer for unaided takes.',
            '補助パートを外してください。',
          )}
        </p>
      )}
      <div className="tools">
        {next ? (
          <>
            {tr('다른 날 첫 시도', 'First on a later day', '別日の初回')} ·{' '}
            {label(assistNames[assistance(next)])} {listen(next, r, '▶ ' + date(next.created))}
          </>
        ) : (
          go('B03')
        )}
        {go('N022')}
      </div>
    </>
  )
}
async function restoreTake(p: ToolProps, e: LogItem) {
  const { c } = context(p),
    { s } = p
  const t = c.records.find((t) => t.id === e.take)
  if (!t || t.profile !== c.profile || (e.source && t.source !== e.source) || s.waiting || s.liveOn || s.mode)
    return
  p.player.stop()
  await s.recall(t)
  if (s.current?.id !== t.id || c.profile !== t.profile) return
  const setting = settings(e.data)
  if (
    setting &&
    setting.source === t.source &&
    setting.tempo === c.tempo &&
    setting.key === c.key &&
    setting.range[1] <= s.duration + 0.02
  ) {
    s.mix = { guide: setting.mix.guide, backing: setting.mix.backing, student: setting.mix.student }
    s.offset = setting.offset
    s.set({ bpm: setting.bpm, count: setting.count })
  }
  const q: Segment = [clamp(e.range[0], 0, s.duration), clamp(e.range[1], 0, s.duration)]
  if (!s.free && q[1] > q[0]) s.setLoop(q, true)
  return t
}
function Alternating(p: ToolProps) {
  const { s, r } = p,
    { take, c, add, logs, listen } = context(p)
  const [goal, set] = useState(''),
    [id, pick] = useState('')
  const tasks = logs
    .filter((q) => q.tag === 'task' && !q.done && c.records.some((t) => q.take === t.id))
    .reverse()
    .slice(0, 3)
  const source = c.records.find((t) => t.id === id) ?? take ?? c.records[0]
  const group = tasks.map((q) => q.id).join(',')
  const results = logs.filter((q) => q.data === group && q.tag !== 'task').reverse()
  const next = rotate(tasks, results.length)
  const open = async (e: LogItem) => {
    if (!(await restoreTake(p, e))) return
    c.browse(p.id, e.range)
  }
  return (
    <>
      <p>
        {tr(
          '2~3개를 고르면 처음 소절로 돌아와 가이드 없이 확인합니다.',
          'Alternate two or three tasks, then return unaided.',
          '2～3課題の後、最初を補助なしで確認。',
        )}
      </p>
      {tasks.length < 3 && (
        <>
          {!!c.records.length && (
            <Choose
              name={tr('소절이 있는 녹음', 'Choose a take', '録音を選択')}
              value={source.id}
              set={pick}
              items={c.records.map((x) => [x.id, x.title + ' · ' + new Date(x.created).toLocaleString()])}
            />
          )}
          <Field title={tr('한 가지 목표', 'One goal', '目標を一つ')} value={goal} set={set} />
          {source ? (
            <button
              disabled={!source.conditions}
              onClick={() => {
                const x = source.conditions!
                const q = source.id === take?.id ? r : x.range
                const setting =
                  source.id === take?.id
                    ? { ...c.setting, range: q }
                    : {
                        source: source.source,
                        title: source.title,
                        tempo: x.tempo,
                        key: x.key,
                        backingKey: x.backingKey,
                        range: q,
                        mix: source.mix,
                        offset: source.offset ?? 0,
                        bpm: x.bpm,
                        count: s.prefs.count,
                      }
                add({
                  tag: 'task',
                  take: source.id,
                  text: goal.trim() || source.title,
                  source: source.source,
                  range: q,
                  key: x.key,
                  tempo: x.tempo,
                  data: JSON.stringify(setting),
                })
                set('')
              }}
            >
              + {String.fromCharCode(65 + tasks.length)}
            </button>
          ) : (
            needVoice()
          )}
        </>
      )}
      {tasks.map((e, i) => (
        <div className="tool-line" key={e.id}>
          <b>
            {String.fromCharCode(65 + i)} · {e.text}
          </b>
          <small>
            {span(e.range)} · {signed(e.key)} · {e.tempo}×
          </small>
          <div className="tools">
            {listen(
              c.records.find((t) => t.id === e.take),
              e.range,
            )}
            <button onClick={() => amend(s, e, { done: true })}>×</button>
          </div>
        </div>
      ))}
      {tasks.length >= 2 &&
        (next ? (
          <div className="next-match">
            <strong>
              {next.returning
                ? tr('다시 A · 가이드 없이', 'Back to A · unaided', 'Aに戻る・補助なし')
                : String.fromCharCode(65 + results.length)}
              　{next.item.text}
            </strong>
            {next.item.take === take?.id && c.key === next.item.key && c.tempo === next.item.tempo ? (
              <button
                onClick={() =>
                  record(
                    p,
                    {
                      tag: next.returning ? '↩' : '●',
                      link: next.item.id,
                      data: group,
                      text: next.item.text,
                    },
                    {
                      silentGuide: next.returning,
                      hideLyrics: next.returning,
                      reviewCriteria: take?.conditions?.criteria,
                      intent: take?.conditions?.intent,
                    },
                    next.item.range,
                  )
                }
              >
                ● {tr('교대 녹음', 'Record turn', '交互録音')}
              </button>
            ) : (
              <button onClick={() => void open(next.item).catch(s.error)}>
                {tr('곡과 조건 불러오기', 'Restore song and settings', '曲と設定を復元')}
              </button>
            )}
          </div>
        ) : (
          <button
            onClick={() =>
              c.update({
                entries: c.book.entries?.map((e) => (tasks.includes(e) ? { ...e, done: true } : e)),
              })
            }
          >
            {tr('묶음 마치기', 'Finish sequence', '交互練習を終了')}
          </button>
        ))}
      <History p={p} rows={results} />
    </>
  )
}
function Queue(p: ToolProps) {
  const { s } = p,
    { c, b, logs, add, listen, go } = context(p)
  const [budget, set] = useState(7),
    [n, limit] = useState(3)
  const rows = reviewQueue(b.entries ?? [], c.records, budget, n)
  const run = async (e: LogItem) => {
    const restored = await restoreTake(p, e)
    if (!restored) return
    c.start({
      ...single,
      reviewCriteria: restored.conditions?.criteria,
      intent: restored.conditions?.intent,
      stage: '화면 숨김',
      taskRange: true,
      silentGuide: true,
      log: { tool: 'B03', details: { link: e.id, text: e.text, tag: '↩' }, returnTo: p.id },
    })
  }
  return (
    <>
      <div className="fields">
        <Num
          title={tr('오늘 분량 (분)', 'Minutes today', '今日の分数')}
          min={1}
          max={120}
          value={budget}
          set={set}
        />
        <Num title={tr('최대 구절', 'Max phrases', '上限フレーズ')} min={1} max={100} value={n} set={limit} />
      </div>
      <p>
        {rows.filter((x) => !x.reason).length} / {rows.length} ·{' '}
        {tr(
          '고정, 최근 독립 시도, 기한, 길이 순입니다. 내일로 넘어가도 감점은 없습니다.',
          'Pinned, unaided misses, date, duration. No late penalties.',
          '固定・直近の失敗・期限・長さの順。遅延減点なし。',
        )}
      </p>
      {!rows.length && go('B03')}
      {rows.map(({ e, date: due, cost, pinned, urgent, reason, source }) => (
        <div className={reason ? 'tool-line' : 'next-match'} key={e.id}>
          <strong>
            {e.text} · {cost}s
          </strong>
          <small>
            {date(due)}　{urgent && tr('독립 시도 복습', 'Review unaided', '自力で再確認')}{' '}
            {reason &&
              label(
                {
                  budget: '시간 부족|Over budget|時間不足',
                  count: '개수 초과|Limit reached|件数上限',
                  missing: '녹음이 없음|Missing take|録音なし',
                }[reason] ?? reason,
              )}
          </small>
          <div className="tools">
            <button
              aria-pressed={pinned}
              onClick={() => {
                const prev = logs.find((v) => v.link === e.id && v.tag === '★')
                if (prev) amend(s, prev)
                else add({ tag: '★', link: e.id, take: undefined })
              }}
            >
              ★ {tr('고정', 'Pin', '固定')}
            </button>
            {listen(source, e.range)}
            {!reason && (
              <button onClick={() => void run(e).catch(s.error)}>
                ● {tr('첫 시도', 'First try', '初回')}
              </button>
            )}
          </div>
        </div>
      ))}
    </>
  )
}
function Guess(p: ToolProps) {
  const { s, r } = p,
    { take, c, logs, listen, add, guide, go } = context(p)
  const [confidence, set] = useState(60),
    [quiz, pick] = useState(''),
    [result, show] = useState('')
  const latest = logs.find((e) => e.take === take?.id && e.tag === 'guess')
  const old = logs.filter((e) => e.tag === 'guess' && e.done != null)
  const mismatch = old.filter(
    (e) =>
      !e.done &&
      e.take &&
      c.records.some(
        (t) =>
          t.id === e.take &&
          direction(t) &&
          direction(t) === e.value &&
          valueKey(taskCriteria(t.conditions)) === e.data,
      ) &&
      e.data === valueKey(taskCriteria(take?.conditions)),
  )
  const sample = mismatch.find((e) => e.id === quiz)
  const item = c.records.find((t) => t.id === sample?.take)
  const name = (n: number) =>
    label(['낮음|Flat|低い', '모름|Unsure|不明', '높음|Sharp|高い', '선호만|Preference|好み'][n + 1])
  const options = (t: Summary, training = false) => (
    <div className="tools">
      {[-1, 1, 0, ...(training ? [] : [2])].map((n) => (
        <button
          key={n}
          disabled={training && !!result}
          onClick={() => {
            const score = vote(t, n)
            if (training) {
              show(
                (score == null ? '—' : score ? '✓' : '×') +
                  ' ' +
                  signed(t.observation?.assessment?.signed, ' ct'),
              )
              return
            }
            c.predict = undefined
            add({
              tag: 'guess',
              range: t.conditions?.range ?? r,
              text: name(n),
              values: [n, confidence],
              value: direction(t),
              done: score,
              data: valueKey(taskCriteria(t.conditions)),
            })
            s.emit()
          }}
        >
          {name(n)}
        </button>
      ))}
    </div>
  )
  return (
    <>
      {guide ? (
        <button onClick={() => record(p, { tag: 'trial' }, { stage: '화면 숨김', taskRange: true }, r)}>
          {tr('결과 가리고 녹음', 'Record with results hidden', '結果を隠して録音')}
        </button>
      ) : (
        needGuide()
      )}
      {take && !latest ? (
        <>
          {listen(take, take.conditions?.range ?? r, '▶ X')}
          <Num
            title={tr('확신 %', 'Confidence %', '確信度 %')}
            min={0}
            max={100}
            value={confidence}
            set={set}
          />
          {options(take)}
        </>
      ) : (
        latest && (
          <div className="next-match">
            {latest.text}　{latest.values?.[1]}%　
            {latest.done == null
              ? tr('집계 제외', 'Unscored', '集計外')
              : signed(take?.observation?.assessment?.signed, ' ct')}
          </div>
        )
      )}
      {(!take || latest) && (
        <>
          <small>
            ✓ {old.filter((e) => e.done).length} / {old.length} ·{' '}
            {tr(
              '기준 이내·보류·선호 제외',
              'In-tolerance, uncertain and preference excluded',
              '許容内・保留・好みを除外',
            )}
          </small>
          {mismatch.length > 0 && (
            <button
              onClick={() => {
                pick(mismatch[(mismatch.findIndex((x) => x.id === quiz) + 1) % mismatch.length].id)
                show('')
              }}
            >
              {tr('방향을 다르게 들은 소리', 'Direction quiz', '方向を間違えた音')}
            </button>
          )}
          {item && sample && (
            <>
              {listen(item, sample.range, '▶ X')}
              {options(item, true)}
              <b>{result}</b>
            </>
          )}
          {go('B07')}
        </>
      )}
    </>
  )
}

function Resume(p: ToolProps) {
  const { s } = p,
    { logs, b, c, listen, add, take } = context(p)
  const [text, set] = useState('')
  const save = () => {
    if (
      take &&
      add({
        tag: '',
        text: text || take.title,
        values: [1, 1, 0],
        link: take.taskId,
        data: JSON.stringify({ ...c.setting, range: p.r }),
      })
    )
      set('')
  }
  return (
    <>
      <p>
        {tr(
          '먼저 녹음을 들으세요. 이어가기는 곡과 구간만 열며 마이크와 카메라는 켜지지 않습니다.',
          'Preview first. Resume opens the song and range without starting the mic or camera.',
          '試聴してから再開。マイクとカメラは開始しません。',
        )}
      </p>
      {take && (
        <div className="fields">
          <Field title={tr('다음 한 가지', 'Next step', '次の一歩')} value={text} set={set} />
          <Command symbol="save" label={tr('여기 저장', 'Bookmark here', 'ここを保存')} onClick={save} />
        </div>
      )}
      {!logs.some((e) => e.take && !e.done) && !take && needVoice()}
      {logs
        .filter((e) => e.take && !e.done)
        .map((e) => {
          const ref = c.records.find(
            (t) => t.id === e.take && t.profile === c.profile && t.source === e.source,
          )
          const task = b.tasks.find((x) => x.id === e.link && x.source === ref?.source)
          const config = settings(e.data)
          const active =
            take &&
            take.id === ref?.id &&
            c.key === e.key &&
            c.tempo === e.tempo &&
            (!config ||
              (s.offset === config.offset &&
                s.prefs.count === config.count &&
                s.prefs.bpm === config.bpm &&
                valueKey(s.mix) === valueKey(config.mix)))
          const left = e.values?.[2] ?? 0
          const dest = supportedTool(e.tag) && e.tag !== p.id ? e.tag : undefined
          if (!ref) return null
          const resume = async () => {
            if (await restoreTake(p, e)) c.browse(p.id, e.range)
          }
          return (
            <div key={e.id} className="next-match">
              <strong>
                {e.text} · {span(e.range)}
              </strong>
              <small>
                {date(e.at)} · {signed(e.key)} · {e.tempo}×　{e.values?.[0]} / {e.values?.[1]}　
                {dest && title(dest)}
              </small>
              {task && (
                <small>
                  {task.goal} ·{' '}
                  {task.submittedAt
                    ? tr('제출함', 'Submitted', '提出済み')
                    : tr('제출 준비', 'Prepare submission', '提出準備')}
                </small>
              )}
              <div className="tools">
                {listen(ref, e.range)}
                {!active || span(c.range) !== span(e.range) ? (
                  <button onClick={() => void resume().catch(s.error)}>
                    {tr('이어서 열기', 'Resume', '再開')}
                  </button>
                ) : (
                  <>
                    {dest && <button onClick={() => c.browse(dest, e.range)}>{title(dest)}</button>}
                    {task && (
                      <Command
                        symbol="open"
                        label={tr('과제 열기', 'Open task', '課題を開く')}
                        onClick={() => c.assignmentDesk(task)}
                      />
                    )}
                    {left > 0 ? (
                      <button
                        onClick={() => {
                          s.setLoop(e.range, true)
                          c.start({
                            ...single,
                            reviewCriteria: ref.conditions?.criteria,
                            intent: ref.conditions?.intent,
                            silentGuide: ref.conditions?.guide === 0,
                            stage: dest === 'N020' || dest === 'B07' ? '화면 숨김' : undefined,
                            rounds: Math.min(left, 12),
                            log: { tool: dest ?? 'N021', details: { tag: '↩' }, returnTo: dest ?? p.id },
                          })
                        }}
                      >
                        ● {tr('남은 회차', 'Remaining rounds', '残り')} {left}
                      </button>
                    ) : (
                      <Retry p={p} r={e.range} />
                    )}
                  </>
                )}
                <Command
                  symbol="cancel"
                  label={tr('목록에서 닫기', 'Dismiss', '一覧から閉じる')}
                  onClick={() => amend(s, e, { done: true })}
                />
              </div>
            </div>
          )
        })}
    </>
  )
}
const drills = ['낭독|Spoken|朗読', '허밍|Hum|ハミング', '느리게 부르기|Slower|ゆっくり']
function Methods(p: ToolProps) {
  const { s, r } = p,
    { c, take, here, listen, guide, go } = context(p)
  const audio = useTakes(p, 'song')
  const rows = useMemo(
    () => methodResults(here, c.records, audio),
    [audio, c.book.entries, s.records, s.song.uid],
  )
  const report = (diff: string[]) =>
    diff.map((k) => tr(terms[k] ?? k, k, k)).join(', ') || tr('확인한 음 부족', 'Too few notes', '確認音不足')
  const followRange = (r: Segment, base?: Summary, other?: Summary) =>
    r.map((t) => (t * (base?.conditions?.tempo ?? 1)) / (other?.conditions?.tempo ?? 1)) as Segment
  const start = async (i: number) => {
    if (!take) return
    const [a, b] = r,
      old = s.tempo
    p.player.stop()
    const meta = {
      tag: 'drill',
      text: label(drills[i]),
      value: i,
      link: take.id,
      range: r,
      data: JSON.stringify({ ...c.setting, range: r }),
    }
    if (i === 2) {
      await s.recall(take)
      if (s.current?.id !== take.id) return
      await s.change(0.8, s.key)
      if (s.tempo !== 0.8 || s.song.uid !== take.source || c.profile !== take.profile) return
    }
    const ratio = i === 2 ? 1 / 0.8 : old / s.tempo
    const q: Segment = [a * ratio, Math.min(s.duration, b * ratio)]
    record(
      { ...p, r: q },
      meta,
      {
        role: i === 0 ? '낭독' : '수강생',
        silentGuide: i === 0,
        intent: i === 0 ? '낭독 재현' : '따라 부르기',
        instruction: label(drills[i]),
      },
      q,
    )
  }
  const trial = async (e: LogItem, t: Summary) => {
    if (!(await restoreTake(p, { ...e, take: t.id }))) return
    record(
      { ...p, r: e.range },
      { tag: 'retry', link: e.id, text: e.text },
      { silentGuide: true, reviewCriteria: t.conditions?.criteria, intent: t.conditions?.intent },
      e.range,
    )
  }
  return (
    <>
      <p>
        {tr(
          '원곡 한 소절과 연습법을 고르고 같은 구간을 도움 없이 다시 부르세요. 다른 날의 첫 재현을 따로 봅니다.',
          'Pick a method, then retry the original unaided. Later days are tracked separately.',
          '練習後に同じ区間を補助なしで歌い直し、別日の再現を分けて表示。',
        )}
      </p>
      {take && guide ? (
        <div className="tools">
          {drills.map((x, i) => (
            <button key={x} onClick={() => void start(i).catch(s.error)}>
              ● {label(x)}
            </button>
          ))}
        </div>
      ) : (
        needVoice()
      )}
      {rows.map(({ e, before, attempts, first, now, nowDiff, later, laterDiff, longTerm }) => (
        <div className="tool-line" key={e.id}>
          <strong>
            {e.text} · {date(e.at)} · {span(e.range)}
          </strong>
          <small>
            {tr('독립 시도', 'Unaided tries', '自力の試行')} {attempts} · {tr('당일', 'Same day', '当日')}{' '}
            {signed(now, '%p')} ·{' '}
            {later ? date(later.created) : tr('다른 날 대기', 'Await later day', '別日待ち')}{' '}
            {signed(longTerm, '%p')}
          </small>
          {first && now == null && (
            <small>
              {tr('당일 비교 보류', 'Same-day comparison withheld', '当日の比較保留')} · {report(nowDiff)}
            </small>
          )}
          {later && longTerm == null && (
            <small>
              {tr('비교 보류', 'Comparison withheld', '比較保留')} · {report(laterDiff)}
            </small>
          )}
          <div className="tools">
            {listen(before, e.range, tr('▶ 처음', '▶ Before', '▶ 最初'))}
            {listen(first, followRange(e.range, before, first), tr('▶ 당일', '▶ Same day', '▶ 当日'))}
            {listen(later, followRange(e.range, before, later), tr('▶ 다른 날', '▶ Later', '▶ 別日'))}
            {before && (
              <button onClick={() => void trial(e, before).catch(s.error)}>
                ● {tr('원곡 무가이드 확인', 'Check original unaided', '原曲で確認')}
              </button>
            )}
          </div>
        </div>
      ))}
      {go('N017')}
    </>
  )
}
export default function Plan(p: ToolProps) {
  const Panel = (
    {
      N013: Calendar,
      N014: Minutes,
      N015: MapView,
      N016: Correction,
      N017: Independence,
      N018: Alternating,
      N019: Queue,
      N020: Guess,
      N021: Resume,
      N022: Methods,
    } as Record<string, (p: ToolProps) => React.ReactNode>
  )[p.id]
  return <Panel key={p.r.join('/')} {...p} />
}
