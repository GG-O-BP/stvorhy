import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { noteName } from '../../audio/core.ts'
import { SlidersHorizontal } from 'lucide-react'
import { Check, Field, Num } from '../fields.tsx'
import { excerpt } from '../listening.ts'
import { joinAudio } from '../tools/audio.ts'
import { label, tr } from '../tools/catalog.ts'
import { item, type LogItem } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { context, type ToolProps } from '../tools/shared.tsx'
import { lessons, phases, type CharacterLesson } from './characterLessons.ts'
import { attemptOptions, characterScore, characterTakes, resumeLesson } from './characterScore.ts'
import { contextWindow, recordedPart } from './jpReview.ts'
import { MoraStrip, PhraseText, useMoraCursor } from './PhraseText.tsx'
import { useRecording } from './UI.tsx'
import './characterVoice.css'

const sides = ['A', 'B'] as const
const pause = 0.4

function Reflection({
  total,
  p,
  lesson,
  saved,
  score,
}: {
  p: ToolProps
  lesson: CharacterLesson
  total: number
  saved?: LogItem
  score: ReturnType<typeof characterScore>
}) {
  const { c, b } = context(p)
  const key = 'CV-note-' + lesson.id
  const [note, edit] = useState(c.drafts.get(key) ?? saved?.text ?? '')
  const changed = note !== (saved?.text ?? '')
  function save(done: boolean) {
    // A reflection belongs to the learner and lesson, even when the learner
    // practises without a mic or has a different song open in the studio.
    const review = item(p.s, p.id, score.range, {
      source: score.uid,
      take: undefined,
      key: 0,
      tempo: 1,
      tag: 'review',
      data: lesson.id,
      text: note,
      done,
      values: [score.root, score.bpm],
    })
    if (c.update({ entries: [review, ...(b.entries ?? []).filter((e) => e.id !== saved?.id)] }))
      c.drafts.delete(key)
  }
  return (
    <details
      className="cv-reflect"
      open={c.drafts.has(key + '-open')}
      onToggle={(event) => {
        if (event.currentTarget.open) c.drafts.set(key + '-open', '1')
        else c.drafts.delete(key + '-open')
      }}
    >
      <summary>
        {tr('복습과 메모', 'Review and notes', '復習とメモ')}
        <small role="status">
          {tr('완료', 'Reviewed', '完了')} {total} / {lessons.length}
        </small>
      </summary>
      <div className="cv-review">
        <p>{label(lesson.check)}</p>
        <p>{label(lesson.retry)}</p>
        <Field
          title={tr('다음 연습 메모', 'Note for next time', '次の練習メモ')}
          value={note}
          set={(v) => {
            c.drafts.set(key, v)
            edit(v)
          }}
        />
        <div className="tools">
          <button disabled={!changed} onClick={() => save(!!saved?.done)}>
            {saved && !changed
              ? tr('메모 저장됨', 'Note saved', 'メモ保存済み')
              : tr('메모 저장', 'Save note', 'メモを保存')}
          </button>
          <button aria-pressed={!!saved?.done} onClick={() => save(!saved?.done)}>
            {saved?.done
              ? tr('완료 취소', 'Undo review', '完了を取り消す')
              : tr('복습 완료', 'Mark as reviewed', '復習完了')}
          </button>
        </div>
      </div>
    </details>
  )
}

