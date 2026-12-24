import { Command } from '../../Command.tsx'
import { useState, useRef, useEffect } from 'react'
import { seconds, type Segment, clamp } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import { readAsset, putAsset, type Summary } from '../../history.ts'
import { context, Choose, span, type ToolProps } from '../tools/shared.tsx'
import { tr, label } from '../tools/catalog.ts'
import { terms } from '../tools/Assessment.tsx'
import { Check, Field, Num } from '../fields.tsx'
import { record } from '../tools/Next.tsx'
import { useBlob } from '../tools/Film.tsx'
import { differences } from '../criteria.ts'
import { amend } from '../tools/log.ts'
import { isModel } from '../book.ts'
import { inspectFile, restore, type Archive } from '../transfer.ts'
import {
  originalRecording,
  evidenceForTask,
  listenRange,
  calendar,
  timeline,
  validDay,
  pendingVideos,
  incomingFile,
} from './lessonFlow.ts'
import { sourceRange } from './assignment.ts'
import { takeLabel } from './UI.tsx'
function Review(p: ToolProps) {
  const { s } = p,
    { c, b, listen, go, add, logs } = context(p)
  const tasks = b.tasks.filter((t) => !!t.submission)
  const questions = (b.entries ?? []).filter((e) => e.tool === 'K04' && e.tag === '?' && e.take)
  const [id, pick] = useState(c.drafts.get('review-task') ?? c.taskId ?? '')
  const [model, select] = useState<string>(),
    [evidence, write] = useState('')
  const [selection, narrow] = useState<Segment>()
  const q = questions.find((x) => x.id === id) ?? (!tasks.length ? questions[0] : undefined)
  const t = q ? undefined : (tasks.find((x) => x.id === id) ?? tasks[0])
  if (!t && !q)
    return (
      <>
        <p>
          {tr(
            '제출한 과제 또는 시간에 남긴 질문을 선택하세요.',
            'Choose a submitted assignment or a timed question.',
            '提出課題または時刻付きの質問を選択。',
          )}
        </p>
        {go('K02')}
        {go('K04')}
      </>
    )
  const root = (q ?? t)!,
    history = t && evidenceForTask(t, c.records)
  const review = logs.find(
    (v) =>
      v.link === root.id &&
      v.tempo === root.tempo &&
      v.range[0] >= root.range[0] &&
      v.range[1] <= root.range[1] &&
      v.range[1] - v.range[0] >= 0.05,
  )
  const scope = selection ?? review?.range ?? root.range
  const adjust = (r: Segment) => {
    p.player.stop()
    narrow(r)
  }
  const thread = (b.entries ?? []).filter((x) => x.tool === 'K04' && x.link === q?.id && x.tag === '↻')
  const get = (id?: string) => c.records.find((x) => x.id === id)
  const first = q ? get(q.take) : history?.first?.record,
    last = q ? get(thread[0]?.take) : history?.last?.record
  const matches = c.records.filter((x) => x.source === root.source && isModel(x))
  const demo = matches.find((v) => v.id === (model ?? review?.data ?? t?.demo))
  const modelDiff = demo && (demo.conditions?.key !== root.key || demo.conditions?.tempo !== root.tempo)
  const diff = first && last ? differences(first, last) : []
  const latest = logs.find(
    (v) =>
      v.link === root.id && v.take === (last ?? first)?.id && v.tag === (history?.last?.receipt ?? q?.id),
  )
  const before = q?.text || history?.rows.find((v) => v.question)?.question || t?.criteria
  const menu: [string, string][] = [
    ...tasks.map((t): [string, string] => [t.id, t.goal]),
    ...questions.map((q): [string, string] => [q.id, '? ' + q.text]),
  ]
  const hear = (v: Summary | undefined, name: string) => {
    const range = v && listenRange(v, scope, root.tempo)
    return (
      <div className="tool-line">
        <b>{name}</b>
        {v && range ? (
          <>
            {listen(v, range, '▶ ' + name + ' · ' + span(range))}
            <small>
              {v.conditions?.key ?? '—'} st · {v.conditions?.tempo ?? '—'}× ·{' '}
              {new Date(v.created).toLocaleString()}
            </small>
          </>
        ) : (
          <small>
            {v
              ? tr('겹치는 소리 없음', 'No overlap', '重なる音なし')
              : tr('아직 없음', 'Not yet', 'まだありません')}
          </small>
        )}
      </div>
    )
  }
  const next = async (n: number) => {
    const entry = add({
      link: root.id,
      text: evidence,
      data: demo?.id ?? '',
      key: root.key,
      tag: history?.last?.receipt ?? q?.id,
      value: n,
      done: n === 0,
      range: scope,
      source: root.source,
      tempo: root.tempo,
      take: (last ?? first)?.id,
    })
    if (!entry) return
    if (q) amend(s, q, { value: n === 0 ? 2 : 1 })
    if (n === 2) {
      if (t) {
        await c.duplicate(t, scope)
        if (c.book.tasks[0]?.parent === t.id) c.assignmentDesk(c.book.tasks[0])
      } else if (last ?? first) {
        await s.recall((last ?? first)!)
        const heard = (last ?? first)!
        if (s.current?.id === heard.id) c.browse('N115', listenRange(heard, scope, root.tempo))
      }
    }
  }
  const src = t && originalRecording(b, t, c.records)
  return (
    <>
      <Choose
        name={tr('질문과 과제', 'Question or task', '質問と課題')}
        value={root.id}
        set={(v) => {
          narrow(undefined)
          pick(v)
          c.drafts.set('review-task', v)
          select(undefined)
          write('')
          p.player.stop()
        }}
        items={menu}
      />
      <strong>「{before}」</strong>
      {t?.excerpt && (
        <small>
          {tr('원곡', 'Original song', '原曲')} {t.excerpt.bar ? '#' + t.excerpt.bar + ' · ' : ''}
          {span(sourceRange(t, scope))}
        </small>
      )}
      {src &&
        t &&
        listen(
          src,
          sourceRange(t, scope),
          '▶ ' + tr('원곡의 이 구간', 'Original recording at this position', '原曲のこの範囲'),
        )}
      <div className="fields">
        <Num
          title={tr('요청 시작 (초)', 'Requested start (s)', '指定開始 (秒)')}
          min={root.range[0]}
          max={scope[1] - 0.05}
          step={0.01}
          value={scope[0]}
          set={(v) => adjust([v, scope[1]])}
        />
        <Num
          title={tr('요청 끝 (초)', 'Requested end (s)', '指定終了 (秒)')}
          min={scope[0] + 0.05}
          max={root.range[1]}
          step={0.01}
          value={scope[1]}
          set={(v) => adjust([scope[0], v])}
        />
      </div>
      {(scope[0] !== root.range[0] || scope[1] !== root.range[1]) && (
        <button onClick={() => adjust(root.range)}>
          {tr('질문 전체 구간', 'Full question range', '質問の全区間')}
        </button>
      )}
      {hear(first, tr('지적 전', 'Before', '指摘前'))}
      {matches.length > 0 && (
        <Choose
          name={tr('교사 시범 선택', 'Select teacher model', '先生の見本を選択')}
          value={demo?.id ?? ''}
          set={(v) => {
            p.player.stop()
            select(v)
          }}
          items={[['', '—'], ...matches.map((t): [string, string] => [t.id, takeLabel(t)])]}
        />
      )}
      {hear(demo, tr('교사 시범', 'Teacher model', '先生の見本'))}
      {hear(
        last?.id === first?.id && history?.rows.length === 1 ? undefined : last,
        tr('최근 재제출', 'Last resubmission', '最新の再提出'),
      )}
      {modelDiff && (
        <small>
          {tr(
            '교사 시범의 조 또는 속도가 다릅니다. 참고로만 들으세요.',
            'The teacher model uses a different key or speed. Listen for reference.',
            '講師の見本はキーまたは速度が異なります。参考用です。',
          )}
        </small>
      )}
      {diff.length > 0 && (
        <small>
          {tr('조건 차이 · 참고 청취', 'Different conditions · listen only', '条件差・参考試聴')} ·{' '}
          {diff.map((x) => tr(terms[x] ?? x, x, x)).join(' / ')}
        </small>
      )}
      {history && (
        <details>
          <summary>
            {tr('제출 이력', 'Submission history', '提出履歴')} · {history.rows.length}
          </summary>
          {history.rows.map((x, i) => (
            <div key={x.receipt}>
              #{i + 1} {x.question}
              {x.record &&
                listenRange(x.record, scope, root.tempo) &&
                listen(x.record, listenRange(x.record, scope, root.tempo), '▶ #' + (i + 1))}
              {t?.replies
                ?.filter((y) => y.receipt === x.receipt)
                .map((y) => (
                  <p key={y.id}>{y.reply}</p>
                ))}
            </div>
          ))}
        </details>
      )}
      {t?.reply && <p>{t.reply}</p>}
      <Field title={tr('이번 판단 근거', 'Evidence for review', '今回の根拠')} value={evidence} set={write} />
      <div className="tools">
        {['해결|Resolved|解決', '더 듣기|Revisit|再確認', '다음 과제|Next task|次の課題'].map((v, i) => (
          <button key={i} aria-pressed={latest?.value === i} onClick={() => void next(i).catch(s.error)}>
            {label(v)}
          </button>
        ))}
      </div>
      {latest && (
        <small>
          ✓ {latest.text} · {span(latest.range)}
        </small>
      )}
      {t && (
        <button onClick={() => c.assignmentDesk(t)}>
          {tr('이 과제에서 답장', 'Reply on assignment', '課題で返信')} →
        </button>
      )}
      {go('N118')}
    </>
  )
}

