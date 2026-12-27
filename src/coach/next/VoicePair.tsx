import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SR, noteName, type Segment, type Song, type Track } from '../../audio/core.ts'
import { ArrowRight, Check as Tick, Mic, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Check, Field, Num } from '../fields.tsx'
import { excerpt } from '../listening.ts'
import { equalize, joinAudio } from '../tools/audio.ts'
import { tr } from '../tools/catalog.ts'
import { item, type LogItem } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { context, type ToolProps } from '../tools/shared.tsx'
import { attemptOptions, characterTakes } from './characterScore.ts'
import { recordedPart } from './jpReview.ts'
import { AttemptTitle, VoiceWave } from './VoiceGuide.tsx'
import { useRecording } from './UI.tsx'
import { cvSong, type Attempt } from './voiceFocus.ts'

const sides = ['A', 'B'] as const
export const pause = 0.4
export const handoff = () => tr('내 대사 → 건반', 'My line → Piano', '自分の台詞 → 鍵盤')

type Review = {
  lesson: { id: string; check: string; retry: string }
  count: number
  total: number
  saved?: LogItem
  advance?: () => void
}

function Reflection({
  total,
  count,
  link,
  axis,
  p,
  lesson,
  saved,
  score,
  advance,
  paired,
}: Review & {
  p: ToolProps
  link?: string
  axis?: number
  paired: boolean
  score: { range: Segment; uid: string; root: number; bpm: number }
}) {
  const { c, b } = context(p)
  const key = 'CV-note-' + (link ?? '') + lesson.id
  const [note, edit] = useState(c.drafts.get(key) ?? saved?.text ?? '')
  const changed = note !== (saved?.text ?? '')
  function save(done: boolean) {
    // A reflection belongs to the learner and lesson, even when the learner
    // practises without a mic or has a different song open in the studio.
    const review = item(p.s, p.id, score.range, {
      source: score.uid,
      link,
      take: undefined,
      key: 0,
      tempo: 1,
      tag: 'review',
      data: lesson.id,
      text: note,
      done,
      values: axis == null ? [score.root, score.bpm] : [score.root, score.bpm, axis],
    })
    if (!c.update({ entries: [review, ...(b.entries ?? []).filter((e) => e.id !== saved?.id)] })) return false
    c.drafts.delete(key)
    return true
  }
  return (
    <>
      {paired && (
        <div className="cv-check">
          <p>{lesson.check}</p>
          {advance && (
            <button
              onClick={() => {
                if ((saved?.done && !changed) || save(true)) advance()
              }}
            >
              <Tick size={16} aria-hidden />
              {saved?.done && !changed
                ? tr('복습한 단계 · 계속', 'Reviewed · Continue', '復習済み・進む')
                : tr('복습 완료하고 다음', 'Mark reviewed and continue', '復習を完了して次へ')}
              <ArrowRight size={16} aria-hidden />
            </button>
          )}
        </div>
      )}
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
            {tr('완료', 'Reviewed', '完了')} {total} / {count}
          </small>
        </summary>
        <div className="cv-review">
          {!paired && <p>{lesson.check}</p>}
          <p>{lesson.retry}</p>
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
    </>
  )
}

