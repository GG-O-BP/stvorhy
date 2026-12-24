import { Command } from '../../Command.tsx'
import { useEffect, useState, useRef } from 'react'
import { saveFile } from '../../audio/io.ts'
import { readAsset, putAsset } from '../../history.ts'
import { Field, Num, Check } from '../fields.tsx'
import { amend, type LogItem } from '../tools/log.ts'
import { tr } from '../tools/catalog.ts'
import { type ToolProps, context, span, Choose } from '../tools/shared.tsx'
import { individualTask, isolatedTask, lessonBars } from '../tools/teaching.ts'
import { unpack } from '../transfer.ts'
import { dateStamp, validDay } from './lessonFlow.ts'
import {
  practiceBars,
  partMusic,
  practiceCopy,
  materials,
  practiceIndex,
  ownAttendance,
  type PartMusic,
} from './attendance.ts'

type Props = { p: ToolProps; session: LogItem }
const bars = (e: LogItem) => '#' + e.values?.[0] + '–' + e.values?.[1]
function AddMusic({ p, session }: { p: ToolProps; session: LogItem }) {
  const { s, r } = p,
    { song, c, guide, add, go } = context(p)
  const [title, label] = useState(song.name),
    [instruction, direct] = useState('')
  const [part, choose] = useState(song.sheet?.selected ?? 0)
  const [role, edit] = useState(song.sheet?.parts[part]?.name ?? 'A')
  const scope = lessonBars(song, r, c.tempo)
  const [lo, from] = useState(scope[0]?.timed ? scope[0].bar : 1),
    [hi, to] = useState(scope[0]?.timed ? scope.at(-1)!.bar : 1)
  const timed = !!scope[0]?.timed
  const [linked, link] = useState(timed)
  const clip = linked ? practiceBars(scope, lo, hi) : r
  const [busy, wait] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const save = async () => {
    if (busy || !clip) return
    const profile = c.profile
    const id = crypto.randomUUID()
    let stored = false
    wait(true)
    try {
      const music = partMusic(song, clip, part, c.tempo, c.key, s.prefs.a4, s.prefs.bpm)
      if (!music) return s.notify('이 범위에 들을 수 있는 소리가 없습니다.')
      await putAsset(profile, id, music)
      if (!alive.current || profile !== c.profile) return
      const row = add({
        tag: 'music',
        range: clip,
        text: title.trim(),
        link: session.id,
        take: undefined,
        media: id,
        author: role.trim(),
        values: [lo, hi],
        data: instruction.trim(),
      })
      if (row) {
        stored = true
        direct('')
      }
    } finally {
      if (!stored) await putAsset(profile, id, null)
      if (alive.current) wait(false)
    }
  }
  return (
    <details open>
      <summary>{tr('연습한 곡과 마디', 'Rehearsed material', '練習した曲と小節')}</summary>
      {!guide ? (
        <div className="tools">
          {go('JP')}
          {go('N105')}
        </div>
      ) : (
        <>
          <Field
            title={tr('배포용 곡 이름', 'Title for handout', '配布用の曲名')}
            value={title}
            set={label}
          />
          {song.sheet && (
            <Choose
              name={tr('악보 성부', 'Score part', '楽譜の声部')}
              value={String(part)}
              set={(v) => {
                choose(+v)
                edit(song.sheet!.parts[+v].name)
              }}
              items={song.sheet.parts.map((q, i) => [String(i), q.name])}
            />
          )}
          <Field title={tr('배포할 파트', 'Handout part', '配布パート')} value={role} set={edit} />
          {timed && (
            <Check
              title={tr(
                '선택한 마디만 건반으로 만들기',
                'Limit piano to these bars',
                '指定小節だけピアノ音型にする',
              )}
              value={linked}
              set={(v) => {
                link(v)
                if (v) {
                  from(scope[0].bar)
                  to(scope.at(-1)!.bar)
                }
              }}
            />
          )}
          <div className="fields">
            <Num
              title={tr('첫 마디', 'First bar', '最初の小節')}
              min={linked ? scope[0].bar : 1}
              max={linked ? scope.at(-1)!.bar : 20000}
              value={lo}
              set={(v) => {
                from(v)
                to(Math.max(v, hi))
              }}
            />
            <Num
              title={tr('마지막 마디', 'Last bar', '最後の小節')}
              min={lo}
              max={linked ? scope.at(-1)!.bar : 20000}
              value={hi}
              set={to}
            />
          </div>
          <small role="status">
            {clip ? (
              <>
                {span(clip)} ·{' '}
                {linked
                  ? tr(
                      '선택 구간 안에서 지정한 마디의 성부만 건반으로 만듭니다.',
                      'Piano for these bars of this part within your selection.',
                      '選択範囲内の指定小節と声部をピアノ音型にします。',
                    )
                  : tr(
                      '선택 구간의 성부를 건반으로 만듭니다. 마디 번호는 안내용입니다.',
                      'Piano guide for this part and selection. Bar numbers label the handout.',
                      '選択範囲・声部のピアノ音型を作ります。小節番号は案内用です。',
                    )}
              </>
            ) : (
              tr(
                '생략한 마디가 있습니다. 첫 마디와 끝 마디를 확인하세요.',
                'A boundary is omitted. Check the first and last bar.',
                '省略した小節があります。最初と最後の小節を確認してください。',
              )
            )}
          </small>
          <Field
            title={tr('파트 연습 지시', 'Part instructions', 'パートの指示')}
            value={instruction}
            set={direct}
          />
          <button
            disabled={busy || !clip || !role.trim() || !title.trim() || !instruction.trim()}
            onClick={() => void save().catch(s.error)}
          >
            + {tr('이 파트 자료 추가', 'Add part material', 'パート教材を追加')}
          </button>
          <button onClick={() => c.requestMaterial('N139', p.r, 'library')}>
            {tr('다른 곡 고르기', 'Choose another song', '別の曲を選ぶ')}
          </button>
        </>
      )}
    </details>
  )
}
function Meeting({ p, session }: Props) {
  const { s, r } = p,
    { c, add, logs, song } = context(p)
  const rows = logs.filter((e) => e.link === session.id)
  const people = rows.filter((x) => x.tag === 'member'),
    music = rows.filter((x) => x.tag === 'music')
  const [name, who] = useState(''),
    [part, choose] = useState(music[0]?.author ?? 'A')
  const [focus, pick] = useState(''),
    [consent, allow] = useState(''),
    [allowStatus, include] = useState(false)
  const [busy, block] = useState(false),
    [confirm, confirmRemoval] = useState(false)
  const member = people.find((x) => x.id === focus),
    sources = member ? materials(rows, session.id, member.author ?? '') : []
  const delivery = [focus, ...sources.map((x) => x.id)].join('/')
  const status = [
    tr('미확인', 'Unknown', '未確認'),
    tr('참석', 'Present', '出席'),
    tr('불참', 'Absent', '欠席'),
    tr('일부 참석', 'Partial', '途中参加'),
  ]
  const change = (id: string) => {
    pick(id)
    allow('')
    include(false)
  }
  const profile = c.profile,
    token = useRef(0)
  useEffect(() => {
    return () => {
      token.current++
    }
  }, [profile, delivery, consent])
  async function load(e: LogItem) {
    const clip = e.media && (await readAsset<PartMusic>(profile, e.media))
    const copy = clip && practiceCopy(e, clip)
    if (!copy) throw Error('이 범위에 들을 수 있는 소리가 없습니다.')
    return copy
  }
  const send = async () => {
    if (!member || !sources.length || busy || consent !== delivery) return
    const n = ++token.current
    block(true)
    try {
      const part = member.author!
      const files: Record<string, Uint8Array> = {
        'practice.csv': new TextEncoder().encode(practiceIndex(rows, session.id, part)),
      }
      for (const [i, x] of sources.entries()) {
        const copy = await load(x)
        if (c.profile !== profile || n !== token.current) return
        const task = individualTask(
          copy.setting,
          { alias: '', part, key: 0, criteria: bars(x) },
          x.data!,
          crypto.randomUUID(),
        )
        const data = await isolatedTask(task, copy.song)
        await unpack(data)
        files['part-' + (i + 1) + '.stv'] = data
      }
      const { zipSync } = await import('fflate')
      if (c.profile === profile && token.current === n)
        await saveFile('Stvorhy-practice.zip', zipSync(files, { level: 1 }), 'application/zip')
    } finally {
      block(false)
    }
  }
  const listen = async (e: LogItem) => {
    const n = token.current
    const { song } = await load(e)
    if (n === token.current && c.profile === profile)
      p.player.play(e.id.slice(0, 4) + ' · ' + e.text, [song.guide!], [0, song.duration])
  }
  const drop = (e: LogItem) => {
    if (amend(s, e) && e.media) void putAsset(profile, e.media, null).catch(s.error)
  }
  return (
    <>
      <AddMusic p={p} key={[song.uid, r[0], r[1]].join('/')} session={session} />
      {music.map((e) => (
        <article key={e.id} className="tool-line">
          <b>
            {e.author} · {e.text}　{bars(e)}
          </b>
          <p>{e.data}</p>
          <div className="tools">
            <button onClick={() => void listen(e).catch(s.error)}>
              ▶ {tr('파트 건반 듣기', 'Preview piano', 'パート試聴')}
            </button>
            <button onClick={() => drop(e)}>{tr('자료 삭제', 'Delete material', '教材を削除')}</button>
          </div>
        </article>
      ))}
      <h4>{tr('단원별 출석', 'Attendance', '出欠')}</h4>
      <small>
        {tr(
          '출석은 이 리허설에만 남으며 과제 제출 상태를 바꾸지 않습니다.',
          'Attendance stays with this rehearsal and has no effect on submissions.',
          '出欠はこの練習だけに記録し提出状況に影響しません。',
        )}
      </small>
      <div className="fields">
        <Field title={tr('단원 가명', 'Local alias', 'メンバーの仮名')} value={name} set={who} />
        <Field title={tr('담당 파트', 'Assigned part', '担当パート')} value={part} set={choose} />
      </div>
      <div className="tools">
        {Array.from(new Set(music.map((x) => x.author!))).map((x) => (
          <button key={x} aria-pressed={part === x} onClick={() => choose(x)}>
            {x}
          </button>
        ))}
        <button
          onClick={() => {
            const v = add({
              tag: 'member',
              text: name.trim(),
              author: part.trim(),
              link: session.id,
              value: 0,
              take: undefined,
            })
            if (v) {
              who('')
              change(v.id)
            }
          }}
          disabled={
            !name.trim() ||
            !part.trim() ||
            people.some((x) => x.text === name.trim() && x.author === part.trim())
          }
        >
          + {tr('단원 추가', 'Add member', 'メンバー追加')}
        </button>
      </div>
      {people.map((x) => (
        <div className="tool-line" key={x.id} data-member={x.id}>
          <div className="tools">
            <Choose
              name={x.text + ' · ' + x.author}
              value={String(x.value ?? 0)}
              set={(v) => {
                include(false)
                amend(s, x, { value: +v })
              }}
              items={status.map((q, i) => [String(i), q])}
            />
            <button aria-pressed={member === x} onClick={() => change(x.id)}>
              {tr('보충 자료 보기', 'Review handout', '補習資料を確認')}
            </button>
            <Command
              symbol="delete"
              label={tr('단원 삭제', 'Remove member', 'メンバー削除')}
              onClick={() => drop(x)}
            />
          </div>
        </div>
      ))}
      {member && (
        <section className="tool-callout" data-handout>
          <b>
            {member.text} · {member.author}　{sourcestext(sources.length)}
          </b>
          {sources.map((x) => (
            <p key={x.id}>
              {x.text} · {bars(x)} · {x.data}
            </p>
          ))}
          {!!sources.length && (
            <>
              <small>
                {tr(
                  '이 파트의 곡·마디·지시와 합성 건반만 들어갑니다. 수신자는 ZIP에서 STV 파일을 꺼내 레슨에서 열 수 있습니다.',
                  'Includes part title, bars, directions and synthesized piano. Extract the STV files and open them in Lessons.',
                  '曲名、小節、指示と合成ピアノのみ。ZIPを展開しレッスンでSTVファイルを開けます。',
                )}
              </small>
              <Check
                title={tr('이 파트 구성 확인', 'Confirm part contents', 'パートの内容を確認')}
                value={consent === delivery}
                set={(v) => allow(v ? delivery : '')}
              />
              <button
                className="primary"
                disabled={busy || consent !== delivery}
                onClick={() => void send().catch(s.error)}
              >
                {tr('보충 자료 ZIP', 'Handout ZIP', '補習教材 ZIP')} ↓
              </button>
            </>
          )}
          <details>
            <summary>{tr('출석만 별도 파일로', 'Separate attendance file', '出欠を別ファイルに')}</summary>
            <Check
              title={tr(
                '이 단원 본인의 출석만 포함',
                'Include only this member’s attendance',
                '本人の出欠のみ含める',
              )}
              value={allowStatus}
              set={include}
            />
            <button
              disabled={!allowStatus}
              onClick={() => {
                const x = ownAttendance(session.data!, member, status[member.value ?? 0])
                if (allowStatus && x)
                  void saveFile('Stvorhy-attendance.csv', new TextEncoder().encode(x), 'text/csv').catch(
                    s.error,
                  )
                include(false)
              }}
            >
              CSV ↓
            </button>
          </details>
        </section>
      )}
      <details>
        <summary>{tr('이 리허설 지우기', 'Delete rehearsal', '練習を削除')}</summary>
        <Check
          title={tr(
            '출석과 연결한 자료 삭제',
            'Delete attendance and linked materials',
            '出欠と関連教材を削除',
          )}
          value={confirm}
          set={confirmRemoval}
        />
        <Command
          symbol="delete"
          label={tr('리허설 삭제', 'Delete rehearsal', '練習を削除')}
          disabled={!confirm || busy}
          onClick={() => {
            if (
              c.update({
                entries: c.book.entries?.filter(
                  (x) => x.id !== session.id && (x.tool !== 'N139' || x.link !== session.id),
                ),
              })
            )
              for (const x of music) if (x.media) void putAsset(profile, x.media, null).catch(s.error)
          }}
        />
      </details>
    </>
  )
}
function sourcestext(n: number) {
  return tr('보충 자료 ' + n + '개', n + ' handouts', '補習教材 ' + n + '件')
}
export default function Attendance(p: ToolProps) {
  const { c, logs, add } = context(p)
  const sessions = logs.filter((x) => x.tag === 'session')
  const [id, pick] = useState(c.drafts.get('rehearsal'))
  const [title, name] = useState(''),
    [day, date] = useState(dateStamp(Date.now()))
  const session = sessions.find((x) => x.id === id) ?? sessions[0]
  const select = (id: string) => {
    p.player.stop()
    c.drafts.set('rehearsal', id)
    pick(id)
  }
  return (
    <>
      {session && (
        <Choose
          name={tr('리허설 선택', 'Rehearsal', '練習を選択')}
          value={session.id}
          set={select}
          items={sessions.map((x) => [x.id, x.data! + ' · ' + x.text])}
        />
      )}
      <details open={!session || undefined}>
        <summary>{tr('리허설 만들기', 'New rehearsal', '練習を作成')}</summary>
        <label>
          {tr('리허설 날짜', 'Rehearsal date', '練習日')}
          <input type="date" value={day} onChange={(e) => date(e.target.value)} />
        </label>
        <Field title={tr('리허설 이름', 'Local rehearsal name', '練習名')} value={title} set={name} />
        <button
          disabled={!validDay(day) || !title.trim()}
          onClick={() => {
            const x = add({ text: title.trim(), tag: 'session', data: day, take: undefined })
            if (x) {
              select(x.id)
              name('')
            }
          }}
        >
          + {tr('리허설 추가', 'Add rehearsal', '練習を追加')}
        </button>
      </details>
      {session && <Meeting p={p} session={session} key={session.id} />}
    </>
  )
}