function Practice({
  readings,
  p,
  lesson,
  score,
}: {
  p: ToolProps
  lesson: CharacterLesson
  readings: boolean
  score: ReturnType<typeof characterScore>
}) {
  const { s, player } = p
  const { c, logs } = context(p)
  const { song, slots, root, bpm, range, lines, uid } = score
  const selection = 'CV-mora-' + uid
  const [mark, select] = useState(Number(c.drafts.get(selection) ?? -1))
  const playback = useRef<HTMLElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const active = slots[mark]
  const listen = active ? contextWindow(slots, active, range, 0) : range
  const [blind, hide] = useState<{ first: number; revealed: boolean }>()
  const cursor = useMoraCursor(player, slots, pause)
  const rows = sides.map((side) => characterTakes(logs, c.records, uid, side))
  const voices = [
    useRecording(p, '', rows[0], tr('A 녹음', 'Take A', '録音 A')),
    useRecording(p, '', rows[1], tr('B 녹음', 'Take B', '録音 B')),
  ]
  const [a, b] = voices
  const clips = useMemo(
    () => [a.other, b.other].map((track) => track && excerpt(track, listen)),
    [a.other, b.other, listen[0], listen[1]],
  )
  const full = voices.every(({ other }) => {
    const r = recordedPart(listen, other)
    return (
      r &&
      r[0] <= (active ? listen[0] : slots[0].range[0]) &&
      r[1] >= (active ? listen[1] : slots.at(-1)!.range[1])
    )
  })
  const available = full && voices.every((x) => x.take?.voicedSeconds !== 0)
  // Only a return from the recording screen should move focus or scroll.
  useLayoutEffect(() => {
    if (c.drafts.get('CV-return') !== uid) return
    const frame = requestAnimationFrame(() => {
      const target = playback.current ?? preview.current
      c.drafts.delete('CV-return')
      target?.scrollIntoView({ block: 'nearest' })
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [c, uid])
  const capture = (i: number) => {
    if (s.stage || s.waiting || s.liveOn || c.run) return
    player.stop()
    const target = lesson.attempts[i]
    const instruction = sides[i] + ' · ' + label(target.title)
    // Keep just one return point through an entire course. Never mutate
    // the preview, the learner's source song, or a previously saved take.
    const entering = !s.song.uid?.startsWith('cv1-') || !c.before
    const opts = attemptOptions(target.mode)
    c.drafts.set('CV-return', uid)
    // Preserve authored timing and the rhythm cue, but never compare
    // speaking intonation with the sung piano pitches.
    c.practice(
      opts.role === '낭독' ? { ...song, kind: '낭독', guide: { ...song.guide!, frames: [] } } : { ...song },
      bpm,
      entering,
      p.r,
    )
    record(
      { ...p, r: range },
      {
        tag: sides[i],
        data: lesson.id,
        text: instruction,
        values: [root, bpm],
      },
      { ...opts, instruction },
      range,
    )
  }
  const pair = (first: number, name: string) => {
    if (!available) return
    player.play(name, [joinAudio([clips[first]!, clips[1 - first]!], pause)], listen)
  }
  const piano = tr('건반 듣기', 'Piano', '鍵盤を聴く')
  const order = tr('순서 가려 듣기', 'Hide order', '順番を隠して聴く')
  return (
    <>
      <div className="jp-sheet cv-score">
        {lines.map((cues, i) => (
          <div className="cv-line" key={i}>
            <PhraseText s={s} cues={cues} readings={readings} />
          </div>
        ))}
        <MoraStrip slots={slots} cursor={cursor} active={active} preview>
          {(q, i, keys) => {
            const tone = score.tones.find((t) => t.start === q.range[0])
            return (
              <button
                {...keys}
                key={i}
                data-kind={q.m.kind}
                aria-label={
                  q.m.kana +
                  ' · ' +
                  (i + 1) +
                  ' · ' +
                  (tone ? noteName(tone.note) : tr('쉼', 'Rest', '休み')) +
                  ' · ' +
                  tr('앞뒤 듣기', 'Hear in context', '前後を聴く')
                }
                aria-pressed={active === q}
                onClick={() => {
                  hide(undefined)
                  c.drafts.set(selection, String(i))
                  select(i)
                  player.play(
                    '♩ ' + (i + 1) + ' · ' + q.m.kana,
                    [song.guide!],
                    contextWindow(slots, q, range, 0),
                  )
                }}
              >
                {tone && (
                  <i
                    aria-hidden
                    style={{
                      top: 12 - (tone.note - root) * 2,
                      width: Math.min(84, (tone.end - tone.start) * bpm) + '%',
                    }}
                  />
                )}
                <span lang="ja">{q.m.kana}</span>
              </button>
            )
          }}
        </MoraStrip>
        <div className="tools cv-listen" ref={preview} tabIndex={-1}>
          <button onClick={() => player.play(piano, [song.guide!], listen)}>
            ▶ {active ? active.m.kana + ' ' + tr('앞뒤 듣기', 'in context', 'の前後') : piano}
          </button>
          {active && (
            <button
              onClick={() => {
                player.stop()
                c.drafts.delete(selection)
                select(-1)
                hide(undefined)
              }}
            >
              {tr('전체로', 'Whole phrase', '全体に戻る')}
            </button>
          )}
        </div>
      </div>
      {s.microphoneDenied && (
        <p className="jp-mic-notice" role="status">
          {tr(
            '녹음을 시작하지 못했어요. 듣기는 계속할 수 있어요. 녹음하려면 마이크를 허용하세요.',
            'Recording did not start. You can still listen. Allow microphone access to record.',
            '録音できませんでした。再生は可能です。録音にはマイクの許可が必要です。',
          )}
        </p>
      )}
      {active && (
        <small>
          {tr('녹음할 때는 전체 구절을 불러요.', 'Record the whole phrase.', '録音は一節全体です。')}
        </small>
      )}
      <div className="cv-directions">
        {lesson.attempts.map((attempt, i) => (
          <section key={i}>
            <div>
              <b>
                {sides[i]} · {label(attempt.title)}
              </b>
              <p>{label(attempt.cue)}</p>
            </div>
            <button
              className={!voices[i].take && (i === 0 || voices[0].take) ? 'primary' : ''}
              aria-label={
                sides[i] +
                ' ' +
                (voices[i].take ? tr('재녹음', 'Retake', '再録音') : tr('녹음', 'Record', '録音'))
              }
              onClick={() => capture(i)}
            >
              ● {voices[i].take ? tr('재녹음', 'Retake', '再録音') : tr('녹음', 'Record', '録音')}
            </button>
          </section>
        ))}
      </div>
      {!voices.some((x) => x.take) && (
        <small className="cv-safety">
          {tr(
            '목이 아프거나 쉬면 멈추세요.',
            'Stop if your voice hurts or becomes hoarse.',
            '痛みやかすれがあれば中止してください。',
          )}
        </small>
      )}
      {voices.some((x) => x.take) && (
        <section className="cv-playback" ref={playback} tabIndex={-1}>
          <h4>
            {tr('내 녹음', 'My recordings', '自分の録音')}
            {active && ' · ' + active.m.kana + ' ' + tr('앞뒤', 'in context', 'の前後')}
          </h4>
          <div className="tools">
            {voices.map(
              ({ take }, i) =>
                take && (
                  <button
                    key={i}
                    disabled={!clips[i]}
                    onClick={() => {
                      hide(undefined)
                      player.play(sides[i], [clips[i]!], listen)
                    }}
                  >
                    ▶ {sides[i]}
                  </button>
                ),
            )}
            {available && (
              <>
                <button
                  onClick={() => {
                    hide(undefined)
                    pair(0, 'A → B')
                  }}
                >
                  ▶ A → B
                </button>
                <button
                  onClick={() => {
                    if (player.playing === order) return player.stop()
                    const first = Math.random() < 0.5 ? 0 : 1
                    hide({ first, revealed: false })
                    pair(first, order)
                  }}
                >
                  {order}
                </button>
              </>
            )}
          </div>
          {blind && available && (
            <div className="tools">
              <span role="status">
                {blind.revealed
                  ? sides[blind.first] + ' → ' + sides[1 - blind.first]
                  : tr('어느 쪽이 먼저였나요?', 'Which came first?', '先に聴こえたのは？')}
              </span>
              {!blind.revealed && (
                <button onClick={() => hide({ ...blind, revealed: true })}>
                  {tr('순서 확인', 'Reveal', '順番を見る')}
                </button>
              )}
            </div>
          )}
          {voices.some((x) => x.take?.voicedSeconds === 0) ? (
            <small>
              {tr(
                '목소리를 확인하지 못했어요. 입력을 확인하고 다시 녹음하세요.',
                'No voice detected. Check the input and retry.',
                '声を確認できません。入力を確かめて再録音してください。',
              )}
            </small>
          ) : (
            voices.every((x) => x.other) &&
            !full && (
              <small>
                {tr(
                  '두 녹음이 모두 담긴 부분을 고르세요.',
                  'Choose a passage covered by both takes.',
                  '両方に音声がある箇所を選んでください。',
                )}
              </small>
            )
          )}
          {rows.some((x) => x.length > 1) && (
            <details onChangeCapture={() => hide(undefined)}>
              <summary>{tr('이전 녹음 고르기', 'Choose earlier takes', '以前の録音を選ぶ')}</summary>
              {voices.map(({ menu }, i) => rows[i].length > 1 && <div key={i}>{menu}</div>)}
            </details>
          )}
        </section>
      )}
    </>
  )
}

export default function CharacterVoice(p: ToolProps) {
  const { s, player } = p
  const { c, logs } = context(p)
  const resume = resumeLesson(logs)
  const [settings, configure] = useState(false)
  const [readings, showReadings] = useState(c.drafts.has('CV-readings'))
  const [at, move] = useState(Number(c.drafts.get('CV-index') ?? resume.index))
  const [root, tune] = useState(Number(c.drafts.get('CV-root') ?? resume.root))
  const [bpm, rate] = useState(Number(c.drafts.get('CV-bpm') ?? resume.bpm))
  const lesson = lessons[at]
  const recall = lessons.findIndex((l) => l.id === lesson.recall)
  const cue = resume.reviews[recall]?.text.trim()
  const score = useMemo(() => characterScore(lesson, root, bpm, s.prefs.a4), [lesson, root, bpm, s.prefs.a4])
  const menu = useRef<HTMLSelectElement>(null)
  const total = resume.reviews.filter((x) => x?.done).length
  function select(index: number) {
    player.stop()
    c.drafts.set('CV-index', String(index))
    configure(false)
    move(index)
    menu.current?.focus({ preventScroll: true })
    menu.current?.scrollIntoView({ block: 'nearest' })
  }
  const max = Math.max(...score.tones.map((t) => t.note))
  const outside = c.book.comfort && (root < c.book.comfort[0] || max > c.book.comfort[1])
  return (
    <div className="cv-course jp-studio">
      <div className="cv-progress">
        <select
          aria-label={tr('연습 단계', 'Course', '課題')}
          ref={menu}
          id="cv-lessons"
          value={at}
          onChange={(e) => select(+e.target.value)}
        >
          {phases.map((phase, group) => (
            <optgroup key={phase} label={label(phase)}>
              {lessons.slice(group * 3, group * 3 + 3).map((l, index) => {
                const i = group * 3 + index
                return (
                  <option value={i} key={l.id}>
                    {resume.reviews[i]?.done ? '✓ ' : ''}
                    {i + 1}. {label(l.title)}
                  </option>
                )
              })}
            </optgroup>
          ))}
        </select>
        <button
          className="cv-tune"
          aria-expanded={settings}
          aria-label={tr('시작음과 속도', 'Key and tempo', '開始音と速さ')}
          aria-description={noteName(root) + ' · ' + bpm + ' BPM'}
          onClick={() => configure(!settings)}
        >
          <SlidersHorizontal aria-hidden size={16} />
          {noteName(root)} · {bpm} BPM
        </button>
      </div>
      {settings && (
        <div className="cv-settings">
          <div className="fields">
            <Num
              title={tr('시작음', 'Starting note', '開始音') + ' · ' + noteName(root)}
              value={root}
              min={36}
              max={80}
              set={(v) => {
                player.stop()
                c.drafts.set('CV-root', String(v))
                tune(v)
              }}
            />
            <Num
              title="BPM"
              value={bpm}
              min={48}
              max={144}
              set={(v) => {
                player.stop()
                c.drafts.set('CV-bpm', String(v))
                rate(v)
              }}
            />
          </div>
          <Check
            title={tr('독음 표시', 'Show readings', '読みを表示')}
            value={readings}
            set={(v) => {
              showReadings(v)
              if (v) c.drafts.set('CV-readings', '1')
              else c.drafts.delete('CV-readings')
            }}
          />
          <small>
            {tr('음역', 'Range', '音域')} {noteName(root)}
            {max > root && ' – ' + noteName(max)} ·{' '}
            {tr('1칸은 반음입니다.', 'One step is a semitone.', '1刻みで半音変わります。')}
          </small>
        </div>
      )}
      {outside && (
        <small role="status">
          {tr(
            '설정한 편한 음역을 벗어납니다. 시작음을 조절하세요.',
            'Outside your comfort range. Adjust the starting note.',
            '設定した楽な音域を外れます。開始音を調整しましょう。',
          )}
        </small>
      )}
      <p className="cv-goal">{label(lesson.goal)}</p>
      {cue && (
        <details className="cv-cue">
          <summary>
            {tr('내 메모', 'My note', '自分のメモ')} · {recall + 1}. {label(lessons[recall].title)}
          </summary>
          <p>{cue}</p>
        </details>
      )}
      <Practice key={score.uid} p={p} lesson={lesson} score={score} readings={readings} />
      <Reflection
        total={total}
        key={lesson.id}
        p={p}
        lesson={lesson}
        score={score}
        saved={resume.reviews[at]}
      />
      <div className="tools cv-navigation">
        <button disabled={!at} onClick={() => select(at - 1)}>
          ← {tr('이전 단계', 'Previous', '前へ')}
        </button>
        {at + 1 < lessons.length ? (
          <button className="primary" onClick={() => select(at + 1)}>
            {tr('다음 단계', 'Next lesson', '次へ')} →
          </button>
        ) : (
          <button
            className="primary"
            onClick={() => {
              player.stop()
              c.browse('JP')
            }}
            data-related="JP"
          >
            {tr('일본어 소절로 연습', 'Try a Japanese phrase', '日本語の一節で試す')} →
          </button>
        )}
      </div>
    </div>
  )
}