function Calendar(p: ToolProps) {
  const { s } = p,
    { b, c, go, listen, add } = context(p)
  const [sort, order] = useState('submitted'),
    [chosen, pick] = useState<string[]>([])
  const rows = timeline(b, c.records, sort)
  const due = tr('목표일', 'Due', '目標日'),
    classDay = tr('수업일', 'Lesson date', '授業日')
  const options = rows.flatMap(({ task, lesson }) =>
    [
      { suffix: '-L', date: lesson, txt: classDay },
      { suffix: '-D', date: task.due, txt: due },
    ]
      .filter((v) => validDay(v.date))
      .map((v) => ({ ...v, task: task.id, title: v.txt + ' · ' + task.goal, id: task.id + v.suffix })),
  )
  const selection = options.filter((v) => chosen.includes(v.id))
  if (!rows.length)
    return (
      <>
        {go('N115')}
        {go('K01')}
      </>
    )
  return (
    <>
      <Choose
        name={tr('검토 순서', 'Sort', '確認順')}
        value={sort}
        set={order}
        items={[
          ['submitted', tr('실제 제출순', 'Arrival time', '提出順')],
          ['due', due],
          ['lesson', classDay],
          ['length', tr('짧은 녹음부터', 'Shortest first', '短い順')],
        ]}
      />
      {rows.map(({ task, record, lesson, length, submitted, late, unread }) => {
        const q = evidenceForTask(task, c.records).rows.find((v) => v.question)
        const range = record && listenRange(record, task.range, task.tempo)
        return (
          <div key={task.id} className="tool-line">
            <b>
              {task.goal}　· {seconds(length)}　{task.prior?.length ? '+ ' + task.prior.length : ''}
            </b>
            <small>
              {submitted
                ? new Date(submitted).toLocaleString()
                : tr('미제출', 'Awaiting submission', '未提出')}{' '}
              ·{' '}
              {!validDay(task.due)
                ? tr('목표일 없음', 'No due date', '期限なし')
                : late
                  ? record
                    ? tr('지각 제출', 'Late submission', '遅れて提出')
                    : tr('기한 지남', 'Overdue', '期限経過')
                  : tr('기한 내', 'On time', '期限内')}
              {record &&
                ' · ' +
                  (unread
                    ? tr('미검토', 'Awaiting review', '未確認')
                    : tr('답장 완료', 'Answered', '返信済み'))}
            </small>
            <div className="fields">
              <label>
                {classDay}
                <input
                  type="date"
                  value={lesson}
                  onChange={(e) => {
                    const text = e.target.value
                    pick((previous) => previous.filter((id) => id !== task.id + '-L'))
                    if (!text || validDay(text))
                      add({
                        text,
                        link: task.id,
                        take: undefined,
                        source: task.source,
                        range: task.range,
                        tag: 'lesson',
                      })
                  }}
                />
              </label>
              <label>
                {due}
                <input
                  type="date"
                  value={validDay(task.due) ? task.due : ''}
                  onChange={(e) => {
                    const due = e.target.value
                    pick((previous) => previous.filter((id) => id !== task.id + '-D'))
                    if (!due || validDay(due))
                      c.update({ tasks: b.tasks.map((v) => (v === task ? { ...v, due } : v)) })
                  }}
                />
              </label>
            </div>
            {options
              .filter((o) => o.task === task.id)
              .map((o) => (
                <Check
                  key={o.id}
                  title={'ICS · ' + o.txt + ' ' + o.date}
                  value={chosen.includes(o.id)}
                  set={(v) => pick(v ? [...chosen, o.id] : chosen.filter((i) => i !== o.id))}
                />
              ))}
            {q && <strong>「{q.question}」</strong>}
            <div className="tools">
              {record &&
                range &&
                listen(record, range, '▶ ' + tr('대표본', 'Selected take', '代表録音') + ' · ' + task.goal)}
              {record && (
                <button
                  onClick={() => {
                    c.drafts.set('review-task', task.id)
                    c.browse('N113')
                  }}
                >
                  {tr('첫 질문과 대표본', 'First question and take', '初回の質問と代表録音')} →
                </button>
              )}
              <Command
                symbol="open"
                label={tr('과제 열기', 'Open assignment', '課題を開く')}
                onClick={() => c.assignmentDesk(task)}
              />
            </div>
          </div>
        )
      })}
      <small>
        {tr(
          '고른 날짜와 과제 목표만 달력에 저장합니다.',
          'Only selected dates and task goals in the calendar.',
          '選択した日付と課題目標のみカレンダーに保存。',
        )}
      </small>
      <button
        disabled={!selection.length}
        onClick={() =>
          void saveFile('lessons.ics', new TextEncoder().encode(calendar(selection)), 'text/calendar').catch(
            s.error,
          )
        }
      >
        ↓ ICS · {selection.length}
      </button>
      {go('N122')}
    </>
  )
}
function Merge(p: ToolProps) {
  const { s } = p,
    { c, b, go, add, logs } = context(p)
  const [data, preview] = useState<{ archive: Archive; file: Blob; key: string }>(),
    [busy, wait] = useState(false),
    [err, warn] = useState('')
  const profile = c.profile
  const run = async (task: () => Promise<void>) => {
    if (busy) return
    wait(true)
    warn('')
    try {
      await task()
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e))
    } finally {
      wait(false)
    }
  }
  const open = async (f?: Blob) => {
    preview(undefined)
    if (!f || f.size > 512 * 1024 * 1024) throw Error('512 MB')
    const archive = await inspectFile(f)
    if (!['피드백', '제출'].includes(archive.mode))
      throw Error(
        tr(
          '제출 또는 피드백 파일을 선택하세요.',
          'Choose submission or feedback.',
          '提出またはフィードバックを選択。',
        ),
      )
    const key = Array.from(new Uint8Array(await f.slice(0, 32).arrayBuffer()), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('')
    preview({ archive, file: f, key })
  }
  const file = data?.archive,
    diff = file && incomingFile(b, file)
  const keep = async () => {
    if (!data || !file || logs.some((x) => x.tag === data.key)) return
    const media = crypto.randomUUID()
    await putAsset(profile, media, data.file.slice(0, data.file.size, 'application/octet-stream'))
    if (
      c.profile !== profile ||
      !add({ tag: data.key, media, take: undefined, text: diff?.text ?? '', link: diff?.task })
    )
      await putAsset(profile, media, null)
    else preview(undefined)
  }
  return (
    <>
      <label>
        {tr('새 제출 또는 받은 피드백', 'New submission or feedback', '新しい提出・受信した返答')} · .stv
        <input
          type="file"
          accept=".stv"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void run(() => open(f))
          }}
        />
      </label>
      {file && diff && (
        <>
          <b>
            {diff.local?.goal ?? file.book.tasks[0]?.goal ?? '—'} · {tr('부모 과제', 'Parent task', '親課題')}{' '}
            {(diff.parent ?? diff.task)?.slice(0, 8)}
          </b>
          <small>
            {tr('제출 번호', 'Receipt', '提出番号')} {diff.receipt?.slice(0, 8)} ·{' '}
            {file.response?.type || '—'}
          </small>
          <div className="tool-line">
            <small>
              {diff.local?.parent && <>↳ {diff.local.parent.slice(0, 8)} · </>}
              {tr('기기에 있는 판본', 'Device version', '端末の版')} · v{diff.local?.revision ?? 1} ·{' '}
              {diff.localAt ? new Date(diff.localAt).toLocaleString() : '—'}
            </small>
            <p>{diff.oldText || '—'}</p>
            <small>
              {tr('받은 판본', 'Received', '受信版')} · v
              {file.book.tasks[0]?.revision ?? file.feedback?.revision ?? 1} ·{' '}
              {new Date(diff.at).toLocaleString()}
            </small>
            <strong>{diff.text || '—'}</strong>
          </div>
          <p role="status">
            {diff.unknown
              ? tr(
                  '일치하는 원 과제 또는 제출 번호가 없습니다.',
                  'No matching task or receipt.',
                  '課題または提出番号が一致しません。',
                )
              : diff.duplicate
                ? tr('이미 연결한 제출 또는 답장입니다.', 'Already linked.', '連携済みです。')
                : diff.older
                  ? tr(
                      '구판입니다. 최신 답변을 유지하고 이력에만 추가합니다.',
                      'Older version. Add to history and keep the latest answer.',
                      '旧版です。最新の返信を保ち履歴に追加。',
                    )
                  : tr(
                      '기존 제출과 답변을 보존합니다.',
                      'Earlier submissions and replies are retained.',
                      '以前の提出と返信は保持されます。',
                    )}
          </p>
          {diff.conflict && (
            <b>
              {tr(
                '과제 내용이나 수정판이 다릅니다.',
                'Different task content or revision.',
                '課題または版が異なります。',
              )}
            </b>
          )}
          <div className="tools">
            <button
              disabled={busy || diff.unknown || diff.duplicate}
              onClick={() =>
                void run(async () => {
                  await restore(c, file)
                  preview(undefined)
                })
              }
            >
              {file.feedback
                ? tr('답장 추가', 'Add reply', '返信追加')
                : tr('새 제출 추가', 'Add submission', '提出追加')}
            </button>
            <button disabled={busy || logs.some((e) => e.tag === data?.key)} onClick={() => void run(keep)}>
              {tr('별도 보관', 'Keep separate', '別に保存')}
            </button>
            <button disabled={busy} onClick={() => preview(undefined)}>
              {diff.duplicate
                ? tr('중복 건너뛰기', 'Skip duplicate', '重複をスキップ')
                : tr('건너뛰기', 'Skip', 'スキップ')}
            </button>
          </div>
        </>
      )}
      {err && <p role="alert">{err}</p>}
      {logs
        .filter((v) => v.media)
        .map((v) => (
          <div key={v.id} className="tool-line">
            <b>
              {tr('별도 보관', 'Kept separately', '別に保存')} · {new Date(v.at).toLocaleString()}
            </b>
            {v.text}
            <div className="tools">
              <button
                disabled={busy}
                onClick={() => void run(async () => open(await readAsset<Blob>(profile, v.media!)))}
              >
                {tr('다시 대조', 'Review again', '再比較')}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (amend(s, v)) await putAsset(profile, v.media!, null)
                  })
                }
              >
                {tr('별도 사본 지우기', 'Remove separate copy', '別コピーを削除')}
              </button>
            </div>
          </div>
        ))}
      {go('N118')}
    </>
  )
}