export function TakePair({
  p,
  uid,
  song,
  attempts,
  range,
  root,
  bpm,
  data,
  listen = range,
  required = listen,
  part,
  link,
  axis,
  passage,
  prompt,
  review,
  feedback,
}: {
  p: ToolProps
  uid: string
  song?: Song
  attempts: Attempt[]
  range: Segment
  root: number
  bpm: number
  data: string
  listen?: Segment
  required?: Segment
  part?: string
  link?: string
  axis?: number
  passage?: string
  prompt?: Float32Array
  review: Review
  feedback?: (a: Track | undefined, b: Track | undefined, retryB: (cue: string) => void) => ReactNode
}) {
  const { s, player } = p
  const { c, logs } = context(p)
  const exercise = passage ? data + '/' + passage : data
  const selected = link ? logs.filter((e) => e.link === link && e.data === exercise) : logs
  const playback = useRef<HTMLElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const [blind, hide] = useState<{ first: number; revealed: boolean }>()
  const rows = sides.map((side) =>
    characterTakes(
      selected,
      c.records,
      uid,
      side,
      song ? undefined : { key: c.key, tempo: c.tempo, a4: s.prefs.a4 },
    ),
  )
  const voices = [
    useRecording(p, '', rows[0], tr('A 녹음', 'Take A', '録音 A')),
    useRecording(p, '', rows[1], tr('B 녹음', 'Take B', '録音 B')),
  ]
  const [a, b] = voices
  const ready = voices.map(({ take }) => !!take && take.voicedSeconds !== 0)
  const turn = ready.findIndex((v) => !v)
  const clips = useMemo(
    () => [a.other, b.other].map((track) => track && excerpt(track, listen)),
    [a.other, b.other, listen[0], listen[1]],
  )
  const full = voices.every(({ other }) => {
    const r = recordedPart(listen, other)
    return r && r[0] <= required[0] + 0.001 && r[1] >= required[1] - 0.001
  })
  const available = full && voices.every((x) => x.take?.voicedSeconds !== 0)
  // Only a return from the recording screen should move focus or scroll.
  useLayoutEffect(() => {
    if (c.drafts.get('CV-return') !== uid) return
    const frame = requestAnimationFrame(() => {
      const target = turn < 0 ? (playback.current ?? preview.current) : preview.current
      c.drafts.delete('CV-return')
      target?.scrollIntoView({ block: 'nearest' })
      const action = target?.querySelector<HTMLButtonElement>('.primary:not(:disabled)')
      const focus = action ?? target
      focus?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [c, uid, turn])
  const capture = (i: number, cue?: string) => {
    if (s.stage || s.waiting || s.liveOn || c.run) return
    player.stop()
    const target = attempts[i]
    const instruction = sides[i] + ' · ' + (cue ?? target.title)
    // Keep just one return point through an entire course. Never mutate
    // the preview, the learner's source song, or a previously saved take.
    const entering = !cvSong(s.song) || !c.before
    const opts = attemptOptions(target.mode)
    const wordCue =
      i === 1 && prompt && target.mode !== 'solo'
        ? { samples: prompt, before: prompt.length / SR + 0.35 }
        : undefined
    c.drafts.set('CV-return', uid)
    // Preserve authored timing and the rhythm cue, but never compare
    // speaking intonation with the sung piano pitches.
    if (song)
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
        data: exercise,
        link,
        text: instruction,
        values: axis == null ? [root, bpm] : [root, bpm, axis],
      },
      {
        ...opts,
        instruction,
        wordCue,
        aid: wordCue ? tr('목표 음성 후', 'After reference', 'お手本の後') : undefined,
      },
      range,
    )
  }
  const pair = (first: number, name: string) => {
    if (!available) return
    const one = clips[first]!,
      two = clips[1 - first]!
    player.play(name, [joinAudio(link ? equalize(one, two) : [one, two], pause)], listen)
  }

  useLayoutEffect(() => {
    hide(undefined)
  }, [listen[0], listen[1], a.id, b.id])
  const together = 'A → B'
  const order = tr('순서 가려 듣기', 'Hide order', '順番を隠して聴く')
  return (
    <>
      {s.microphoneDenied && (
        <p className="jp-mic-notice" role="status">
          {tr(
            '녹음을 시작하지 못했어요. 듣기는 계속할 수 있어요. 녹음하려면 마이크를 허용하세요.',
            'Recording did not start. You can still listen. Allow microphone access to record.',
            '録音できませんでした。再生は可能です。録音にはマイクの許可が必要です。',
          )}
        </p>
      )}
      {part && (
        <small>
          {tr('녹음할 때는 전체 구절을 불러요.', 'Record the whole phrase.', '録音は一節全体です。')}
        </small>
      )}
      <div className="cv-turn" ref={preview} tabIndex={-1}>
        {attempts[0].mode === 'speak' &&
          attempts[1].mode === 'sing' &&
          song?.guide &&
          ready[0] &&
          !b.take &&
          clips[0] && (
            <button
              className="cv-handoff"
              aria-pressed={player.playing === handoff()}
              onClick={() => {
                const melody = excerpt(song.guide!, listen)
                if (melody && clips[0]) player.play(handoff(), [joinAudio([clips[0], melody], pause)], listen)
              }}
            >
              ▶ {handoff()}
            </button>
          )}
        <div className="cv-directions">
          {attempts.map((attempt, i) => (
            <section key={i} data-ready={ready[i]} aria-current={turn === i ? 'step' : undefined}>
              <AttemptTitle attempt={attempt} side={sides[i]} />
              <button
                className={i === turn ? 'primary' : ''}
                aria-label={
                  sides[i] +
                  ' ' +
                  (voices[i].take ? tr('재녹음', 'Retake', '再録音') : tr('녹음', 'Record', '録音'))
                }
                aria-description={attempt.cue}
                onClick={() => capture(i)}
              >
                {voices[i].take ? <RotateCcw size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
                {voices[i].take ? tr('재녹음', 'Retake', '再録音') : tr('녹음', 'Record', '録音')}
              </button>
            </section>
          ))}
          <ArrowRight className="cv-to" size={17} aria-hidden />
        </div>
        <details className="cv-nudge" key={turn}>
          <summary>
            {turn < 0 ? (
              tr('두 목소리 내는 법', 'Both cues', '二つの声の出し方')
            ) : (
              <>
                <b>{sides[turn]}</b> · {attempts[turn].cue}
              </>
            )}
          </summary>
          {attempts.map(
            (at, i) =>
              i !== turn && (
                <p key={i}>
                  <b>{sides[i]}</b> · {at.cue}
                </p>
              ),
          )}
        </details>
      </div>
      {(!!link || !voices.some((x) => x.take)) && (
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
            {part && ' · ' + part + ' ' + tr('앞뒤', 'in context', 'の前後')}
          </h4>
          <div className="cv-clips">
            {voices.map(({ take }, i) => {
              if (!take) return null
              const clip = clips[i]
              const solo = player.playing === sides[i]
              const joined = player.playing === together
              return (
                <button
                  key={i}
                  aria-pressed={solo}
                  disabled={!clip}
                  onClick={() => {
                    hide(undefined)
                    player.play(sides[i], [clip!], listen)
                  }}
                >
                  <span>
                    {ready[i] && <Tick aria-hidden size={14} />}▶ {sides[i]}
                  </span>
                  {clip && (
                    <VoiceWave
                      audio={clip}
                      player={player}
                      active={solo || joined || (i === 0 && player.playing === handoff())}
                      start={joined && i === 1 ? (clips[0]?.length ?? 0) / SR + pause : 0}
                    />
                  )}
                </button>
              )
            })}
          </div>
          {available && (
            <div className="tools cv-compare">
              <button
                className="primary"
                aria-pressed={player.playing === together}
                onClick={() => {
                  hide(undefined)
                  pair(0, together)
                }}
              >
                ▶ A → B
              </button>
              <button
                aria-pressed={player.playing === order}
                onClick={() => {
                  if (player.playing === order) return player.stop()
                  const first = Math.random() < 0.5 ? 0 : 1
                  hide({ first, revealed: false })
                  pair(first, order)
                }}
              >
                {order}
              </button>
            </div>
          )}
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
      <Reflection
        key={review.lesson.id}
        {...review}
        paired={available && (!blind || blind.revealed)}
        axis={axis}
        link={link}
        p={p}
        score={{ range, uid, root, bpm }}
      />
      {(!blind || blind.revealed) && feedback?.(a.other, b.other, (cue) => capture(1, cue))}
    </>
  )
}

export function CoursePitch({
  lesson,
  p,
  root,
  bpm,
  max,
  readings,
  showReadings,
  tune,
  rate,
  children,
}: {
  p: ToolProps
  root: number
  bpm: number
  max: number
  lesson?: string
  readings?: boolean
  showReadings?: (v: boolean) => void
  tune: (v: number) => void
  rate: (v: number) => void
  children: ReactNode
}) {
  const { player } = p
  const { c } = context(p)
  const [settings, configure] = useState(false)
  useLayoutEffect(() => configure(false), [lesson])
  const outside = c.book.comfort && (root < c.book.comfort[0] || max > c.book.comfort[1])
  return (
    <>
      <div className="cv-progress">
        {children}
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
                rate(v)
              }}
            />
          </div>
          {showReadings && (
            <Check
              title={tr('독음 표시', 'Show readings', '読みを表示')}
              value={!!readings}
              set={(v) => {
                showReadings(v)
                if (v) c.drafts.set('CV-readings', '1')
                else c.drafts.delete('CV-readings')
              }}
            />
          )}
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
    </>
  )
}
