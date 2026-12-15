import { Clip } from './MediaNotes.tsx'
import { PdfPage } from './ScoreEditor.tsx'
import { clock } from './score.ts'
import { auditionCut } from './groove.ts'
import { useState } from 'react'
import { type Assignment, isModel } from './book.ts'
import { type Summary, putAsset } from '../history.ts'
import { Box, Check, Field, Pick, Num, type Props } from './fields.tsx'
import { timeOf } from './Review.tsx'
import { stamp } from './SongPractice.tsx'
import { download, restore, inspectFile, type Selection } from './transfer.ts'
import { ClassTime } from './Course.tsx'
import { coaching, template } from './book.ts'

const defaults: Selection = { takes: [], privateNotes: false, lessons: true, audio: false, video: false }
function Backup({ s }: Props) {
  const c = s.coach
  const [sel, set] = useState(defaults),
    [file, preview] = useState<Awaited<ReturnType<typeof inspectFile>>>(),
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
  return (
    <Box
      title="선택 백업과 복원"
      detail="현재 수강생의 계획·교재·구간과 선택한 기록을 저장합니다. 보관함의 별도 원곡은 제외되며 선택한 녹음과 과제에는 가이드와 반주가 포함됩니다. 파일은 암호화되지 않습니다."
    >
      <details>
        <summary>녹음 선택 · {sel.takes.length}개</summary>
        {c.records.map((r) => (
          <Check
            key={r.id}
            title={r.title + ' · ' + timeOf(r)}
            value={sel.takes.includes(r.id)}
            set={(checked) =>
              set({ ...sel, takes: checked ? [...sel.takes, r.id] : sel.takes.filter((x) => x !== r.id) })
            }
          />
        ))}
      </details>
      {(
        [
          ['lessons', '과제·악보 포함'],
          ['privateNotes', sel.lessons ? '강사 개인 메모와 나의 관찰 포함' : '강사 개인 메모 포함'],
          ['audio', '선택한 녹음의 음성 코멘트 포함'],
          ['video', '선택한 녹음의 영상 포함'],
        ] as const
      ).map(([key, title]) => (
        <Check key={key} title={title} value={sel[key]} set={(v) => set({ ...sel, [key]: v })} />
      ))}
      <button disabled={busy} onClick={() => void act(() => download(c, sel))}>
        선택 백업 저장
      </button>
      <label>
        백업·과제·제출·피드백 파일 확인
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
            {file.mode} · 녹음 {file.entries.length}개 · 과제 {file.book.tasks.length}개 · 첨부{' '}
            {file.assets.length}개 ·{' '}
            {file.book.privateNote || file.book.study?.some((row) => row.note)
              ? '개인 메모 포함'
              : '개인 메모 없음'}
          </p>
          {file.feedback && <p>강사 답변　{file.feedback.reply} · 기존 답변은 이력에 남습니다.</p>}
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
              ? '현재 제출본에 답변 연결'
              : file.mode === '제출'
                ? '현재 수강생 과제에 제출본 연결'
                : file.mode === '교재'
                  ? '음형과 과제 양식을 내 교재에 추가'
                  : '새 수강생으로 복원'}
          </button>
        </>
      )}
    </Box>
  )
}
function Attachment({ title, put }: { title: string; put: (file?: File) => void }) {
  return (
    <label>
      {title}
      <input type="file" accept="audio/*,video/*" onChange={(e) => put(e.target.files?.[0])} />
    </label>
  )
}
function Task({ s, item }: Props & { item: Assignment }) {
  const c = s.coach,
    b = c.book
  const records = c.records.filter((r) => r.taskId === item.id && !isModel(r))
  const [take, choose] = useState(item.submission ?? records[0]?.id ?? '')
  const [question, ask] = useState(item.question ?? ''),
    [reply, answer] = useState(item.reply ?? '')
  const update = (x: Partial<Assignment>) =>
    c.update({ tasks: b.tasks.map((t) => (t.id === item.id ? { ...t, ...x } : t)) })
  const [questionFile, attach] = useState<File>(),
    [replyFile, respond] = useState<File>()
  const paper = b.sheets.find((x) => x.id === item.paper)
  const submit = c.records.find((r) => r.id === item.submission)
  return (
    <article>
      <small>
        {item.due || '기한 없음'} · {item.reply ? '피드백 완료' : submit ? '제출됨' : '연습 중'} ·{' '}
        {records.length} / {item.repeats}회
      </small>
      <h3>{item.goal}</h3>
      <p>
        {item.title} · {stamp(item.range)} · {item.key}키 · {item.tempo.toFixed(2)}×
      </p>
      <p>{item.criteria}</p>
      <small>
        {item.attempt}　{item.aid}　{item.origin}
      </small>
      {item.prompt && <p>듣기 과제　{item.prompt}</p>}
      {item.clip && (
        <details>
          <summary>강사 자료 · {item.clip.name}</summary>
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
          <summary>연결한 악보 · {paper.name}</summary>
          {s.song.uid === item.source ? (
            <PdfPage s={s} id={paper.id} page={paper.page} />
          ) : (
            <p>먼저 과제 열기로 이 곡을 여세요.</p>
          )}
        </details>
      )}
      <div className="tools">
        <button className="primary" onClick={() => void c.openTask(item).catch(s.error)}>
          과제 열기
        </button>
        <button onClick={() => void download(c, defaults, '과제', item.id).catch(s.error)}>
          과제 파일 저장
        </button>
      </div>
      {records.length > 0 && (
        <>
          <label>
            대표본 선택
            <select value={take} onChange={(e) => choose(e.target.value)}>
              {records.map((r) => (
                <option key={r.id} value={r.id}>
                  {timeOf(r)} · {r.seconds.toFixed(1)}초
                </option>
              ))}
            </select>
          </label>
          <Field title="학생 질문" value={question} set={ask} />
          <button
            disabled={!take}
            onClick={() => update({ submission: take, receipt: take, question, reply: '' })}
          >
            이 기기에 제출
          </button>
        </>
      )}
      {submit && (
        <>
          <p>질문　{item.question || '없음'}</p>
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
          <Attachment title="제출 파일에만 붙일 음성·영상" put={attach} />
          <div className="tools">
            <button onClick={() => s.recall(submit)}>제출본 열기</button>
            <button
              onClick={() =>
                void download(c, { ...defaults, attachment: questionFile }, '제출', item.id).catch(s.error)
              }
            >
              제출 파일 저장
            </button>
          </div>
          <Field title="강사 피드백" value={reply} set={answer} multi />
          <button onClick={() => update({ reply })}>답변 저장</button>
          {item.reply && (
            <>
              <p>{item.reply}</p>
              <Attachment title="답변 파일에만 붙일 음성·영상" put={respond} />
              <button
                onClick={() =>
                  void download(c, { ...defaults, attachment: replyFile }, '피드백', item.id).catch(s.error)
                }
              >
                피드백 파일 저장
              </button>
              <small>
                저장한 답변과 연결 정보, 직접 고른 첨부만 포함합니다. 학생 기기에서 이 파일을 열어 제출본과
                연결하세요.
              </small>
            </>
          )}
          {!!item.replies?.length && (
            <details>
              <summary>답변 이력 · {item.replies.length}</summary>
              {item.replies.map((x) => (
                <p key={x.id}>
                  {x.at ? new Date(x.at).toLocaleString() : '기존 메모'}{' '}
                  {x.receipt !== (item.receipt ?? item.submission) && '이전 제출본'}　{x.reply}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      <details>
        <summary>과제 관리</summary>
        <button onClick={() => void c.duplicate(item).catch(s.error)}>제출본 없이 과제 복사</button>
        <button
          onClick={() => {
            if (c.update({ tasks: b.tasks.filter((t) => t !== item) })) {
              void putAsset(c.profile, item.id, null).catch(s.error)
              if (item.clip) void putAsset(c.profile, item.clip.id, null).catch(s.error)
            }
          }}
        >
          과제 삭제 · 녹음 유지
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
  const [name, title] = useState('오디션'),
    [cue, set] = useState('첫 박에 진입'),
    [length, cut] = useState(0)
  const open = async (r: Summary, range: [number, number]) => {
    await s.recall(r)
    if (s.current?.id === r.id) s.setLoop(range, true)
  }
  return (
    <Box
      title="포트폴리오와 세트리스트"
      detail="첫 박을 지정하고 연습할 마디 수를 고르세요. 가져온 악보에서는 템포 변화를 반영합니다."
    >
      <div className="fields">
        <Field title="공연·오디션 이름" value={name} set={title} />
        <Field title="시작 신호" value={cue} set={set} />
        <Num title="첫 박 위치 (초)" value={downbeat} min={0} max={s.duration} step={0.01} set={startAt} />
        <label>
          박자
          <select value={meter} onChange={(e) => meterChange(e.target.value)}>
            {[...new Set(['4/4', '3/4', '6/8', '12/8', '2/4', '5/4', '7/8', meter])].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="tools">
        {[0, 16, 32].map((n) => (
          <button key={n} aria-pressed={length === n} onClick={() => cut(n)}>
            {n ? n + '마디' : '현재 구간'}
          </button>
        ))}
      </div>
      <button
        disabled={!s.current || (!!length && downbeat >= s.duration - 0.1)}
        onClick={() => {
          const [beats, unit] = meter.split('/').map(Number)
          const range = length
            ? auditionCut(
                downbeat,
                length,
                beats,
                unit,
                s.current?.conditions?.bpm ?? s.prefs.bpm,
                c.tempo,
                s.duration,
                s.song.sheet,
              )
            : c.range
          c.update({ sets: [...b.sets, { id: crypto.randomUUID(), name, cue, take: s.current!.id, range }] })
        }}
      >
        세트에 추가
      </button>
      {b.sets.map((x, i) => {
        const r = c.records.find((t) => t.id === x.take)
        return (
          <div className="coach-item" key={x.id}>
            <span>
              {i + 1}. {x.name} · {x.cue}
            </span>
            <button disabled={!r} onClick={() => r && open(r, x.range)}>
              {r ? r.title + ' · ' + (r.conditions?.key ?? 0) + '키 · ' + stamp(x.range) : '삭제된 녹음'}
            </button>
            <button disabled={!r} onClick={() => void c.concert(i).catch(s.error)}>
              무대 보기
            </button>
            {i > 0 && (
              <button
                aria-label="공연 순서 위로"
                onClick={() => {
                  const sets = [...b.sets]
                  sets.splice(i - 1, 0, ...sets.splice(i, 1))
                  c.update({ sets })
                }}
              >
                ↑
              </button>
            )}
            <button onClick={() => c.update({ sets: b.sets.filter((y) => x !== y) })}>삭제</button>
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
    [criteria, edit] = useState(coaching[b.focus])
  const [label, title] = useState(''),
    [prompt, text] = useState(''),
    [check, standard] = useState(coaching[b.focus])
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
        <small>레슨　/　{c.profile}</small>
        <h3>{b.tasks.filter((t) => t.submission && !t.reply).length}개 제출본에 답변 대기</h3>
        <div className="tools">
          <button onClick={() => s.open('profiles')}>수강생 전환</button>
          <button onClick={() => s.open('records')}>녹음 보관함</button>
        </div>
      </div>
      <Check title="강사 보기 · 레슨부터 열기" value={b.teacher} set={(teacher) => c.update({ teacher })} />
      {b.tasks.length > 0 && (
        <Box title="진행 중인 과제">
          {b.tasks.map((t) => (
            <Task key={t.id + (t.receipt ?? t.submission ?? '') + (t.replies?.length ?? 0)} s={s} item={t} />
          ))}
        </Box>
      )}
      <ClassTime s={s} />
      <Box title="개인 레슨 계획">
        <Field title="이번 수업 순서" value={b.plan} set={(plan) => c.update({ plan })} multi />
        <Field title="다음 수업에서 확인할 점" value={b.next} set={(next) => c.update({ next })} />
        {b.teacher && (
          <Field
            title="강사 개인 메모 · 과제 파일에서 제외"
            value={b.privateNote}
            set={(privateNote) => c.update({ privateNote })}
            multi
          />
        )}
        <small>같은 기기의 프로필은 자료를 구분합니다. 화면 전환을 잠그지는 않습니다.</small>
      </Box>
      <Box
        title="과제 만들기"
        detail={
          s.song.name +
          ' · ' +
          stamp(c.range) +
          ' · 가이드 ' +
          Math.round(s.mix.guide * 100) +
          '% · 반주 ' +
          Math.round(s.mix.backing * 100) +
          '%'
        }
      >
        <Field title="목표" value={goal} set={write} />
        <Field title="완료 기준" value={criteria} set={edit} />
        <details>
          <summary>마디·시범·재도전과 교재</summary>
          <div className="fields">
            <Num title="과제 첫 마디" min={1} max={2000} value={first} set={from} />
            <Num title="과제 마디 수 · 0은 현재 구간" min={0} max={2000} value={bars} set={length} />
            <Pick
              title="재도전"
              items={['자유 재시도', '한 번만 확인']}
              value={attempt!}
              set={(x) => rule(x as Assignment['attempt'])}
            />
            <Pick
              title="과제 도움"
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
            {signature.join('/')} · {sheet ? '악보 템포' : '첫 박 0초 기준'} · {stamp(range)}
          </p>
          <Field title="듣고 답할 질문" value={question} set={ask} />
          <Field title="반주 출처와 버전" value={origin} set={credit} />
          <label>
            과제와 공유할 악보·필기
            <select aria-label="과제와 공유할 악보·필기" value={paper} onChange={(e) => link(e.target.value)}>
              <option value="">없음</option>
              {b.sheets
                .filter((x) => x.source === s.song.uid)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
          <Attachment title="과제에 붙일 강사 영상·음성" put={attach} />
        </details>
        <div className="fields">
          {attempt === '한 번만 확인' ? (
            <p>확인 녹음 1회</p>
          ) : (
            <Num title="횟수" min={1} max={12} value={repeats} set={set} />
          )}
          <label>
            다음 수업
            <input type="date" value={due} onChange={(e) => by(e.target.value)} />
          </label>
        </div>
        <label>
          포함할 강사 녹음
          <select value={demo} onChange={(e) => select(e.target.value)}>
            <option value="">없음</option>
            {models.map((r) => (
              <option key={r.id} value={r.id}>
                {r.role} · {timeOf(r)}
              </option>
            ))}
          </select>
        </label>
        <p>
          가이드·반주·가사와 선택한 강사 녹음이 들어갑니다.{' '}
          {s.song.kind === '성부 연습'
            ? '성부 연습에는 별도 녹음이 반주와 가이드에 포함됩니다.'
            : '학생 녹음은 제출 시 선택합니다.'}
        </p>
        <button
          className="primary"
          disabled={!goal.trim() || s.free || range[1] - range[0] < 0.2}
          onClick={() => void create().catch(s.error)}
        >
          현재 조건으로 과제 저장
        </button>
      </Box>
      <Box
        title="강사 시범과 교재"
        detail="이 수강생의 시범과 낭독입니다. 교재에는 음형과 직접 만든 양식만 들어갑니다. 양식 이름과 지시문에는 개인 정보를 쓰지 마세요."
      >
        {c.records.filter(isModel).map((r) => (
          <button key={r.id} onClick={() => s.recall(r)}>
            {r.role} · {r.title} · {timeOf(r)}
          </button>
        ))}
        <div className="tools">
          <button onClick={() => c.show('훈련')}>음형 {b.patterns.length}개 열기</button>
          <button
            disabled={!b.patterns.length && !templates.length}
            onClick={() => void download(c, defaults, '교재').catch(s.error)}
          >
            개인 녹음 없이 교재 저장
          </button>
        </div>
        <details>
          <summary>과제 양식 만들기</summary>
          <p>
            오늘의 목표와 개인 메모는 비워 둡니다. 시간, 순서, 훈련, 장르, 과제 목적과 위에서 정한 횟수는 함께
            저장합니다.
          </p>
          <Field title="교재 양식 이름" value={label} set={title} />
          <Field title="공통 연습 지시" value={prompt} set={text} />
          <Field title="공통 확인 기준" value={check} set={standard} />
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
            양식 보관
          </button>
        </details>
        {templates.map((t, i) => (
          <div key={i} className="coach-item">
            <span>
              {t.name} · {t.genre} · {t.minutes}분 · {t.repeats}회<br />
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
              현재 구간에 양식 적용
            </button>
            <button onClick={() => c.update({ templates: templates.filter((_, j) => j !== i) })}>
              양식 삭제
            </button>
          </div>
        ))}
      </Box>
      <Portfolio s={s} />
      <Backup s={s} />
    </>
  )
}