function VideoQuestions(p: ToolProps) {
  const { b, c, go } = context(p)
  const rows = pendingVideos(b, c.records)
  const [choice, select] = useState(c.drafts.get('video-prompt') ?? '')
  const row = rows.find((x) => x.q.id === choice) ?? rows.find((x) => !x.done) ?? rows[0]
  if (!row)
    return (
      <>
        <p>
          {tr(
            '영상 수업에서 질문을 추가하거나 레슨 영상에 시각 표시를 남기세요.',
            'Add a prompt to a video lesson or a timed video note.',
            '動画レッスンに質問か時刻メモを追加。',
          )}
        </p>
        {go('K07')}
        <button onClick={() => c.show('복습')}>{tr('레슨 영상', 'Review video', '動画の確認')}</button>
      </>
    )
  return (
    <>
      <b>
        {tr('오늘 남은 질문', 'Remaining today', '今日の残り')} · {rows.filter((x) => !x.done).length} /{' '}
        {rows.length}
      </b>
      <Choose
        name={tr('영상 질문', 'Video prompt', '動画の質問')}
        items={rows.map(({ q, done }) => [
          q.id,
          (done ? (done.done ? '✓ ' : '◷ ') : '') + seconds(q.value!) + ' · ' + q.text,
        ])}
        value={row.q.id}
        set={(v) => {
          select(v)
          c.drafts.set('video-prompt', v)
        }}
      />
      <VideoStep p={p} key={row.q.id} row={row} />
      {go('K07')}
      {go('K04')}
    </>
  )
}
function VideoStep({ p, row }: { p: ToolProps; row: ReturnType<typeof pendingVideos>[number] }) {
  const { s } = p,
    { c, b, listen, add, song } = context(p)
  const { film, q, trial, done } = row
  const blob = useBlob(c.profile, film.media)
  const video = useRef<HTMLVideoElement>(null)
  const [loop, set] = useState(false),
    [before, lead] = useState(1),
    [after, end] = useState(2)
  const [text, write] = useState('')
  const pos = q.value ?? 0
  const saved = c.records.find((v) => v.id === done?.take)
  const last = c.records.find((v) => v.id === trial?.take)
  const original =
    c.records.find((v) => v.id === q.take) ??
    c.records.find((v) => v.source === q.source && v.conditions?.key === q.key)
  const aligned = song.uid === q.source && s.hasAudio && q.range[1] - q.range[0] >= 0.2
  const scaled: Segment = aligned
    ? [
        clamp((q.range[0] * q.tempo) / c.tempo, 0, s.duration),
        clamp((q.range[1] * q.tempo) / c.tempo, 0, s.duration),
      ]
    : p.r
  const [chosen, select] = useState(last?.id ?? '')
  const choices = c.records.filter(
    (v) =>
      !isModel(v) && (v.id === last?.id || (v.source === q.source && v.created >= q.at && v.id !== q.take)),
  )
  const take = choices.find((v) => v.id === chosen)
  const region = take && (trial?.take === take.id ? trial.range : listenRange(take, q.range, q.tempo))
  useEffect(() => {
    c.drafts.set('video-prompt', q.id)
  }, [q.id])
  const ready = scaled[1] - scaled[0] >= 0.2 && s.hasAudio
  const [adopted, adopt] = useState('')
  useEffect(() => {
    if (p.player.playing) video.current?.pause()
  }, [p.player.playing])
  useEffect(() => {
    p.player.stop()
  }, [q.id])
  const detach = () => {
    p.player.stop()
    c.update({
      entries: (b.entries ?? []).map((e) =>
        e.tool === 'N114' && e.link === q.id && e.tag === 'submitted'
          ? { ...e, tag: 'detached', done: false }
          : e,
      ),
    })
  }
  const replay = () => {
    const v = video.current
    if (!v) return
    if (loop) {
      v.pause()
      set(false)
      return
    }
    p.player.stop()
    v.currentTime = Math.max(0, pos - before)
    set(true)
    void v.play().catch((e) => {
      set(false)
      s.error(e)
    })
  }
  return (
    <>
      <strong>
        {q.text} · {seconds(pos, true)}
      </strong>
      {blob ? (
        <video
          ref={video}
          style={{ maxHeight: '35vh', maxWidth: '100%' }}
          src={blob.url}
          playsInline
          controls
          preload="metadata"
          onPlay={() => p.player.stop()}
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = pos)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget
            if (loop && v.currentTime >= Math.min(pos + after, v.duration - 0.025))
              v.currentTime = Math.max(0, pos - before)
          }}
          onPause={() => set(false)}
        />
      ) : (
        <small>{tr('영상 파일을 확인하세요.', 'Check video file.', '動画を確認。')}</small>
      )}
      <div className="fields">
        <Num
          title={tr('지점 앞 (초)', 'Before mark (s)', '前 (秒)')}
          value={before}
          min={0}
          max={60}
          step={0.1}
          set={lead}
        />
        <Num
          title={tr('지점 뒤 (초)', 'After mark (s)', '後 (秒)')}
          value={after}
          min={0.1}
          max={60}
          step={0.1}
          set={end}
        />
      </div>
      <div className="tools">
        <button disabled={!blob} onClick={replay}>
          {loop ? '■ ' : '▶ '}
          {tr('질문 지점 반복', 'Repeat marked moment', '質問部分を反復')}
        </button>
        {!aligned && original && (
          <button
            onClick={async () => {
              await s.recall(original)
              if (s.current?.id === original.id) c.browse('N114', q.range)
            }}
          >
            {tr('원래 연습 구간 열기', 'Open original passage', '元の練習範囲')}
          </button>
        )}
        {ready && !aligned && !original && (
          <Check
            title={tr(
              '이 질문에 현재 연습 구간 사용',
              'Use current passage for this prompt',
              'この質問に現在の練習範囲を使う',
            )}
            value={adopted === song.uid}
            set={(v) => adopt(v ? (song.uid ?? '') : '')}
          />
        )}
        {ready && (aligned || (!original && adopted === song.uid)) ? (
          <button
            onClick={() => {
              video.current?.pause()
              record(p, { link: q.id, tag: 'practice', text: q.text }, {}, scaled)
            }}
          >
            ● {tr('이 질문 연습 녹음', 'Practice this prompt', 'この質問を録音')} · {span(scaled)}
          </button>
        ) : (
          !original && (
            <button onClick={() => c.requestMaterial('N114', p.r, 'training')}>
              {tr('연습할 소절 고르기', 'Choose practice phrase', '練習フレーズを選ぶ')}
            </button>
          )
        )}
      </div>
      {saved && done && (
        <div className="tool-line">
          <b>
            {done.done
              ? tr('확인 완료', 'Reviewed', '確認済み')
              : tr('확인 대기', 'Awaiting review', '確認待ち')}
          </b>
          <p>{done.text}</p>
          {listen(saved, done.range, '▶ ' + tr('붙인 녹음', 'Attached take', '添付録音'))}
          {b.teacher && !done.done && (
            <button onClick={() => amend(s, done, { done: true })}>
              {tr('이 질문 확인 완료', 'Mark this prompt reviewed', 'この質問を確認済みに')}
            </button>
          )}
          <button onClick={detach}>
            {tr('첨부 해제하고 오늘로', 'Detach and return to today', '添付を外し今日に戻す')}
          </button>
        </div>
      )}
      {(!done || (trial && trial.at > done.at)) && choices.length > 0 && (
        <>
          <Choose
            name={tr('질문에 붙일 녹음', 'Attach a take', '質問に録音を添付')}
            value={chosen}
            items={[['', '—'], ...choices.map((v): [string, string] => [v.id, takeLabel(v)])]}
            set={select}
          />
          {region &&
            listen(take, region, '▶ ' + tr('첨부 전 확인', 'Check before attaching', '添付前に確認'))}
          <Field title={tr('답변 메모', 'Response note', '返信メモ')} value={text} set={write} />
          <button
            disabled={!take || !region}
            onClick={() => {
              p.player.stop()
              video.current?.pause()
              if (take && region)
                add({
                  take: take.id,
                  source: take.source,
                  range: region,
                  key: take.conditions?.key,
                  tempo: take.conditions?.tempo,
                  link: q.id,
                  text,
                  done: false,
                  tag: 'submitted',
                })
            }}
          >
            {tr(
              '이 질문에만 붙이고 확인 대기',
              'Attach to this question for review',
              'この質問だけに添付し確認待ち',
            )}
          </button>
          <small>
            {tr('이 기기에서만 연결됩니다.', 'Local attachment only.', 'この端末でのみ関連付けます。')}
          </small>
        </>
      )}
    </>
  )
}
export default function ReviewTasks(p: ToolProps) {
  if (p.id === 'N114') return <VideoQuestions {...p} />
  if (p.id === 'N118') return <Calendar {...p} />
  if (p.id === 'N122') return <Merge {...p} />
  return <Review {...p} />
}
