import { Command } from '../../Command.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type Segment, clamp, noteName } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import { putAsset } from '../../history.ts'
import { ClipMaker } from './Clips.tsx'
import { fileInfo } from './mediaCut.ts'
import { useBlob } from '../tools/Film.tsx'
import { Check, Num, Field } from '../fields.tsx'
import { tr, label } from '../tools/catalog.ts'
import { type ToolProps, context, Choose } from '../tools/shared.tsx'
import { type LogItem, amend } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { examples, type JapaneseExample } from './stpr.ts'
import { originals } from './originals.ts'
import {
  sampleLesson,
  validLesson,
  readSpec,
  packageLesson,
  openLesson,
  clipOK,
  lessonGoal,
  renderStep,
  recommended,
  fitsLesson,
  type LessonSpec,
} from './shortLesson.ts'

const notes = ([a, b]: Segment) => noteName(a) + ' – ' + noteName(b)
const labels = () => [
  tr('시범 영상', 'Watch', 'お手本'),
  tr('음형', 'Pattern', '音型'),
  tr('가사 적용', 'Apply to lyrics', '歌詞で練習'),
  tr('자기 질문', 'Reflect', '振り返り'),
]
const forms = () => [tr('기본', 'Main', '基本'), tr('쉬운 변형', 'Easier version', '易しい形')]
type Supply = { spec: LessonSpec; clip: Blob }
type Props = { p: ToolProps }
function ExampleCard({ example }: { example: JapaneseExample }) {
  return (
    <div className="tool-callout">
      <b lang="ja">{example.name}</b>
      <p lang="ja" className="lesson-words">
        {example.words.map(([word, kana], i) => (
          <ruby key={i}>
            {word}
            <rt>{kana}</rt>
          </ruby>
        ))}
      </p>
      <p>{label(example.focus)}</p>
      <small>
        すとぷり · {example.writer} ·{' '}
        <a href={example.citation} target="_blank" rel="noreferrer noopener">
          歌ネット ↗
        </a>
      </small>
    </div>
  )
}
function Compose({ p, onSave, busy }: { onSave: (x: Supply) => void; busy: boolean } & Props) {
  const { c } = context(p)
  const [x, set] = useState<LessonSpec>(() => ({
    ...sampleLesson(),
    song: originals[Number(c.drafts.get('stpr') ?? 0)][2],
  }))
  const [personal, consent] = useState(false),
    [approved, approve] = useState(false)
  const [source, upload] = useState<File>(),
    [clip, choose] = useState<File>()
  const edit = (changes: Partial<LessonSpec>) => {
    p.player.stop()
    approve(false)
    consent(false)
    set({ ...x, ...changes })
  }
  const valid = validLesson(x)
  const range = (simple: boolean) => {
    try {
      return notes(lessonGoal(x, simple).range)
    } catch {
      return '—'
    }
  }
  const audition = (simple: boolean, apply = false) => {
    try {
      const song = renderStep(x, simple, apply, p.s.prefs.a4, 'preview')
      p.player.play(labels()[apply ? 2 : 1] + ' · ' + forms()[+simple], [song.guide!], [0, song.duration])
    } catch (e) {
      p.s.error(e)
    }
  }
  return (
    <>
      <Field
        title={tr('공개 수업명', 'Public lesson title', '公開する授業名')}
        value={x.title}
        set={(title) => edit({ title })}
      />
      <Field
        title={tr('연습 지시', 'Directions', '練習の指示')}
        value={x.instruction}
        set={(instruction) => edit({ instruction })}
      />
      <h4>1 · {labels()[0]}</h4>
      <label>
        {tr('강사 본인의 시범 영상', 'Instructor’s own video', '先生本人の映像')}
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            choose(undefined)
            upload(e.target.files?.[0])
            consent(false)
            e.target.value = ''
          }}
        />
      </label>
      <small>
        {tr(
          '학생이 없는 90초 이내의 대목을 잘라 첨부하세요. 음성 트랙은 하나까지 포함합니다.',
          'Attach up to 90 seconds of the instructor alone, with at most one audio track.',
          '生徒を含まない90秒以内の場面を切り出し。音声は1トラックまで。',
        )}
      </small>
      {source && (
        <ClipMaker
          file={source}
          put={(file) => {
            consent(false)
            choose(file)
          }}
        />
      )}
      {clip && !clipOK(clip) && (
        <p role="alert">{tr('영상이 필요합니다.', 'A video is required.', '映像が必要です。')}</p>
      )}
      <h4>2 · {labels()[1]}</h4>
      <small>
        {tr(
          '기준음부터 반음 수를 띄어 적습니다. 쉼표는 - 로 적습니다. 최대 48음, 60초입니다.',
          'Enter semitone offsets separated by spaces. Use - for a rest. Up to 48 notes, 60 seconds.',
          '基準音からの半音数を空白区切りで入力。休符は -。48音、60秒まで。',
        )}
      </small>
      {[false, true].map((v, i) => {
        const root = v ? x.simpleRoot : x.root
        return (
          <div className="tool-line" key={i}>
            <strong>
              {forms()[i]} · {range(v)}
            </strong>
            <Field
              title={forms()[i] + ' ' + labels()[1]}
              value={v ? x.simpleScore : x.score}
              set={(score) => edit(v ? { simpleScore: score } : { score })}
            />
            <div className="fields">
              <Num
                title={forms()[i] + ' · ' + noteName(root)}
                value={root}
                min={28}
                max={84}
                set={(value) => edit(v ? { simpleRoot: value } : { root: value })}
              />
              <Num
                title={forms()[i] + ' BPM'}
                value={v ? x.simpleBpm : x.bpm}
                min={40}
                max={220}
                set={(value) => edit(v ? { simpleBpm: value } : { bpm: value })}
              />
            </div>
            <button disabled={range(v) === '—'} onClick={() => audition(v)}>
              ▶ {forms()[i]}
            </button>
          </div>
        )
      })}
      <h4>3 · {labels()[2]}</h4>
      <Choose
        name={tr('스토푸리 오리지널 소절', 'Strawberry Prince excerpt', 'すとぷりオリジナルの一節')}
        items={originals.map(([name, , id]) => [String(id), name])}
        value={String(x.song)}
        set={(v) => edit({ song: +v })}
      />
      <small>
        {tr(
          '가사 일부를 별도의 건반 음형에 얹습니다. 쉬운 변형의 적용 음형은 도약 폭도 줄입니다.',
          'A short quote over a separate piano exercise. Easier practice uses narrower intervals.',
          '引用した歌詞を独自の鍵盤音型で練習します。易しい形は跳躍幅も縮小。',
        )}
      </small>
      <details>
        <summary>
          {tr('소절과 두 연습 음형 확인', 'Check excerpt and both exercises', '一節と両方の練習音型を確認')}
        </summary>
        <ExampleCard example={examples[originals.findIndex((row) => row[2] === x.song)]} />
        <div className="tools">
          {forms().map((name, i) => (
            <button key={i} disabled={range(!!i) === '—'} onClick={() => audition(!!i, true)}>
              ▶ {labels()[2]} · {name}
            </button>
          ))}
        </div>
      </details>
      <h4>4 · {labels()[3]}</h4>
      <Field
        title={tr('스스로 답할 질문', 'Reflection prompt', '振り返る質問')}
        value={x.question}
        set={(question) => edit({ question })}
      />
      <Check
        title={tr(
          '학생 음성·영상과 개인 메모가 없음을 확인했습니다.',
          'I verified no student media or private notes are included.',
          '生徒の音声・映像と非公開メモが含まれないことを確認。',
        )}
        value={personal}
        set={consent}
      />
      <Check
        title={tr(
          '쉬운 변형의 음역·속도와 건너뛰기를 승인합니다.',
          'Approve easier range, tempo and skipping.',
          '易しい音域・速度とスキップを許可。',
        )}
        value={approved}
        set={approve}
      />
      {!valid && (
        <small>
          {tr(
            '수업명·지시·질문을 입력하고 쉬운 음형은 음 수, 음역 폭, 속도를 기본 이하로 정하세요.',
            'Enter title, directions and question. Keep note count, span and tempo within the main version.',
            '授業名・指示・質問を入力。易しい形の音数・音域幅・速度は基本以下にします。',
          )}
        </small>
      )}
      <button
        className="primary"
        disabled={busy || !valid || !clipOK(clip) || !personal || !approved}
        onClick={() => {
          if (valid && clip && personal && approved) onSave({ spec: x, clip })
        }}
      >
        {tr('내 기기에 수업 만들기', 'Create lesson locally', '端末に授業を作成')}
      </button>
    </>
  )
}

