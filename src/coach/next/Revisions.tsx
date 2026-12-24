import { Command } from '../../Command.tsx'
import { useState, useEffect, useMemo, useRef } from 'react'
import { clamp, noteName } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import { context, Choose, type ToolProps } from '../tools/shared.tsx'
import { tr, label } from '../tools/catalog.ts'
import { barPositions, type Sheet } from '../score.ts'
import { Field, Check } from '../fields.tsx'
import { SheetInput } from './Align.tsx'
import {
  latestEdits,
  barOf,
  shapeKey,
  unpackPart,
  annotatedPart,
  localVersion,
  type Change,
  type Revision,
} from './revisions.ts'
const labels = {
  mark: '악보 표시|Mark|記号',
  breath: '숨표|Breath|ブレス',
  lyric: '가사|Lyric|歌詞',
  reading: '발음|Pronunciation|発音',
}
const line = (s: Sheet, x: Revision) =>
  s.parts[x.part].name +
  ' · #' +
  (x.bar + 1) +
  ' · ' +
  noteName(s.parts[x.part].notes[x.index].note) +
  ' · ' +
  label(labels[x.field]) +
  ' · v' +
  x.rev +
  ' · ' +
  x.value
function Edition({ p, sheet }: { p: ToolProps; sheet: Sheet }) {
  const { c, logs, add } = context(p)
  const [part, select] = useState(sheet.selected),
    [idx, pick] = useState(0)
  const [teacher, role] = useState(false),
    [agree, permit] = useState(false)
  const [field, choose] = useState<Change>('mark'),
    [text, edit] = useState('')
  const [score, hash] = useState(''),
    [incoming, read] = useState<Revision>(),
    [error, fail] = useState(false)
  const fileId = useRef(0)
  const edges = useMemo(() => barPositions(sheet), [sheet])
  useEffect(() => {
    let live = true
    void shapeKey(sheet)
      .then((key) => {
        if (live) hash(key)
      })
      .catch(p.s.error)
    return () => {
      live = false
    }
  }, [sheet])
  const history = useMemo(
    () =>
      logs.flatMap((e) => {
        if (e.author !== 'personal' && e.author !== 'received' && e.author !== 'conductor') return []
        const data = unpackPart(e.data, sheet, score)
        return data ? [{ ...data, personal: e.author === 'personal', local: e.author === 'conductor' }] : []
      }),
    [logs, sheet, score],
  )
  const notes = sheet.parts[part].notes
  const bar = barOf(edges, notes[idx].start)
  const revision: Revision = {
    format: 'part/1',
    id: '',
    part,
    bar,
    score,
    index: idx,
    field,
    value: text.trim(),
    rev: 1,
  }
  const store = (data: Revision, author: string) => {
    if (history.some((x) => x.id === data.id)) return false
    return !!add({
      data: JSON.stringify(data),
      tag: sheet.parts[data.part].name,
      text: data.value,
      take: undefined,
      author,
    })
  }
  const past = localVersion(
    revision,
    history.filter((x) => x.personal !== teacher),
  )
  const previous = incoming
    ? localVersion(
        incoming,
        history.filter((x) => !x.personal),
      )
    : []
  const changes = history.filter((x) => x.part === part && !x.personal)
  const latest = latestEdits(changes)
  const write = () => {
    if (!revision.value || !score) return
    if (
      store(
        { ...revision, id: crypto.randomUUID(), rev: (past[0]?.rev ?? 0) + 1 },
        teacher ? 'conductor' : 'personal',
      )
    ) {
      permit(false)
      edit('')
    }
  }
  const send = (x: Revision) => {
    const only = unpackPart(JSON.stringify(x), sheet, score)
    if (only && agree && history.some((v) => v.local && v.id === x.id)) {
      permit(false)
      void saveFile(
        'part-' +
          (part + 1) +
          '-' +
          (x.bar + 1) +
          '-n' +
          (x.index + 1) +
          '-' +
          x.field +
          '-v' +
          x.rev +
          '.json',
        new TextEncoder().encode(JSON.stringify(only)),
        'application/json',
      ).catch(p.s.error)
    }
  }
  const preview = (v?: Revision) => {
    const changes = v ? [...latest.filter((x) => x.index !== v.index || x.field !== v.field), v] : latest
    try {
      const active = sheet === p.s.song.sheet,
        rate = active ? c.tempo : 1,
        key = active ? c.key : 0
      const song = annotatedPart(sheet, part, changes, p.s.prefs.a4, rate, key)
      c.practice(song, active ? p.s.prefs.bpm : clamp(Math.round(sheet.tempo[0].bpm), 40, 220), true)
      Object.assign(p.s, { baseTempo: rate, baseKey: key, baseBackingKey: key })
    } catch (e) {
      p.s.error(e)
    }
  }
  return (
    <>
      <strong>{sheet.title}</strong>
      <div className="fields">
        <Choose
          name={tr('수정할 성부', 'Part', '声部')}
          value={String(part)}
          items={sheet.parts.map((x, i) => [String(i), x.name])}
          set={(v) => {
            select(+v)
            pick(0)
            permit(false)
            edit('')
          }}
        />
        <Choose
          name={tr('마디와 음표', 'Bar and note', '小節と音符')}
          value={String(idx)}
          items={notes.map((n, i) => [
            String(i),
            '#' + (barOf(edges, n.start) + 1) + ' · ' + noteName(n.note) + ' ' + (n.text ?? ''),
          ])}
          set={(v) => {
            pick(+v)
            edit('')
          }}
        />
        <Choose
          name={tr('수정 항목', 'Change', '変更項目')}
          value={field}
          items={Object.entries(labels).map(([id, x]) => [id, label(x)])}
          set={(v) => {
            choose(v as Change)
            edit('')
          }}
        />
      </div>
      <Check
        title={tr('지휘자 표시로 작성', 'Write as conductor', '指揮者の指示として記入')}
        value={teacher}
        set={(v) => {
          role(v)
          edit('')
        }}
      />
      {past[0] && (
        <small>
          v{past[0].rev} · {past[0].value}
        </small>
      )}
      <Field
        title={
          teacher
            ? tr('지휘자 수정', 'Conductor edit', '指揮者の修正')
            : tr('내 메모 · 공유 제외', 'Private note · not shared', '個人メモ・共有しません')
        }
        value={text}
        set={edit}
      />
      <Command
        symbol="save"
        label={tr('새 판본 저장', 'Save revision', '新しい版を保存')}
        onClick={write}
        disabled={!revision.value || !score}
      />
      <label>
        {tr('받은 수정 확인', 'Review received edit', '受け取った修正を確認')} · JSON
        <input
          type="file"
          accept=".json"
          disabled={!score}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (!f) return
            e.target.value = ''
            const id = ++fileId.current
            read(undefined)
            fail(false)
            if (f.size > 4096) return fail(true)
            void f
              .text()
              .then((raw) => {
                if (id !== fileId.current) return
                const x = unpackPart(raw, sheet, score)
                if (x) read(x)
                else fail(true)
              })
              .catch(() => {
                if (id === fileId.current) fail(true)
              })
          }}
        />
      </label>
      {error && (
        <p role="alert">
          {tr(
            '다른 악보이거나 잘못된 수정 파일입니다.',
            'Different score or invalid revision.',
            '楽譜が異なるか無効な修正です。',
          )}
        </p>
      )}
      {incoming && (
        <div className="tool-line">
          <b>{line(sheet, incoming)}</b>
          {previous[0] && <small>↩ {line(sheet, previous[0])}</small>}
          {history.some((v) => v.id === incoming.id) ? (
            <small>{tr('이미 보관한 수정입니다.', 'Already saved.', '保存済みです。')}</small>
          ) : (
            <>
              <small>
                {tr(
                  '보낸 사람과 내용을 확인하세요. 기존 판본과 내 메모는 그대로 둡니다.',
                  'Check sender and content. Keeps prior edits and private notes.',
                  '送り主と内容を確認。以前の版と個人メモは残ります。',
                )}
              </small>
              <button
                onClick={() => {
                  if (store(incoming, 'received')) {
                    select(incoming.part)
                    pick(incoming.index)
                    choose(incoming.field)
                    permit(false)
                    read(undefined)
                    edit('')
                  }
                }}
              >
                {tr('이 성부에만 보관', 'Keep in this part only', 'この声部だけに保存')}
              </button>
            </>
          )}
        </div>
      )}
      {changes.length > 0 && (
        <button onClick={() => preview()}>
          {tr('최신 지휘자 표시로 연습', 'Practice latest conductor version', '最新の指揮者指示で練習')}
        </button>
      )}
      {history.some((v) => v.part === part && v.local) && (
        <Check
          title={tr(
            '보낼 지휘자 수정의 공유 허락을 확인했습니다.',
            'Permission to share the conductor edit confirmed.',
            '共有する指示の許可を確認しました。',
          )}
          value={agree}
          set={permit}
        />
      )}
      {history
        .filter((x) => x.part === part)
        .map((x) => (
          <div key={x.id} className="tool-line">
            <small>
              {x.personal
                ? tr('개인', 'Personal', '個人')
                : x.local
                  ? tr('지휘자', 'Conductor', '指揮者')
                  : tr('받은 표시', 'Received', '受信')}
            </small>
            <b>{line(sheet, x)}</b>
            <div className="tools">
              {!x.personal && (
                <button onClick={() => preview(x)}>
                  {tr('이 판본으로 연습', 'Rehearse version', 'この版で練習')}
                </button>
              )}
              {x.local && (
                <button disabled={!agree} onClick={() => send(x)}>
                  ↓ {tr('이 수정만', 'Only this edit', 'この修正だけ')} · JSON
                </button>
              )}
            </div>
          </div>
        ))}
    </>
  )
}
export default function Revisions(p: ToolProps) {
  const { song, c, go } = context(p)
  const [s, open] = useState(song.sheet ?? c.draft),
    [n, tick] = useState(0)
  return (
    <>
      <p>
        {tr(
          '성부와 마디별로 지휘자 수정 한 건만 파일로 전달합니다. 개인 메모는 이 기기에 남습니다.',
          'Share one conductor edit by part and bar. Personal notes stay on this device.',
          'パート・小節ごとの指示一件を共有。個人メモは端末に残ります。',
        )}
      </p>
      {s && <Edition p={p} sheet={s} key={n} />}
      <SheetInput
        p={p}
        choose={(v) => {
          open(v)
          tick(n + 1)
        }}
      />
      {go('N105')}
    </>
  )
}
