import { Command } from '../Command.tsx'
import { sourceRange } from './next/assignment.ts'
import { deferred } from '../deferred.tsx'
import { tr } from './tools/catalog.ts'
import { takeTitle, songTitle } from '../i18n/display.ts'
import { ui, format, term, profileName } from '../i18n/index.ts'
import { ListenTake, SubmissionHistory, takeLabel } from './Delivery.tsx'
import { attemptCount, handIn, matchingTake, setReply, submittedTake } from './submissions.ts'
import { Clip } from './MediaNotes.tsx'
import { PdfPage } from './ScoreEditor.tsx'
import { clock } from './score.ts'
import { auditionCut } from './groove.ts'
import { useEffect, useRef, useState } from 'react'
import { type Assignment, isModel } from './book.ts'
import { type Summary, putAsset } from '../history.ts'
import { Box, Check, Field, Pick, Num, type Props } from './fields.tsx'
import { timeOf } from './Review.tsx'
import { stamp } from './SongPractice.tsx'
import { download, restore, inspectFile, type Selection } from './transfer.ts'
import { ClassTime } from './Course.tsx'
import { coaching, template } from './book.ts'

const backups = deferred(() => import('./next/Backups.tsx'))
const defaults: Selection = {
  takes: [],
  notes: true,
  privateNotes: false,
  lessons: true,
  audio: false,
  video: false,
}
function Backup({ s }: Props) {
  const c = s.coach
  const [file, preview] = useState<Awaited<ReturnType<typeof inspectFile>>>(),
    [busy, lock] = useState(false)
  const act = async (fn: () => Promise<void>) => {
    lock(true)
    try {
      await fn()
    } catch (e) {
      s.error(e)
    } finally {
      lock(false)
    }
  }
  const feedback = file?.feedback
  const task = feedback && c.book.tasks.find((t) => t.id === feedback.task)
  const older =
    feedback &&
    task &&
    submittedTake(task, feedback.receipt) &&
    task.receipt !== feedback.receipt &&
    task.submission !== feedback.receipt
  return (
    <Box title={ui('선택 백업과 복원')}>
      <backups.Content>{({ BackupPanel }) => <BackupPanel s={s} key={c.profile} />}</backups.Content>
      <label>
        {ui('백업·과제·제출·피드백 파일 확인')}
        <input
          disabled={busy}
          type="file"
          accept=".stv"
          onChange={(e) => {
            const f = e.target.files?.[0]
            preview(undefined)
            if (f) void act(async () => preview(await inspectFile(f)))
            e.target.value = ''
          }}
        />
      </label>
      {file && (
        <>
          <p>
            {term(file.mode)} {ui('· 녹음')} {file.entries.length}
            {ui('개 · 과제')} {file.book.tasks.length}
            {ui('개 · 첨부')} {file.assets.length}
            {ui('개 ·')}{' '}
            {file.book.privateNote || file.book.study?.some((row) => row.note)
              ? ui('개인 메모 포함')
              : ui('개인 메모 없음')}
          </p>
          {file.mode === '백업' && (
            <p className="backup-scope">
              {ui('시각 메모')} {file.entries.reduce((n, x) => n + x.summary.notes.length, 0)}
              {ui('개 · 구간 평가')} {file.book.marks.length}
              {ui('개 · 답변 이력')} {file.book.tasks.reduce((n, t) => n + (t.replies?.length ?? 0), 0)}
              {ui('개')}
            </p>
          )}
          {file.mode === '제출' && (
            <p>
              {ui('제출할 과제')}
              {'　'}
              {file.book.tasks[0].goal} · {file.entries[0].summary.seconds.toFixed(1)}
              {ui('초')}
              <br />
              {ui('학생 질문')}
              {'　'}
              {file.book.tasks[0].question || ui('없음')}
            </p>
          )}
          {file.feedback && (
            <p>
              {ui('강사 답변')}
              {'　'}
              {file.feedback.reply} {ui('· 기존 답변은 이력에 남습니다.')}
            </p>
          )}
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await restore(c, file)
                preview(undefined)
              })
            }
          >
            {file.mode === '피드백'
              ? older
                ? ui('이전 제출본에 답변 연결')
                : ui('현재 제출본에 답변 연결')
              : file.mode === '제출'
                ? ui('현재 수강생 과제에 제출본 연결')
                : file.mode === '교재'
                  ? ui('음형과 과제 양식을 내 교재에 추가')
                  : ui('새 수강생으로 복원')}
          </button>
        </>
      )}
    </Box>
  )
}
const clips = deferred(() => import('./next/Clips.tsx'))
function Attachment({ title, put }: { title: string; put: (file?: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, pick] = useState<File>(),
    [trim, select] = useState(false)
  return (
    <>
      <label>
        {term(title)}
        <input
          type="file"
          ref={input}
          accept="audio/*,video/*"
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            pick(chosen)
            put(trim ? undefined : chosen)
          }}
        />
      </label>
      {file && (
        <>
          <Check
            title={tr('첨부 범위 자르기', 'Trim attachment', '添付範囲を切り出す')}
            value={trim}
            set={(yes) => {
              select(yes)
              put(yes ? undefined : file)
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (input.current) input.current.value = ''
              pick(undefined)
              put(undefined)
            }}
          >
            {tr('첨부 빼기', 'Remove attachment', '添付を外す')}
          </button>
          {trim ? (
            <clips.Content>{({ ClipMaker }) => <ClipMaker file={file} put={put} />}</clips.Content>
          ) : (
            <small>
              {tr('선택한 원본 전체 포함', 'Entire selected file included', '選択した原本全体を含む')}
            </small>
          )}
        </>
      )}
    </>
  )
}
function Task({ s, item }: Props & { item: Assignment }) {
  const c = s.coach,
    b = c.book
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (c.focusAssignment !== item.id) return
    const frame = requestAnimationFrame(() => {
      c.focusAssignment = undefined
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [c, item.id])
  const records = c.records.filter((r) => matchingTake(item, r))
  const [take, choose] = useState(item.submission ?? records[0]?.id ?? '')
  const [question, ask] = useState(item.question ?? ''),
    [reply, answer] = useState(item.reply ?? '')
  const update = (x: Partial<Assignment>) =>
    c.update({ tasks: b.tasks.map((t) => (t.id === item.id ? { ...t, ...x } : t)) })
  const [questionFile, attach] = useState<File>(),
    [replyFile, respond] = useState<File>()
  useEffect(() => {
    attach(undefined)
    respond(undefined)
  }, [item.receipt, item.submission])
  const previousReply = useRef(item.reply)
  useEffect(() => {
    const saved = previousReply.current
    previousReply.current = item.reply
    answer((current) => (current === (saved ?? '') ? (item.reply ?? '') : current))
    respond(undefined)
  }, [item.reply])
  const paper = b.sheets.find((x) => x.id === item.paper)
  const submit = records.find((r) => r.id === item.submission)
  const chosen = records.find((r) => r.id === take)
  const changed = !!submit && (submit.id !== take || question !== (item.question ?? ''))
  const pending = reply !== (item.reply ?? '')
  const confirm = () => {
    if (!chosen || pending) return
    const next = handIn(item, chosen.id, question)
    if (next !== item && update(next)) s.notify('이 기기에 제출본과 질문을 함께 저장했습니다.')
  }
  return (
    <article>
      <small>
        {item.due || ui('기한 없음')} ·{' '}
        {item.reply
          ? ui('피드백 완료')
          : submit
            ? ui('제출됨')
            : records.length >= item.repeats
              ? ui('대표본 선택')
              : ui('연습 중')}{' '}
        · {attemptCount(item, records.length)}
      </small>
      <h3 ref={heading} tabIndex={-1}>
        {item.goal}
      </h3>
      <p>
        {takeTitle(item)} · {stamp(item.range)} · {item.key}
        {ui('키 ·')} {item.tempo.toFixed(2)}×
      </p>
      {item.excerpt && (
        <small>
          {tr('원곡 위치', 'Source position', '原曲の位置')}{' '}
          {item.excerpt.bar ? '#' + item.excerpt.bar + ' · ' : ''}
          {stamp(sourceRange(item))}
        </small>
      )}
      <p>{item.criteria}</p>
      {submit && (
        <button
          onClick={() => {
            c.drafts.set('review-task', item.id)
            c.browse('N113')
          }}
        >
          {tr(
            '첫 질문부터 같은 구간 비교',
            'Compare the first and latest take',
            '最初の質問から同区間を比較',
          )}{' '}
          →
        </button>
      )}
      <small>
        {term(item.attempt)}　{term(item.aid)}　{item.origin}
      </small>
      {item.prompt && (
        <p>
          {ui('듣기 과제')}
          {'　'}
          {item.prompt}
        </p>
      )}
      {item.clip && (
        <details>
          <summary>
            {ui('강사 자료 ·')} {item.clip.name}
          </summary>
          <Clip
            s={s}
            compact
            note={{
              id: item.clip.id,
              take: '',
              range: item.range,
              media: item.clip.type,
              author: '강사',
              text: item.goal,
            }}
          />
        </details>
      )}
      {paper && (
        <details>
          <summary>
            {ui('연결한 악보 ·')} {paper.name}
          </summary>
          {s.song.uid === item.source ? (
            <PdfPage s={s} id={paper.id} page={paper.page} />
          ) : (
            <p>{ui('먼저 과제 열기로 이 곡을 여세요.')}</p>
          )}
        </details>
      )}
      <div className="tools">
        <Command
          symbol="open"
          label={ui('과제 열기')}
          className="primary"
          onClick={() => void c.openTask(item).catch(s.error)}
        />
        <button
          onClick={() => {
            c.drafts.set('preflight-task', item.id)
            c.browse('N128')
          }}
        >
          {tr('오프라인 자료 점검', 'Check offline materials', 'オフライン資料確認')} →
        </button>
        <button onClick={() => void download(c, defaults, '과제', item.id).catch(s.error)}>
          {ui('과제 파일 저장')}
        </button>
      </div>
      {records.length > 0 && (
        <div className="submission-desk">
          <label>
            {ui('대표본 선택')}
            <select
              aria-label={ui('대표본 선택')}
              value={chosen?.id ?? ''}
              onChange={(e) => choose(e.target.value)}
            >
              {!chosen && <option value="">{ui('녹음을 선택하세요.')}</option>}
              {records.map((r, i) => (
                <option key={r.id} value={r.id}>
                  {takeLabel(r, records.length - i)}
                </option>
              ))}
            </select>
          </label>
          {chosen && <ListenTake key={chosen.id} s={s} record={chosen} />}
          <Field title={ui('학생 질문')} value={question} set={ask} />
          <div className="delivery-status" role="status" data-changed={changed}>
            {pending && changed
              ? ui('작성한 강사 답변을 저장하거나 되돌린 뒤 제출하세요.')
              : changed
                ? ui('선택이 바뀌었습니다. 이 기기에 제출하면 새 녹음과 질문으로 파일을 저장할 수 있습니다.')
                : submit
                  ? ui('이 기기에 제출한 녹음과 질문입니다.')
                  : ui('선택한 녹음과 질문을 이 기기에 보관합니다.')}
          </div>
          <div className="tools">
            <button
              className="primary"
              disabled={!chosen || pending || (!!submit && !changed)}
              onClick={confirm}
            >
              {ui('이 기기에 제출')}
            </button>
            {submit && changed && (
              <button
                onClick={() => {
                  choose(submit.id)
                  ask(item.question ?? '')
                }}
              >
                {ui('제출한 내용으로')}
              </button>
            )}
          </div>
        </div>
      )}
      {submit && (
        <div className="submission-copy">
          <small>
            {ui('저장된 대표본')}
            {'　'}
            {takeLabel(submit, records.length - records.indexOf(submit))}
          </small>
          <p className="letter">
            {ui('질문')}
            {'　'}
            {item.question || ui('없음')}
          </p>
          {b.comments
            .filter((x) => x.take === submit.id && x.media)
            .map((x) => (
              <div key={x.id}>
                <small>
                  {x.author}　{x.text}
                </small>
                <Clip s={s} note={x} compact />
              </div>
            ))}
          <small>
            {ui(
              '제출 파일에는 대표 녹음 한 개와 해당 곡의 가이드·반주, 질문, 직접 고른 첨부가 들어갑니다. 레슨 노트와 강사 개인 메모, 이전 제출과 답변은 제외합니다.',
            )}
          </small>
          <Attachment
            key={item.receipt ?? item.submission}
            title={ui('제출 파일에만 붙일 음성·영상')}
            put={attach}
          />
          <div className="tools">
            <Command symbol="open" label={ui('제출본 열기')} onClick={() => s.recall(submit)} />
            <button
              disabled={changed}
              onClick={() =>
                void download(c, { ...defaults, attachment: questionFile }, '제출', item.id).catch(s.error)
              }
            >
              {ui('제출 파일 저장')}
            </button>
          </div>
          <Field title={ui('강사 피드백')} value={reply} set={answer} multi />
          <div className="tools">
            <Command
              symbol="save"
              label={ui('답변 저장')}
              disabled={!pending || !reply.trim()}
              onClick={() => update(setReply(item, reply))}
            />
            {pending && (
              <Command symbol="undo" label={ui('답변 되돌리기')} onClick={() => answer(item.reply ?? '')} />
            )}
          </div>
          {item.reply && (
            <>
              <p className="letter">{item.reply}</p>
              <Attachment
                key={(item.receipt ?? item.submission ?? '') + '-' + item.reply}
                title={ui('답변 파일에만 붙일 음성·영상')}
                put={respond}
              />
              <button
                disabled={pending || changed}
                onClick={() =>
                  void download(c, { ...defaults, attachment: replyFile }, '피드백', item.id).catch(s.error)
                }
              >
                {ui('피드백 파일 저장')}
              </button>
              <small>
                {ui(
                  '저장한 답변과 연결 정보, 직접 고른 첨부만 포함합니다. 학생 기기에서 이 파일을 열어 제출본과 연결하세요.',
                )}
              </small>
            </>
          )}
        </div>
      )}
      <SubmissionHistory s={s} item={item} />
      <details>
        <summary>{ui('과제 관리')}</summary>
        <button onClick={() => void c.duplicate(item).catch(s.error)}>{ui('제출본 없이 과제 복사')}</button>
        <button
          onClick={() => {
            if (c.update({ tasks: b.tasks.filter((t) => t !== item) })) {
              void putAsset(c.profile, item.id, null).catch(s.error)
              if (item.clip) void putAsset(c.profile, item.clip.id, null).catch(s.error)
            }
          }}
        >
          {ui('과제 삭제 · 녹음 유지')}
        </button>
      </details>
    </article>
  )
}
function Portfolio({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [meter, meterChange] = useState(s.song.sheet?.meter.join('/') ?? '4/4')
  const [downbeat, startAt] = useState(c.range[0])
  const [name, title] = useState(ui('오디션')),
    [cue, set] = useState(ui('첫 박에 진입')),
    [length, cut] = useState(0)
  const [beats, unit] = meter.split('/').map(Number)
  const requested =
    length > 0
      ? auditionCut(
          downbeat,
          length,
          beats,
          unit,
          s.current?.conditions?.bpm ?? s.prefs.bpm,
          c.tempo,
          Infinity,
          s.song.sheet,
        )
      : length < 0
        ? ([0, s.duration] as [number, number])
        : c.range
  const range: [number, number] = [requested[0], Math.min(requested[1], s.duration)]
  const truncated = requested[1] > s.duration + 0.001
  const open = async (r: Summary, range: [number, number]) => {
    await s.recall(r)
    if (s.current?.id === r.id) s.setLoop(range, true)
  }
  return (
    <Box
      title={ui('포트폴리오와 세트리스트')}
      detail={ui('첫 박을 지정하고 연습할 마디 수를 고르세요. 가져온 악보에서는 템포 변화를 반영합니다.')}
    >
      <div className="fields">
        <Field title={ui('공연·오디션 이름')} value={name} set={title} />
        <Field title={ui('시작 신호')} value={cue} set={set} />
        <Num
          title={ui('첫 박 위치 (초)')}
          value={downbeat}
          min={0}
          max={s.duration}
          step={0.01}
          set={startAt}
        />
        <label>
          {ui('박자')}
          <select value={meter} onChange={(e) => meterChange(e.target.value)}>
            {[...new Set(['4/4', '3/4', '6/8', '12/8', '2/4', '5/4', '7/8', meter])].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="tools">
        {[0, 16, 32, -1].map((n) => (
          <button key={n} aria-pressed={length === n} onClick={() => cut(n)}>
            {n < 0 ? ui('완곡') : n ? ui(n === 16 ? '16마디' : '32마디') : ui('현재 구간')}
          </button>
        ))}
      </div>
      {length > 0 && <Num title={ui('마디 수 직접 지정')} value={length} min={1} max={256} set={cut} />}
      <p role="status">
        {stamp(range)}　·　{Math.max(0, range[1] - range[0]).toFixed(2)}
        {ui('초')}
        {truncated && (
          <>
            <br />
            {length}
            {ui('마디보다 곡이 짧아 곡 끝까지만 저장됩니다.')}
          </>
        )}
        {!s.current && (
          <>
            <br />
            {ui('레슨 기록에서 저장한 녹음을 연 뒤 추가하세요.')}
          </>
        )}
      </p>
      <Command
        symbol="add"
        label={ui('세트에 추가')}
        disabled={!s.current || range[1] - range[0] < 0.08 || !name.trim()}
        onClick={() => {
          c.update({ sets: [...b.sets, { id: crypto.randomUUID(), name, cue, take: s.current!.id, range }] })
        }}
      />
      {b.sets.length > 0 && (
        <button onClick={() => c.browse('N109')}>
          {tr('공연 전 오프라인 점검', 'Stage preflight', '本番前オフライン点検')} →
        </button>
      )}
      {b.sets.map((x, i) => {
        const r = c.records.find((t) => t.id === x.take)
        return (
          <div className="coach-item" key={x.id}>
            <span>
              {i + 1}. {x.name} · {x.cue}
            </span>
            <button disabled={!r} onClick={() => r && open(r, x.range)}>
              {r
                ? takeTitle(r) + ' · ' + (r.conditions?.key ?? 0) + ui('키 ·') + ' ' + stamp(x.range)
                : ui('삭제된 녹음')}
            </button>
            <button disabled={!r} onClick={() => void c.concert(i).catch(s.error)}>
              {ui('무대 보기')}
            </button>
            {i > 0 && (
              <button
                aria-label={ui('공연 순서 위로')}
                onClick={() => {
                  const sets = [...b.sets]
                  sets.splice(i - 1, 0, ...sets.splice(i, 1))
                  c.update({ sets })
                }}
              >
                ↑
              </button>
            )}
            <Command
              onClick={() => c.update({ sets: b.sets.filter((y) => x !== y) })}
              symbol="delete"
              label={ui('삭제')}
            />
          </div>
        )
      })}
    </Box>
  )
}
export function Lessons({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [goal, write] = useState(s.goal || b.target),
    [repeats, set] = useState(3),
    [due, by] = useState(''),
    [criteria, edit] = useState(term(coaching[b.focus]))
  const [label, title] = useState(''),
    [prompt, text] = useState(''),
    [check, standard] = useState(term(coaching[b.focus]))
  const templates = b.templates ?? []
  const models = c.overlapping(c.range).filter(isModel)
  const [demo, select] = useState(models[0]?.id ?? '')
  const [attempt, rule] = useState<Assignment['attempt']>('자유 재시도'),
    [aid, help] = useState<Assignment['aid']>('설정 유지')
  const [question, ask] = useState(''),
    [origin, credit] = useState(s.song.bedName ?? ''),
    [paper, link] = useState('')
  const [clip, attach] = useState<File>()
  const [first, from] = useState(1),
    [bars, length] = useState(0)
  const sheet = s.song.sheet,
    signature = sheet?.meter ?? [4, 4]
  const sec = clock(sheet?.tempo ?? [{ at: 0, bpm: s.prefs.bpm }])
  const bar = (n: number) => sec((n * signature[0] * 4) / signature[1]) / c.tempo
  const range: [number, number] = bars
    ? [bar(first - 1), Math.min(s.duration, bar(first + bars - 1))]
    : c.range
  const create = () =>
    c.assign(
      {
        ...c.setting,
        goal,
        repeats: attempt === '한 번만 확인' ? 1 : repeats,
        due,
        criteria,
        demo: demo || undefined,
        id: crypto.randomUUID(),
        attempt,
        aid,
        prompt: question,
        origin,
        range,
        paper: paper || undefined,
      },
      clip,
    )
  return (
    <>
      <div className="coach-hero">
        <small>
          {ui('레슨　/')}
          {'　'}
          {profileName(c.profile)}
        </small>
        <h3>{format('{}개 제출본에 답변 대기', b.tasks.filter((t) => t.submission && !t.reply).length)}</h3>
        <div className="tools">
          <Command symbol="person" label={ui('수강생 전환')} onClick={() => s.open('profiles')} />
          <Command symbol="library" label={ui('녹음 보관함')} onClick={() => s.open('records')} />
        </div>
      </div>
      <Check
        title={ui('강사 보기 · 레슨부터 열기')}
        value={b.teacher}
        set={(teacher) => c.update({ teacher })}
      />
      {b.tasks.length > 0 && (
        <Box collapsible={false} title={ui('진행 중인 과제')}>
          {b.tasks.map((t) => (
            <Task key={t.id + (t.receipt ?? t.submission ?? '')} s={s} item={t} />
          ))}
        </Box>
      )}
      <ClassTime s={s} />
      <Box title={ui('개인 레슨 계획')}>
        <Field title={ui('이번 수업 순서')} value={b.plan} set={(plan) => c.update({ plan })} multi />
        <Field title={ui('다음 수업에서 확인할 점')} value={b.next} set={(next) => c.update({ next })} />
        {b.teacher && (
          <Field
            title={ui('강사 개인 메모 · 과제 파일에서 제외')}
            value={b.privateNote}
            set={(privateNote) => c.update({ privateNote })}
            multi
          />
        )}
        <small>{ui('같은 기기의 프로필은 자료를 구분합니다. 화면 전환을 잠그지는 않습니다.')}</small>
      </Box>
      <Box
        collapsible={!b.teacher && !!b.tasks.length}
        title={ui('과제 만들기')}
        detail={
          songTitle(s.song) +
          ' · ' +
          stamp(c.range) +
          ' ' +
          ui('· 가이드') +
          ' ' +
          Math.round(s.mix.guide * 100) +
          ui('% · 반주') +
          ' ' +
          Math.round(s.mix.backing * 100) +
          '%'
        }
      >
        <Field title={ui('목표')} value={goal} set={write} />
        <Field title={ui('완료 기준')} value={criteria} set={edit} />
        <details>
          <summary>{ui('마디·시범·재도전과 교재')}</summary>
          <div className="fields">
            <Num title={ui('과제 첫 마디')} min={1} max={2000} value={first} set={from} />
            <Num title={ui('과제 마디 수 · 0은 현재 구간')} min={0} max={2000} value={bars} set={length} />
            <Pick
              title={ui('재도전')}
              items={['자유 재시도', '한 번만 확인']}
              value={attempt!}
              set={(x) => rule(x as Assignment['attempt'])}
            />
            <Pick
              title={ui('과제 도움')}
              items={[
                '설정 유지',
                ...(s.song.guide || demo ? ['첫 음만', '시범 전체'] : []),
                ...(sheet ? ['시창'] : []),
                ...(s.song.lyrics ? ['가사만'] : []),
                '무반주',
              ]}
              value={aid!}
              set={(x) => help(x as Assignment['aid'])}
            />
          </div>
          <p>
            {signature.join('/')} · {sheet ? ui('악보 템포') : ui('첫 박 0초 기준')} · {stamp(range)}
          </p>
          <Field title={ui('듣고 답할 질문')} value={question} set={ask} />
          <Field title={ui('반주 출처와 버전')} value={origin} set={credit} />
          <label>
            {ui('과제와 공유할 악보·필기')}
            <select
              aria-label={ui('과제와 공유할 악보·필기')}
              value={paper}
              onChange={(e) => link(e.target.value)}
            >
              <option value="">{ui('없음')}</option>
              {b.sheets
                .filter((x) => x.source === s.song.uid)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
          <Attachment title={ui('과제에 붙일 강사 영상·음성')} put={attach} />
        </details>
        <div className="fields">
          {attempt === '한 번만 확인' ? (
            <p>{ui('확인 녹음 1회')}</p>
          ) : (
            <Num title={ui('횟수')} min={1} max={12} value={repeats} set={set} />
          )}
          <label>
            {ui('다음 수업')}
            <input type="date" value={due} onChange={(e) => by(e.target.value)} />
          </label>
        </div>
        <label>
          {ui('포함할 강사 녹음')}
          <select value={demo} onChange={(e) => select(e.target.value)}>
            <option value="">{ui('없음')}</option>
            {models.map((r) => (
              <option key={r.id} value={r.id}>
                {term(r.role)} · {timeOf(r)}
              </option>
            ))}
          </select>
        </label>
        <p>
          {ui('가이드·반주·가사와 선택한 강사 녹음이 들어갑니다.')}{' '}
          {s.song.kind === '성부 연습'
            ? ui('성부 연습에는 별도 녹음이 반주와 가이드에 포함됩니다.')
            : ui('학생 녹음은 제출 시 선택합니다.')}
        </p>
        <button
          className="primary"
          disabled={!goal.trim() || s.free || range[1] - range[0] < 0.2}
          onClick={() => void create().catch(s.error)}
        >
          {ui('현재 조건으로 과제 저장')}
        </button>
      </Box>
      <Box
        title={ui('강사 시범과 교재')}
        detail={ui(
          '이 수강생의 시범과 낭독입니다. 교재에는 음형과 직접 만든 양식만 들어갑니다. 양식 이름과 지시문에는 개인 정보를 쓰지 마세요.',
        )}
      >
        {c.records.filter(isModel).map((r) => (
          <button key={r.id} onClick={() => s.recall(r)}>
            {term(r.role)} · {takeTitle(r)} · {timeOf(r)}
          </button>
        ))}
        <div className="tools">
          <button onClick={() => c.show('훈련')}>{format('{}개 음형 열기', b.patterns.length)}</button>
          <button
            disabled={!b.patterns.length && !templates.length}
            onClick={() => void download(c, defaults, '교재').catch(s.error)}
          >
            {ui('개인 녹음 없이 교재 저장')}
          </button>
        </div>
        <details>
          <summary>{ui('과제 양식 만들기')}</summary>
          <p>
            {ui(
              '오늘의 목표와 개인 메모는 비워 둡니다. 시간, 순서, 훈련, 장르, 과제 목적과 위에서 정한 횟수는 함께 저장합니다.',
            )}
          </p>
          <Field title={ui('교재 양식 이름')} value={label} set={title} />
          <Field title={ui('공통 연습 지시')} value={prompt} set={text} />
          <Field title={ui('공통 확인 기준')} value={check} set={standard} />
          <button
            disabled={!label.trim() || !prompt.trim() || !check.trim()}
            onClick={() => {
              const item = template({
                ...b,
                name: label.trim(),
                goal: prompt.trim(),
                criteria: check.trim(),
                repeats,
              })
              if (c.update({ templates: [item, ...templates] })) {
                title('')
                text('')
                s.notify('과제 양식을 교재에 보관했습니다.')
              }
            }}
          >
            {ui('양식 보관')}
          </button>
        </details>
        {templates.map((t, i) => (
          <div key={i} className="coach-item">
            <span>
              {t.name} · {term(t.genre)} · {t.minutes}
              {ui('분 ·')} {t.repeats}
              {ui('회')}
              <br />
              {t.goal} / {t.criteria}
            </span>
            <button
              onClick={() => {
                const { minutes, order, focus, genre, intent } = t
                if (!c.update({ minutes, order, focus, genre, intent })) return
                write(t.goal)
                edit(t.criteria)
                set(t.repeats)
                select('')
                by('')
                s.notify('현재 수강생의 곡과 구간에 적용했습니다. 시범과 기한을 선택해 과제를 저장하세요.')
              }}
            >
              {ui('현재 구간에 양식 적용')}
            </button>
            <Command
              symbol="delete"
              label={ui('양식 삭제')}
              onClick={() => c.update({ templates: templates.filter((_, j) => j !== i) })}
            />
          </div>
        ))}
      </Box>
      <Portfolio s={s} />
      <div className="tools">
        <button onClick={() => c.browse('N115')}>
          {tr('한 소절 과제', 'One-phrase task', '一節だけの課題')} →
        </button>
        <button onClick={() => c.browse('N118')}>
          {tr('마감과 제출 순서', 'Review queue', '締切と提出順')} →
        </button>
        <button onClick={() => c.browse('N122')}>
          {tr('받은 답장 대조', 'Compare incoming replies', '返信を比較')} →
        </button>
      </div>
      <Backup s={s} />
    </>
  )
}