function Study({ p, entry, x, close }: { entry: LogItem; x: LessonSpec; close: () => void } & Props) {
  const { s, player } = p,
    { c, b, logs, add, voice, take, song, listen } = context(p)
  const file = useBlob(c.profile, entry.media)
  const progress = logs.find((e) => e.link === entry.id && e.tag === 'progress')
  const recommendedLevel = recommended(x, b.comfort)
  const [step, move] = useState(clamp(Math.floor(progress?.value ?? 0), 0, 3))
  const [easy, level] = useState(recommendedLevel !== 'full' || !!progress?.values?.[0])
  const [answer, write] = useState(progress?.text ?? '')
  const [erase, confirm] = useState(false)
  const g = lessonGoal(x, easy)
  const clip = useMemo(
    () => (step === 1 || step === 2 ? renderStep(x, easy, step === 2, s.prefs.a4, entry.id) : undefined),
    [entry.id, step, easy, s.prefs.a4],
  )
  const recorded =
    voice && take && song.uid === clip?.uid && logs.some((e) => e.link === entry.id && e.take === take.id)
  const save = (value: number, done = false) => {
    const props = {
      tag: 'progress',
      text: answer,
      value,
      done,
      values: [Number(easy)],
      take: undefined,
      link: entry.id,
      range: [0, 0] as Segment,
    }
    return progress ? amend(s, progress, props) : !!add(props)
  }
  const next = (i: number) => {
    if (save(i)) {
      player.stop()
      move(i)
    }
  }
  const start = () => {
    if (!clip || !fitsLesson(g.range, b.comfort) || !save(step)) return
    player.stop()
    if (song.uid !== clip.uid || c.key || c.tempo !== 1) {
      const already = s.song.uid?.startsWith('class-' + entry.id + '-')
      if (already) c.before?.()
      c.practice(clip, g.bpm, true)
    }
    const r: Segment = [0, clip.duration]
    record({ ...p, r }, { tag: 'attempt', link: entry.id, value: step }, { intent: '따라 부르기' }, r)
  }
  const profile = c.profile
  const send = async () => {
    if (entry.tag !== 'instructor' || !file) return
    const bytes = await packageLesson(x, file.blob).arrayBuffer()
    if (profile === c.profile && c.book.entries?.includes(entry) && c.tool === p.id)
      await saveFile('Stvorhy.stlesson', new Uint8Array(bytes), 'application/octet-stream')
  }
  const drop = async () => {
    const remove = (b.entries ?? []).filter(
      (e) => e.id !== entry.id && !(e.tool === 'N143' && e.link === entry.id),
    )
    if (!erase || !c.update({ entries: remove })) return
    close()
    if (entry.media) await putAsset(profile, entry.media, null)
  }
  return (
    <>
      <div className="tools">
        <button onClick={close}>← {tr('수업 목록', 'Lesson list', '授業一覧')}</button>
        <b>{x.title}</b>
      </div>
      <p>{x.instruction}</p>
      <div className="tools">
        {labels().map((text, i) => (
          <button key={i} aria-pressed={step === i} onClick={() => next(i)}>
            {i + 1}. {text}
          </button>
        ))}
      </div>
      {recommendedLevel !== 'full' && (
        <small role="status">
          {recommendedLevel === 'simple'
            ? tr(
                '기본이 편한 음역을 벗어나 승인된 쉬운 변형으로 시작합니다.',
                'The main range is outside your comfortable notes. Opening the approved easier version.',
                '基本が音域外のため許可された易しい形で開始。',
              )
            : tr(
                '두 음형 모두 편한 음역 밖입니다. 듣거나 건너뛰세요.',
                'Both are outside your comfort range. Listen or skip.',
                '両方とも音域外です。試聴またはスキップ。',
              )}
        </small>
      )}
      <h4 data-step={step + 1}>
        {step + 1} / 4　{labels()[step]}
      </h4>
      {step === 0 && file && (
        <video
          key={file.id}
          controls
          playsInline
          preload="metadata"
          src={file.url}
          style={{ width: '100%', maxHeight: '44vh', background: '#111a2b' }}
          aria-label={labels()[0]}
        />
      )}
      {clip && (
        <>
          <div className="tools">
            {forms().map((name, i) => (
              <button
                key={i}
                aria-pressed={easy === !!i}
                onClick={() => {
                  player.stop()
                  level(!!i)
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <b>
            {notes(g.range)} · {g.bpm} BPM
          </b>
          {b.comfort && (
            <small>
              {tr('편한 음역', 'Comfort range', '楽な音域')} · {notes(b.comfort)}
            </small>
          )}
          {!fitsLesson(g.range, b.comfort) && (
            <small role="status">
              {tr(
                '이 음형은 편한 음역을 벗어납니다. 다른 음형을 고르거나 듣고 넘어가세요.',
                'Outside your comfort range. Choose the other version or listen and move on.',
                '楽な音域を外れます。別の音型を選ぶか、聴いて次へ進んでください。',
              )}
            </small>
          )}
          {step === 2 ? (
            <ExampleCard example={g.example} />
          ) : (
            <p>{g.notes.map((q) => noteName(q.note)).join('　')}</p>
          )}
          <small>{tr('연습용 합성 선율', 'Synthesized exercise', '練習用の合成旋律')}</small>
          <div className="tools">
            {listen(clip.guide, [0, clip.duration], tr('▶ 건반 연습음', '▶ Piano exercise', '▶ 練習音'))}
            <button disabled={!fitsLesson(g.range, b.comfort)} onClick={start}>
              ● {tr('이 단계 녹음', 'Record this step', 'この段階を録音')}
            </button>
            {recorded &&
              listen(voice, [0, clip.duration], tr('▶ 이 단계 내 소리', '▶ My take', '▶ 自分の録音'))}
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <strong>{x.question}</strong>
          <Field
            multi
            title={tr('이 기기에만 남길 답', 'Local reflection', '端末内の回答')}
            value={answer}
            set={write}
          />
          <button
            className="primary"
            onClick={() => {
              if (save(3, true) && amend(s, entry, { done: true })) close()
            }}
          >
            {tr('이 기기에 저장하고 마치기', 'Save here and finish', '端末に保存して終了')}
          </button>
        </>
      )}
      <div className="tools">
        {step > 0 && (
          <button onClick={() => next(step - 1)}>{tr('이전 단계', 'Previous step', '前へ')}</button>
        )}
        {step < 3 && (
          <button className="primary" onClick={() => next(step + 1)}>
            {tr('다음 단계', 'Next step', '次の段階')} →
          </button>
        )}
        {step < 3 && <button onClick={() => next(step + 1)}>{tr('건너뛰기', 'Skip', 'スキップ')}</button>}
      </div>
      {entry.tag === 'instructor' && (
        <div className="tool-line">
          <small>
            {tr(
              '잘라 낸 시범, 두 음형과 적용곡 선택, 수업 지시와 질문만 담습니다.',
              'Includes trimmed video, patterns, song selection, directions and question only.',
              '切り出した手本、音型・選曲、指示と質問だけを含めます。',
            )}
          </small>
          <button disabled={!file} onClick={() => void send().catch(s.error)}>
            {tr('수업 파일 저장', 'Save lesson file', '授業ファイルを保存')} ↓
          </button>
        </div>
      )}
      <details>
        <summary>{tr('이 수업 지우기', 'Remove lesson', '授業の削除')}</summary>
        <Check
          title={tr(
            '시범과 개인 답변 삭제 · 녹음은 유지',
            'Remove demo and reflection, keep takes',
            '手本・回答を削除し録音を維持',
          )}
          value={erase}
          set={confirm}
        />
        <Command
          symbol="delete"
          label={tr('수업 삭제', 'Delete lesson', '授業を削除')}
          disabled={!erase}
          onClick={() => void drop().catch(s.error)}
        />
      </details>
    </>
  )
}

export default function MiniLesson(p: ToolProps) {
  const { s, player } = p,
    { c, logs, add } = context(p)
  const [id, show] = useState(c.drafts.get('mini-lesson') ?? ''),
    [busy, wait] = useState(false),
    [issue, report] = useState('')
  const items = logs.filter((e) => e.media && ['received', 'instructor'].includes(e.tag))
  const row = items.find((x) => x.id === id),
    spec = readSpec(row?.data)
  const profile = c.profile,
    alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [profile])
  const open = (key: string) => {
    player.stop()
    report('')
    if (!key || key === 'create') c.drafts.delete('mini-lesson')
    else c.drafts.set('mini-lesson', key)
    show(key)
  }
  const save = async (data: Supply | File) => {
    if (busy) return
    wait(true)
    report('')
    const media = crypto.randomUUID()
    let stored = false,
      linked = false
    const fresh = () => profile === c.profile && alive.current && c.tool === p.id
    try {
      const received = data instanceof File
      const { spec, clip } = received ? await openLesson(data) : data
      if (!validLesson(spec) || !clipOK(clip)) throw RangeError()
      const info = await fileInfo(clip)
      if (
        !info.video?.ok ||
        info.video.codec !== 'vp8' ||
        info.audio.length > 1 ||
        info.audio.some((v) => !v.ok || v.codec !== 'opus') ||
        info.duration > 90.1
      )
        throw RangeError()
      if (!fresh()) return
      await putAsset(profile, media, clip.slice(0, clip.size, 'video/webm'))
      stored = true
      if (!fresh()) return
      const e = add({
        tag: received ? 'received' : 'instructor',
        text: spec.title,
        media,
        take: undefined,
        source: undefined,
        data: JSON.stringify(spec),
        range: [0, info.duration],
      })
      if (e) {
        linked = true
        open(e.id)
      }
    } catch {
      if (fresh())
        report(
          tr(
            '저장하지 못했습니다. 수업 파일 형식, 영상 호환성, 90초 제한과 남은 공간을 확인하세요.',
            'Could not save. Check lesson format, supported video, 90-second limit and storage.',
            '保存できません。授業形式、動画の互換性、90秒の上限と空き容量を確認。',
          ),
        )
    } finally {
      if (stored && !linked) await putAsset(profile, media, null).catch(s.error)
      if (fresh()) wait(false)
    }
  }
  return (
    <>
      {issue && <p role="alert">{issue}</p>}
      {busy && <small role="status">{tr('시범 확인 중', 'Checking video', '動画を確認中')}</small>}
      {row && spec ? (
        <Study p={p} entry={row} x={spec} key={row.id} close={() => open('')} />
      ) : id === 'create' ? (
        <>
          <button disabled={busy} onClick={() => open('')}>
            ← {tr('수업 목록', 'Lesson list', '授業一覧')}
          </button>
          <Compose p={p} onSave={(x) => void save(x)} busy={busy} />
        </>
      ) : (
        <>
          <p>{labels().join(' → ')}</p>
          <label>
            {tr('받은 수업 열기', 'Open a lesson', '授業を開く')} · .stlesson
            <input
              type="file"
              disabled={busy}
              accept=".stlesson,application/octet-stream"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void save(f)
                e.target.value = ''
              }}
            />
          </label>
          <button disabled={busy} onClick={() => open('create')}>
            + {tr('강사 수업 만들기', 'Create instructor lesson', '授業を作成')}
          </button>
          {items.map((x) => (
            <button key={x.id} disabled={busy} onClick={() => open(x.id)}>
              {x.done ? '✓ ' : ''}
              {x.text} ·{' '}
              {x.tag === 'received'
                ? tr('받은 수업', 'Received', '受信')
                : tr('내 수업', 'My lesson', '作成')}
              　{Math.floor(logs.find((e) => e.tag === 'progress' && e.link === x.id)?.value ?? 0) + 1}/4 →
            </button>
          ))}
          <small>
            {tr(
              '선택한 기기에 수업을 저장합니다. 앱의 오프라인 준비가 끝나면 연결 없이 열 수 있습니다.',
              'Saved locally. After offline setup you can open the lesson without a connection.',
              '端末に保存します。準備後はオフラインでも開けます。',
            )}
          </small>
          {context(p).go('N128')}
        </>
      )}
    </>
  )
}
