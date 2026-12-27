import { useMemo, useRef, useState } from 'react'
import { BookOpen, AudioLines } from 'lucide-react'
import { noteName } from '../../audio/core.ts'
import { label, tr } from '../tools/catalog.ts'
import { context, type ToolProps } from '../tools/shared.tsx'
import { lessons, phases, type CharacterLesson } from './characterLessons.ts'
import { characterScore, resumeLesson } from './characterScore.ts'
import { contextWindow } from './jpReview.ts'
import { MoraStrip, PhraseText, useMoraCursor } from './PhraseText.tsx'
import { CoursePitch, TakePair, pause } from './VoicePair.tsx'
import { LessonSteps } from './VoiceGuide.tsx'
import { CharacterFocus } from './CharacterFocus.tsx'
import './characterVoice.css'

function Practice({
  readings,
  p,
  lesson,
  score,
  review,
}: {
  p: ToolProps
  lesson: CharacterLesson
  readings: boolean
  score: ReturnType<typeof characterScore>
  review: React.ComponentProps<typeof TakePair>['review']
}) {
  const { s, player } = p
  const { c } = context(p)
  const { song, slots, root, bpm, range, lines, uid } = score
  const selection = 'CV-mora-' + uid
  const [mark, select] = useState(Number(c.drafts.get(selection) ?? -1))
  const active = slots[mark]
  const listen = active ? contextWindow(slots, active, range, 0) : range
  const cursor = useMoraCursor(player, slots, pause)
  const piano = tr('건반 듣기', 'Piano', '鍵盤を聴く')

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
        <div className="tools cv-listen">
          <button onClick={() => player.play(piano, [song.guide!], listen)}>
            ▶ {active ? active.m.kana + ' ' + tr('앞뒤 듣기', 'in context', 'の前後') : piano}
          </button>
          {active && (
            <button
              onClick={() => {
                player.stop()
                c.drafts.delete(selection)
                select(-1)
              }}
            >
              {tr('전체로', 'Whole phrase', '全体に戻る')}
            </button>
          )}
        </div>
      </div>

      <TakePair
        p={p}
        uid={uid}
        song={song}
        data={lesson.id}
        review={review}
        attempts={lesson.attempts.map((a) => ({ ...a, title: label(a.title), cue: label(a.cue) }))}
        range={range}
        root={root}
        bpm={bpm}
        listen={listen}
        required={active ? listen : [slots[0].range[0], slots.at(-1)!.range[1]]}
        part={active?.m.kana}
      />
    </>
  )
}

function Basics(p: ToolProps) {
  const { s, player } = p
  const { c, logs } = context(p)
  const resume = resumeLesson(logs)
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
    move(index)
    menu.current?.focus({ preventScroll: true })
    menu.current?.scrollIntoView({ block: 'nearest' })
  }
  const max = Math.max(...score.tones.map((t) => t.note))

  return (
    <div className="cv-course jp-studio">
      <LessonSteps
        names={lessons.map((l) => label(l.title))}
        current={at}
        reviewed={(i) => resume.reviews[i]?.done}
        change={select}
      />
      <CoursePitch
        lesson={lesson.id}
        p={p}
        root={root}
        bpm={bpm}
        max={max}
        readings={readings}
        showReadings={showReadings}
        tune={(v) => {
          c.drafts.set('CV-root', String(v))
          tune(v)
        }}
        rate={(v) => {
          c.drafts.set('CV-bpm', String(v))
          rate(v)
        }}
      >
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
      </CoursePitch>
      <p className="cv-goal">{label(lesson.goal)}</p>
      {cue && (
        <details className="cv-cue">
          <summary>
            {tr('내 메모', 'My note', '自分のメモ')} · {recall + 1}. {label(lessons[recall].title)}
          </summary>
          <p>{cue}</p>
        </details>
      )}
      <Practice
        key={score.uid}
        p={p}
        lesson={lesson}
        score={score}
        readings={readings}
        review={{
          total,
          lesson: { id: lesson.id, check: label(lesson.check), retry: label(lesson.retry) },
          count: lessons.length,
          saved: resume.reviews[at],
          advance: at + 1 < lessons.length ? () => select(at + 1) : undefined,
        }}
      />
      <div className="tools cv-navigation">
        <button disabled={!at} onClick={() => select(at - 1)}>
          ← {tr('이전 단계', 'Previous', '前へ')}
        </button>
        {at + 1 < lessons.length ? (
          <button onClick={() => select(at + 1)}>{tr('다음 단계', 'Next lesson', '次へ')} →</button>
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

export default function CharacterVoice(p: ToolProps) {
  const { c, logs } = context(p)
  const [focus, setFocus] = useState(() =>
    c.drafts.has('CV-mode')
      ? c.drafts.get('CV-mode') === 'focus'
      : !!logs[0]?.link || logs[0]?.tag === 'target',
  )
  function change(next: boolean) {
    if (next === focus) return
    p.player.stop()
    c.drafts.set('CV-mode', next ? 'focus' : 'basic')
    setFocus(next)
  }
  return (
    <>
      <div className="cv-mode">
        <button aria-pressed={!focus} onClick={() => change(false)}>
          <BookOpen size={16} aria-hidden />
          {tr('기본 9단계', '9 basics', '基本9課題')}
        </button>
        <button aria-pressed={focus} onClick={() => change(true)}>
          <AudioLines size={17} aria-hidden />
          {tr('캐릭터 집중훈련', 'Character focus', '役別トレーニング')}
        </button>
      </div>
      {focus ? <CharacterFocus {...p} exit={() => change(false)} /> : <Basics {...p} />}
    </>
  )
}
