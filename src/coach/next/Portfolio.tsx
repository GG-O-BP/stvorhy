import { useState } from 'react'
import { read } from '../../history.ts'
import { wave } from '../../audio/mix.ts'
import { saveFile } from '../../audio/io.ts'
import { excerpt } from '../listening.ts'
import { Check, Field } from '../fields.tsx'
import { isModel } from '../book.ts'
import { tr, label } from '../tools/catalog.ts'
import { context, Choose, span, type ToolProps } from '../tools/shared.tsx'
import { amend, type LogItem } from '../tools/log.ts'
import { takeLabel } from './UI.tsx'
import { exportSelection, portfolioItems } from './evaluations.ts'
import { ExampleRange, useExampleRange } from './ListenPanel.tsx'
import { csv } from './instruments.ts'

const tags: Record<string, string> = {
  first: '처음|First|最初',
  latest: '최근|Latest|最近',
  new: '처음 보는 곡|Unfamiliar song|初見の曲',
  unattempted: '미시도|Not attempted|未挑戦',
}
const title = (v: string) => label(tags[v] ?? tags.unattempted)
type Occurrence = ReturnType<typeof portfolioItems>[number]
function Selection({ p, goal }: { p: ToolProps; goal: LogItem }) {
  const { c, take, add, go } = context(p)
  const records = c.records
    .filter(
      (x) =>
        !isModel(x) && (!x.taskId || c.book.tasks.some((v) => v.id === x.taskId && v.source === x.source)),
    )
    .sort((x, y) => y.created - x.created)
  const [chosen, pick] = useState(take?.id ?? ''),
    [tag, mode] = useState('latest'),
    [text, write] = useState(''),
    [unseen, check] = useState(false)
  const t = records.find((v) => v.id === chosen) ?? records[0]
  const { r, set, valid } = useExampleRange(t, 90, t?.id === take?.id ? p.r : undefined)
  const attempted = tag !== 'unattempted'
  const select = (id: string) => {
    p.player.stop()
    check(false)
    pick(id)
  }
  return (
    <div className="tool-line">
      <Choose
        name={tr('대표 구절의 역할', 'Milestone', '代表箇所の種類')}
        items={Object.keys(tags).map((v) => [v, title(v)])}
        value={tag}
        set={(v) => {
          mode(v)
          select(v === 'first' ? (records.at(-1)?.id ?? '') : (records[0]?.id ?? ''))
        }}
      />
      {attempted &&
        (t && r && set ? (
          <>
            <Choose
              name={tr('학생이 선택한 녹음', 'Student selection', '生徒が選んだ録音')}
              items={records.map((v) => [v.id, takeLabel(v)])}
              value={t.id}
              set={select}
            />
            <ExampleRange p={p} take={t} value={r} set={set} max={90} />
            {tag === 'new' && (
              <Check
                title={tr('이 곡을 처음 보며 부른 녹음입니다', 'Sung at first sight', 'この曲は初見で歌った')}
                value={unseen}
                set={check}
              />
            )}
          </>
        ) : (
          <>
            <small>{tr('먼저 녹음을 저장하세요.', 'Save a take first.', 'まず録音を保存。')}</small>
            {go('JP')}
          </>
        ))}
      <Field title={tr('학생의 선택 이유', 'Student rationale', '選んだ理由')} value={text} set={write} />
      <button
        disabled={attempted && (!valid || !t || (tag === 'new' && !unseen))}
        onClick={() => {
          if (
            add({
              text,
              tag,
              link: goal.id,
              done: false,
              take: attempted ? t.id : undefined,
              data: attempted ? t.taskId : undefined,
              source: attempted ? t.source : undefined,
              range: attempted ? r! : p.r,
              tempo: attempted ? (t.conditions?.tempo ?? 1) : 1,
              key: attempted ? (t.conditions?.key ?? 0) : 0,
            })
          ) {
            write('')
            check(false)
          }
        }}
      >
        + {attempted ? tr('대표 구절로 저장', 'Save example', '代表に追加') : title(tag)}
      </button>
    </div>
  )
}
function Row({
  p,
  row,
  selected,
  change,
}: {
  p: ToolProps
  row: Occurrence
  selected: boolean
  change: (v: boolean) => void
}) {
  const { c, b, add, listen } = context(p)
  const { t, e, teacher, share, unattempted } = row
  const [text, write] = useState('')
  return (
    <div className="tool-line">
      <b>
        {title(e.tag)} {t && ' · ' + span(e.range)}
      </b>
      {e.text && <p>{e.text}</p>}
      {t ? (
        <>
          <small>{takeLabel(t)}</small>
          {listen(t, e.range, '▶ ' + title(e.tag) + ' · ' + span(e.range))}
          {teacher.map((x) => (
            <p key={x.id}>
              {tr('교사 근거', 'Teacher evidence', '先生の根拠')} · {x.text}
            </p>
          ))}
          {b.teacher ? (
            <>
              <Field
                title={tr('이 소절의 근거', 'Evidence for this excerpt', 'この範囲の根拠')}
                value={text}
                set={write}
              />
              <button
                disabled={!text.trim()}
                onClick={() => {
                  if (
                    add({
                      tag: 'evidence',
                      text: text.trim(),
                      take: t.id,
                      range: e.range,
                      link: e.id,
                      source: t.source,
                      tempo: e.tempo,
                      key: e.key,
                    })
                  )
                    write('')
                }}
              >
                + {tr('교사 근거', 'Teacher evidence', '先生の根拠')}
              </button>
            </>
          ) : (
            <Check
              title={tr(
                '이 소절 내보내기에 동의',
                'I consent to exporting this excerpt',
                'この一節の書き出しに同意',
              )}
              value={!!e.done}
              set={(done) => {
                amend(p.s, e, { done })
                change(false)
              }}
            />
          )}
          {share && (
            <Check
              title={tr('이번 파일에 포함', 'Include this time', '今回含める')}
              value={selected}
              set={change}
            />
          )}
        </>
      ) : (
        <small>
          {unattempted
            ? tr('아직 시도하지 않음 · 평가 없음', 'Unattempted · no result', '未挑戦・評価なし')
            : tr(
                '과제 또는 녹음이 없어 내보낼 수 없습니다.',
                'Assignment or take unavailable. Excluded.',
                '課題か録音が見つからないため除外。',
              )}
        </small>
      )}
      {!b.teacher && (
        <button
          onClick={() => {
            p.player.stop()
            if (
              c.update({
                entries: c.book.entries?.filter(
                  (x) => x.id !== e.id && !(x.tool === 'N121' && x.link === e.id),
                ),
              })
            )
              change(false)
          }}
        >
          {tr('목록에서 빼기', 'Remove from collection', '一覧から外す')}
        </button>
      )}
    </div>
  )
}
function Collection({ p, goal }: { p: ToolProps; goal: LogItem }) {
  const { s } = p,
    { c, b } = context(p)
  const [chosen, pick] = useState<string[]>([]),
    [notes, include] = useState(false),
    [busy, wait] = useState(false)
  const rows = portfolioItems(goal.id, b, c.records)
  const selected = exportSelection(goal.id, b, c.records, chosen)
  const save = async () => {
    const profile = c.profile
    const list = () => exportSelection(goal.id, c.book, c.records, chosen)
    const unchanged = () =>
      profile === c.profile &&
      JSON.stringify(list().map((x) => [x.e, x.teacher])) ===
        JSON.stringify(selected.map((x) => [x.e, x.teacher]))
    if (!selected.length || !unchanged()) return
    wait(true)
    try {
      const { zipSync } = await import('fflate')
      const files: Record<string, Uint8Array> = {}
      const report: unknown[][] = [
        [
          'file',
          'technique',
          'goal',
          'role',
          'start',
          'end',
          'key',
          'tempo',
          ...(notes ? ['student', 'teacher'] : []),
        ],
      ]
      for (const [i, x] of selected.entries()) {
        const t = x.t!,
          e = x.e
        if (!unchanged()) return
        const song = await read(t.id)
        const data = song?.student && (!t.source || t.source === song.uid) && excerpt(song.student, e.range)
        if (!data || !unchanged())
          throw Error(
            tr(
              '녹음 또는 동의를 다시 확인하세요.',
              'Recheck the recording or consent.',
              '録音と同意を再確認。',
            ),
          )
        const name = 'take-' + (i + 1) + '.wav'
        files[name] = wave(data)
        report.push([
          name,
          goal.author,
          goal.text,
          title(e.tag),
          ...e.range,
          e.key,
          e.tempo,
          ...(notes ? [e.text, x.teacher.map((y) => y.text).join(' / ')] : []),
        ])
      }
      files['portfolio.csv'] = new TextEncoder().encode(csv(report))
      if (unchanged()) await saveFile('portfolio.zip', zipSync(files, { level: 0 }), 'application/zip')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      {!b.teacher ? (
        <Selection p={p} goal={goal} />
      ) : (
        <small>
          {tr(
            '학생이 선택한 구절에만 교사 근거를 덧붙입니다.',
            'Add evidence to student selections.',
            '生徒の選択箇所に根拠を追加。',
          )}
        </small>
      )}
      {rows.map((x) => (
        <Row
          p={p}
          key={x.e.id}
          row={x}
          selected={chosen.includes(x.e.id)}
          change={(v) => pick(v ? [...chosen, x.e.id] : chosen.filter((id) => id !== x.e.id))}
        />
      ))}
      <small>
        {tr(
          '동의 후 고른 구절의 보컬 WAV와 기법·목표·시각·키·속도 표만 저장합니다.',
          'Only selected, permitted vocal clips and a table of technique, goal, range, key and tempo.',
          '同意のある選択範囲の歌声と技法・目標・時刻・キー・速度の表のみ。',
        )}
      </small>
      <Check
        title={tr(
          '학생의 선택 이유와 교사 근거도 포함',
          'Include student and teacher notes',
          '生徒の理由と先生の根拠も含む',
        )}
        value={notes}
        set={include}
      />
      <button disabled={busy || !selected.length} onClick={() => void save().catch(s.error)}>
        ↓ portfolio.zip · {selected.length}
      </button>
    </>
  )
}
export default function Portfolio(p: ToolProps) {
  const { b, logs, go, add, c } = context(p)
  const goals = logs.filter((e) => e.tag === 'goal')
  const [id, select] = useState(''),
    [goal, write] = useState(''),
    [tech, edit] = useState('')
  const current = goals.find((v) => v.id === id) ?? goals[0]
  return (
    <>
      {current && (
        <Choose
          name={tr('기법과 학기 목표', 'Technique and term goal', '技法と学期目標')}
          value={current.id}
          items={goals.map((e) => [e.id, e.author + ' · ' + e.text])}
          set={(v) => {
            p.player.stop()
            select(v)
          }}
        />
      )}
      <details key={'editor-' + current?.id} open={!current}>
        <summary>{tr('목표 추가', 'Add a goal', '目標を追加')}</summary>
        {b.tasks.map((t) => (
          <button key={t.id} onClick={() => write(t.goal)}>
            {t.goal}
          </button>
        ))}
        <Field title={tr('기법', 'Technique', '技法')} value={tech} set={edit} />
        <Field title={tr('학기 목표', 'Term goal', '学期目標')} value={goal} set={write} />
        <button
          disabled={!goal.trim() || !tech.trim()}
          onClick={() => {
            const row = add({
              tag: 'goal',
              author: tech.trim(),
              text: goal.trim(),
              take: undefined,
              source: undefined,
            })
            if (row) {
              select(row.id)
              edit('')
              write('')
            }
          }}
        >
          + {tr('이 목표로 모으기', 'Start collection', 'この目標で集める')}
        </button>
      </details>
      {current && <Collection key={current.id} p={p} goal={current} />}
      {b.teacher && (
        <button onClick={() => c.show('레슨')}>
          {tr('레슨에서 학생 보기로', 'Student view in lessons', 'レッスンで生徒表示へ')}
        </button>
      )}
      <div className="tools">
        {go('B03')}
        {go('K03')}
        {go('K02')}
      </div>
    </>
  )
}
