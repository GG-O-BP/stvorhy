import { useEffect, useState, useMemo } from 'react'
import { listenRange } from '../next/lessonFlow.ts'
import { lessonCut } from '../next/assignment.ts'
import { deliver } from '../next/distribute.ts'
import { observerKey } from '../next/evaluations.ts'
import type { Material } from '../book.ts'
import { readAsset } from '../../history.ts'
import { Check, Field, Num } from '../fields.tsx'
import { setReply, receiptOf } from '../submissions.ts'
import { context, History, Choose, span, type ToolProps } from './shared.tsx'
import { label, tr } from './catalog.ts'
import { item, amend } from './log.ts'
import { lessonBars, classBars, stateOf, individualTask, type Pupil } from './teaching.ts'
import { Privacy } from './Privacy.tsx'
import { VideoLesson } from './VideoLesson.tsx'
export function Assign(p: ToolProps) {
  const { s, r } = p,
    { c, b, song, listen, guide } = context(p)
  const empty = (i: number): Pupil => ({ alias: '#' + i, part: b.part, criteria: '', key: c.key })
  const [students, set] = useState([empty(1)]),
    [goal, write] = useState(''),
    [busy, wait] = useState(false),
    [ready, confirm] = useState(false)
  const [cut, scope] = useState(true),
    [opts, include] = useState({
      lyrics: true,
      score: !!song.sheet,
      bed: !!song.backing,
      count: c.setting.count,
    })
  const part = useMemo(() => {
    if (!cut) return
    try {
      return lessonCut(song, { ...c.setting, range: r }, opts, crypto.randomUUID())
    } catch {
      return
    }
  }, [song, r[0], r[1], cut, opts, s.offset, c.tempo, c.key, c.backingKey, s.prefs.bpm])
  useEffect(() => confirm(false), [part, cut, song, r[0], r[1]])
  const patch = (i: number, data: Partial<Pupil>) => {
    set(students.map((v, j) => (i === j ? { ...v, ...data } : v)))
    confirm(false)
  }
  const send = async () => {
    const profile = c.profile,
      group = crypto.randomUUID()
    if ((cut && !part) || !ready) return
    const out = part?.song ?? song
    const copies = students.map((v) => ({
      ...individualTask(part?.setting ?? { ...c.setting, range: r }, v, goal, group),
      excerpt: part?.excerpt,
    }))
    const entries = copies.map((t, i) =>
      item(s, 'K01', r, {
        link: t.id,
        text: students[i].alias.trim(),
        tag: group,
        take: undefined,
        done: false,
        data: part ? JSON.stringify({ original: s.current?.id }) : undefined,
      }),
    )
    wait(true)
    try {
      if (await deliver(c, copies, out, entries, () => profile === c.profile && s.song === song))
        confirm(false)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      {p.id === 'K01' && (
        <Check
          title={tr('선택한 한 소절만 포함', 'Include selected phrase only', '選択したフレーズのみ')}
          value={cut}
          set={(v) => {
            scope(v)
            confirm(false)
          }}
        />
      )}
      {cut && (
        <>
          <p>
            {tr(
              '원곡과 따로 저장합니다. 준비 박은 재생할 때 만들고 앞뒤 원음·영상·개인 기록은 제외합니다.',
              'Saves a separate excerpt. Count-in is generated on playback. Excludes surrounding audio, video and private notes.',
              '抜粋を別保存。予備拍は再生時に生成し、前後の音・映像・個人記録は除外。',
            )}
          </p>
          <Num
            title={tr('준비 박', 'Count-in', '予備拍')}
            min={0}
            max={8}
            value={opts.count}
            set={(count) => include({ ...opts, count })}
          />
          {song.backing && (
            <Check
              title={tr('반주 발췌', 'Backing excerpt', '伴奏抜粋')}
              value={opts.bed}
              set={(bed) => include({ ...opts, bed })}
            />
          )}
          {song.lyrics && (
            <Check
              title={tr('구간 가사와 읽기', 'Selected lyrics and reading', '範囲内の歌詞と読み')}
              value={opts.lyrics}
              set={(lyrics) => include({ ...opts, lyrics })}
            />
          )}
          {song.sheet && (
            <Check
              title={tr('구간 음표', 'Selected notation', '範囲内の音符')}
              value={opts.score}
              set={(score) => include({ ...opts, score })}
            />
          )}
        </>
      )}
      <Field
        title={tr('공통 목표', 'Goal', '共通目標')}
        value={goal}
        set={(v) => {
          write(v)
          confirm(false)
        }}
      />
      {students.map((v, i) => (
        <div className="tool-line" key={i}>
          <b>assignment-{i + 1}.stv</b>
          <div className="fields">
            <Field
              title={tr('내 기기용 가명', 'Local alias', '端末内の仮名')}
              value={v.alias}
              set={(alias) => patch(i, { alias })}
            />
            <Num
              title={tr('키', 'Key', 'キー')}
              value={v.key}
              set={(key) => patch(i, { key })}
              min={Math.max(-12, c.key - 12)}
              max={Math.min(12, c.key + 12)}
            />
            <Field title={tr('성부', 'Part', '声部')} value={v.part} set={(part) => patch(i, { part })} />
            <Field
              title={tr('기준', 'Criteria', '基準')}
              value={v.criteria}
              set={(criteria) => patch(i, { criteria })}
            />
          </div>
          <button
            disabled={students.length === 1}
            onClick={() => {
              set(students.filter((_, j) => j !== i))
              confirm(false)
            }}
          >
            −
          </button>
        </div>
      ))}
      <button
        onClick={() => {
          set([...students, empty(students.length + 1)])
          confirm(false)
        }}
      >
        + {tr('학생', 'Student', '生徒')}
      </button>
      {new Set(students.map((v) => observerKey(v.alias))).size !== students.length && (
        <small>
          {tr(
            '학생마다 다른 가명을 적어 주세요.',
            'Choose a unique alias for each student.',
            '生徒ごとに別の仮名を入力。',
          )}
        </small>
      )}
      {cut ? (
        part ? (
          <div className="tool-line">
            <b>{tr('파일에 들어갈 내용', 'File contents', '収録内容')}</b>
            <strong>
              {part.excerpt.bar ? '#' + part.excerpt.bar + ' · ' : ''}
              {span(r)} → {span(part.setting.range)}
            </strong>
            <div className="tools">
              {listen(part.song.guide, part.setting.range, '▶ ' + tr('가이드', 'Guide', 'ガイド'))}
              {listen(part.song.backing, part.setting.range, '▶ ' + tr('반주', 'Backing', '伴奏'))}
            </div>
            <small>
              {tr('가사', 'Lyrics', '歌詞')} ·{' '}
              {part.song.lyrics?.cues.map((x) => x.original || x.text).join(' ') || '—'}
            </small>
            <small>
              ♪ {part.song.sheet?.parts.reduce((n, x) => n + x.notes.length, 0) ?? 0} ·{' '}
              {tr(
                '학생별 목표·기준·키 · 파일을 각각 따로 전달하세요.',
                'Individual goal, criteria and key. Give each student only their own file.',
                '個別目標・基準・キー。一人ずつ配布してください。',
              )}
            </small>
          </div>
        ) : (
          <small>
            {tr(
              '가이드가 있는 구간을 선택하세요.',
              'Select a passage with a guide.',
              'ガイドのある範囲を選択。',
            )}
          </small>
        )
      ) : (
        <>
          <p>
            {song.name} · {span(r)} ·{' '}
            {tr(
              '곡 전체의 가이드·반주·가사·악보와 해당 학생의 과제 설정을 포함합니다. 각 파일만 따로 전달하세요.',
              'Full guide, backing, lyrics, score and individual settings. Distribute each file separately.',
              '曲全体のガイド・伴奏・歌詞・楽譜と個別設定。各ファイルを別々に渡します。',
            )}
          </p>
          {listen(guide, [0, s.duration])}
        </>
      )}

      <Check
        title={tr('포함 자료 확인', 'I checked the contents', '内容を確認')}
        value={ready}
        set={confirm}
      />
      <button
        disabled={
          !ready ||
          (cut && !part) ||
          !goal ||
          busy ||
          !song.uid ||
          !guide ||
          students.some((v) => !v.alias.trim() || !v.criteria.trim()) ||
          new Set(students.map((v) => observerKey(v.alias))).size !== students.length
        }
        onClick={() => void send().catch(s.error)}
      >
        {busy ? '…' : 'ZIP ↓'}
      </button>
    </>
  )
}
function Inbox(p: ToolProps) {
  const { c, b, listen } = context(p)
  const [selection, select] = useState(c.drafts.get('group-id') ?? ''),
    [reply, write] = useState(''),
    [target, answer] = useState('')
  const classes = Array.from(new Set(b.tasks.map((t) => t.origin ?? t.id)))
  const group = classes.includes(selection) ? selection : classes[0]
  const rows = b.tasks.filter((t) => (t.origin ?? t.id) === group)
  const by = (k: string) => b.entries?.find((e) => e.tool === 'K01' && e.link === k)
  const head = rows[0]
  const [windows, mark] = useState<{
    id: string
    bars: ReturnType<typeof lessonBars>
    guide?: Material['song']['guide']
  }>()
  useEffect(() => {
    if (!head || !b.teacher || p.id !== 'K08') return
    let active = true
    void readAsset<Material>(c.profile, head.id)
      .then((m) => {
        if (active)
          mark({ id: head.id, bars: lessonBars(m?.song, head.range, head.tempo), guide: m?.song?.guide })
      })
      .catch(p.s.error)
    return () => {
      active = false
    }
  }, [head?.id, head?.tempo, head?.range[0], head?.range[1], b.teacher, p.id, c.profile])
  const { stats, input } = useMemo(() => {
    const participation = rows.map((t) => ({
      task: t,
      takes: c.records,
      id: observerKey(by(t.id)?.text ?? t.id),
      consent: !!by(t.id)?.done,
    }))
    const people = new Set(
      participation.filter((v) => v.consent && v.takes.some((t) => t.taskId === v.task.id)).map((v) => v.id),
    )
    const inputs = new Set(
      participation
        .filter(
          (v) =>
            v.consent &&
            v.takes.some((t) => t.taskId === v.task.id && t.observation?.assessment?.reason === 'input'),
        )
        .map((v) => v.id),
    )
    return {
      stats: head && windows?.id === head.id ? classBars(participation, head.range, windows.bars) : [],
      input: people.size >= 5 ? inputs.size : 0,
    }
  }, [head, windows, p.s.records, b.entries, b.tasks])
  if (!b.teacher)
    return (
      <p>
        {tr(
          '레슨에서 강사 모드를 선택하세요.',
          'Enable teacher mode in Lessons.',
          '授業で講師モードを選択。',
        )}
      </p>
    )
  if (!classes.length) return context(p).go('K01')
  return (
    <>
      <Choose
        name={tr('과제', 'Task', '課題')}
        value={group}
        items={classes.map((v, i) => [
          v,
          i + 1 + ' · ' + b.tasks.find((t) => (t.origin ?? t.id) === v)?.goal,
        ])}
        set={(id) => {
          c.drafts.set('group-id', id)
          select(id)
        }}
      />
      {p.id === 'K08' ? (
        <>
          <p>
            {tr(
              '동의를 받은 학생만 선택하세요. 참여자가 5명 미만인 마디는 숨깁니다.',
              'Only include students who consented. Bars with fewer than five participants are hidden.',
              '同意のある生徒のみ。5人未満の小節は非表示。',
            )}
          </p>
          {rows.map((t) => {
            const e = by(t.id)
            return (
              e && (
                <Check key={t.id} title={e.text} value={!!e.done} set={(done) => amend(p.s, e, { done })} />
              )
            )
          })}
          <button
            onClick={() => {
              c.drafts.set('group-id', group)
              c.browse('N119')
            }}
          >
            {tr('공통 구간에서 보충 과제 만들기', 'Make a group follow-up', '共通範囲の補習を作成')} →
          </button>
          {!!input && (
            <div className="tool-callout">
              {tr('녹음 전체 입력 보류 · 장비 점검', 'Whole take input hold · check setup', '入力機器を確認')}{' '}
              · {input} {context(p).go('L01')}
            </div>
          )}
          {stats.length > 0 && stats.every((z) => !z.difficulty) && (
            <p>
              {tr(
                '특정 구간에서 반복된 어려움이 없습니다.',
                'No local difficulties observed.',
                '区間ごとの課題はありません。',
              )}
            </p>
          )}
          {stats
            .filter((q) => q.difficulty > 0)
            .map((q) => (
              <div key={q.bar} className="tool-line">
                <b>
                  {q.timed ? tr('마디', 'Bar', '小節') + ' ' + q.bar + ' · ' : ''}
                  {span(q.range)}
                </b>{' '}
                n={q.students}
                <span>
                  {tr('음정', 'Pitch', '音程')} {q.pitch} · {tr('박자', 'Time', '拍')} {q.rhythm} ·{' '}
                  {tr('재시도', 'Retry', '再挑戦')} {q.tries} · {tr('보류', 'Held', '保留')} {q.held}
                </span>
                {windows?.id === head.id && listen(windows.guide, q.range, '▶ ' + span(q.range))}
                <button
                  onClick={async () => {
                    p.player.stop()
                    await c.openTask(head)
                    if (c.taskId === head.id) {
                      p.s.setLoop(q.range, true)
                    }
                  }}
                >
                  {tr('이 구간 열기', 'Open range', '区間を開く')}
                </button>
              </div>
            ))}
        </>
      ) : (
        rows.map((t) => {
          const entries = [
            ...(t.prior ?? []),
            ...(t.submission ? [{ receipt: receiptOf(t)!, take: t.submission, question: t.question }] : []),
          ]
          return (
            <div className="tool-line" key={t.id}>
              <strong>
                {by(t.id)?.text ?? t.part} ·{' '}
                {label(
                  [
                    '미제출|Missing|未提出',
                    '확인 전|Unread|未確認',
                    '재제출|Resent|再提出',
                    '답변 완료|Answered|回答済み',
                  ][stateOf(t)],
                )}
              </strong>
              {entries.length > 0 && (
                <button
                  onClick={() => {
                    c.drafts.set('review-task', t.id)
                    c.browse('N113')
                  }}
                >
                  {tr('요청 구간 전후 듣기', 'Listen before and after', '指定区間の前後を聞く')} →
                </button>
              )}
              {entries.map((x) => (
                <div key={x.receipt}>
                  {listen(
                    c.records.find((v) => v.id === x.take),
                    t.range,
                    '▶ ' + x.receipt.slice(0, 6),
                  )}{' '}
                  {x.question}
                  {t.replies
                    ?.filter((e) => e.receipt === x.receipt)
                    .map((e) => (
                      <p key={e.id}>{e.reply}</p>
                    ))}
                  {x.receipt === receiptOf(t) && t.reply && <p>{t.reply}</p>}
                  <button
                    onClick={() => {
                      answer(x.receipt)
                      write('')
                    }}
                  >
                    {tr('답변', 'Reply', '返答')}
                  </button>
                  {target === x.receipt && (
                    <>
                      <Field title={tr('의견', 'Feedback', 'コメント')} value={reply} set={write} />
                      <button
                        disabled={!reply.trim()}
                        onClick={() => {
                          const next =
                            x.receipt === receiptOf(t)
                              ? setReply(t, reply)
                              : {
                                  ...t,
                                  replies: [
                                    ...(t.replies ?? []),
                                    { receipt: x.receipt, reply, at: Date.now(), id: crypto.randomUUID() },
                                  ],
                                }
                          c.update({ tasks: b.tasks.map((k) => (k.id === t.id ? next : k)) })
                          answer('')
                        }}
                      >
                        ✓
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )
        })
      )}
    </>
  )
}
function QuestionReply({ p, question }: { p: ToolProps; question: string }) {
  const { c, add } = context(p)
  const key = 'K04-reply/' + question
  const [text, set] = useState(c.drafts.get(key) ?? '')
  const change = (v: string) => {
    if (v) c.drafts.set(key, v)
    else c.drafts.delete(key)
    set(v)
  }
  return (
    <>
      <Field title={tr('답변', 'Answer', '回答')} value={text} set={change} />
      <button
        disabled={!text.trim()}
        onClick={() => {
          if (add({ tag: '✎', text: text.trim(), link: question, take: undefined })) change('')
        }}
      >
        {tr('답변 남기기', 'Save answer', '回答を残す')}
      </button>
    </>
  )
}
export function Teaching(p: ToolProps) {
  const { id, s } = p,
    { c, b, take, listen, add, logs, go } = context(p)
  const key = id === 'K04' ? c.questionKey(p.r) : ''
  const [taskId, select] = useState(c.taskId ?? ''),
    [goal, changeGoal] = useState(c.drafts.get(key) ?? ''),
    [criteria, write] = useState(''),
    [comment, note] = useState(''),
    [grade, rate] = useState(3),
    [example, pick] = useState(''),
    [role, change] = useState(false)
  const set = (text: string) => {
    if (id === 'K04') {
      if (text) c.drafts.set(key, text)
      else c.drafts.delete(key)
    }
    changeGoal(text)
  }
  if (id === 'K05' || id === 'K06') return <Privacy {...p} />
  if (id === 'K07') return <VideoLesson {...p} />
  if (id === 'K01') return <Assign {...p} />
  if (id === 'K02' || id === 'K08') return <Inbox {...p} />
  if (id === 'K03') {
    const task = b.tasks.find((v) => v.id === taskId) ?? b.tasks[0]
    if (!task) return go('K01')
    return (
      <>
        <Choose
          name={tr('과제', 'Task', '課題')}
          value={task.id}
          set={select}
          items={b.tasks.map((v) => [v.id, v.goal])}
        />
        {b.teacher && (
          <>
            <Field title={tr('항목과 목적', 'Item and purpose', '項目と目的')} value={goal} set={set} />
            <Field title={tr('평가 기준', 'Rubric criterion', '評価基準')} value={criteria} set={write} />
            <Choose
              name={tr('시범', 'Demo', '見本')}
              value={example}
              set={pick}
              items={[
                ['', '—'],
                ...c.records
                  .filter((t) => t.role === '강사 시범' && t.source === task.source)
                  .map(
                    (v) => [v.id, v.title + ' ' + new Date(v.created).toLocaleString()] as [string, string],
                  ),
              ]}
            />
            <button
              disabled={!goal.trim() || !criteria.trim()}
              onClick={() => {
                c.update({
                  tasks: b.tasks.map((t) =>
                    t === task ? { ...t, rubric: [...(t.rubric ?? []), { goal, criteria, example }] } : t,
                  ),
                })
                set('')
                write('')
              }}
            >
              +
            </button>
            <Check title={tr('학생 자기평가', 'Student self-rating', '自己評価')} value={role} set={change} />
          </>
        )}
        <Num title={tr('평가', 'Rating', '評価')} min={1} max={5} value={grade} set={rate} />
        <Field title={tr('판단 근거', 'Evidence', '根拠')} value={comment} set={note} />
        {(task.rubric ?? [{ goal: task.goal, criteria: task.criteria, example: task.demo }]).map((x, i) => (
          <div className="tool-line" key={i}>
            <b>{x.goal}</b>
            {x.criteria}
            {listen(
              c.records.find((n) => n.id === x.example),
              task.range,
            )}
            <button
              disabled={!take || !comment}
              onClick={() =>
                add({
                  text: x.goal + ' · ' + x.criteria + ' · ' + comment,
                  link: task.id,
                  author: b.teacher && !role ? 'teacher' : 'self',
                  tag: b.teacher && !role ? 'T' : 'S',
                  value: grade,
                  data: JSON.stringify(x),
                })
              }
            >
              ✓ {grade}
            </button>
            {b.teacher && task.rubric && (
              <button
                onClick={() =>
                  c.update({
                    tasks: b.tasks.map((t) =>
                      t === task ? { ...t, rubric: t.rubric?.filter((_, j) => i !== j) } : t,
                    ),
                  })
                }
              >
                −
              </button>
            )}
          </div>
        ))}
        <History p={p} rows={logs.filter((e) => e.link === task.id)} />
      </>
    )
  }
  const questionRange = take && listenRange(take, p.r, c.tempo)
  const states = ['새 의견|New|新規', '재시도 요청|Retry|再試行', '확인 완료|Resolved|確認済み']
  return (
    <>
      <button onClick={() => c.requestMaterial(id, p.r, 'records', goal)}>
        {take
          ? tr('질문할 녹음 바꾸기', 'Change recording for this question', '質問する録音を変更')
          : tr('질문할 녹음 열기', 'Choose a take to ask about', '質問する録音を選ぶ')}
      </button>
      {questionRange &&
        s.song.student &&
        listen(s.song.student, questionRange, tr('▶ 질문 구간 듣기', '▶ Hear passage', '▶ 質問区間を聴く'))}
      {take && !questionRange && (
        <small role="status">
          {tr(
            '이 구간에 녹음이 없습니다. 구간이나 녹음을 바꾸세요.',
            'No recorded audio here. Change range or take.',
            'この区間に録音がありません。区間か録音を変更してください。',
          )}
        </small>
      )}
      <Field title={tr('시간에 남길 질문', 'Timed question', '時刻の質問')} value={goal} set={set} />
      <button
        className="primary"
        disabled={!questionRange || !goal.trim()}
        onClick={(e) => {
          if (!questionRange || !add({ tag: '?', range: questionRange, text: goal.trim(), value: 0 })) return
          // Clearing the field disables the save button. Retain a useful keyboard
          // destination without navigating away from the newly saved question.
          if (!e.detail && c.phraseReturn) {
            const back = e.currentTarget
              .closest('.tool-detail')
              ?.querySelector<HTMLButtonElement>('button[data-related="JP"]')
            back?.focus()
            back?.scrollIntoView({ block: 'center' })
          }
          set('')
        }}
      >
        {tr('이 구간에 질문 남기기', 'Save question here', 'この区間に質問を残す')}
      </button>
      <small>
        {tr(
          '이 기기에만 저장됩니다. 강사에게 자동 전송되지 않습니다.',
          'Saved on this device only. No automatic delivery.',
          '端末内にのみ保存します。講師には自動送信されません。',
        )}
      </small>
      {b.comments
        .filter((e) => e.take === take?.id && !logs.some((x) => x.link === e.id))
        .map((v) => (
          <button
            key={v.id}
            onClick={() => add({ range: v.range, link: v.id, text: v.text, tag: '?', value: 0 })}
          >
            + {v.text}
          </button>
        ))}
      {logs
        .filter((e) => e.tag === '?')
        .map((e) => {
          const retry =
            take && e.take !== take.id && !!e.source && take.source === e.source
              ? listenRange(take, e.range, e.tempo)
              : undefined
          return (
            <div className="tool-line" data-question={e.id} key={e.id}>
              <b>
                {e.text} · {span(e.range)}
              </b>
              {listen(
                c.records.find((n) => n.id === e.take),
                e.range,
              )}
              <div className="tools">
                {states.map((v, i) => (
                  <button key={i} aria-pressed={e.value === i} onClick={() => amend(s, e, { value: i })}>
                    {label(v)}
                  </button>
                ))}
              </div>
              <button
                onClick={() => {
                  c.drafts.set('review-task', e.id)
                  c.browse('N113')
                }}
              >
                {tr('같은 구간 비교', 'Compare same passage', '同区間を比較')} →
              </button>
              <QuestionReply p={p} question={e.id} />
              <button
                disabled={!retry || logs.some((x) => x.tag === '↻' && x.link === e.id && x.take === take?.id)}
                onClick={() => retry && add({ tag: '↻', link: e.id, range: retry })}
              >
                {tr(
                  '현재 녹음을 재시도로 연결',
                  'Link current take as retry',
                  '今の録音を再挑戦として紐付ける',
                )}
              </button>
              <History p={p} rows={logs.filter((x) => x.link === e.id)} />
            </div>
          )
        })}
    </>
  )
}
